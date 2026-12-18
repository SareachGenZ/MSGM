import { spawn, execFileSync, spawnSync } from "node:child_process";
import { generateKeyPairSync, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import { parseEnv } from "node:util";
import { seedAdmin } from "./admin.mjs";

const services =
  "auth user event guest invitation gift collection reporting notification file audit".split(" ");
const host = "127.0.0.1";
const origin = (port) => `http://${host}:${port}`;
const randomSecret = () => randomBytes(32).toString("hex");
const children = new Set();
// Keep shell credentials and provider configuration out of the application processes.
const runtimeEnv = Object.fromEntries(
  Object.entries(process.env).filter(([key]) =>
    /^(PATH|PATHEXT|SYSTEMROOT|WINDIR|COMSPEC|TEMP|TMP|TMPDIR|APPDATA|LOCALAPPDATA|HOME|USERPROFILE|LANG|TERM|NEXT_TELEMETRY_DISABLED)$/i.test(
      key,
    ),
  ),
);
let stopping = false;

function stop(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const child of children) child.kill();
}
process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));

function run(command, ...args) {
  execFileSync(command, args, { stdio: "inherit" });
}

function start(name, port, env, args = ["dist/main.js"]) {
  if (stopping) throw new Error("Startup interrupted");
  const child = spawn(process.execPath, args, {
    cwd: `apps/${name}`,
    stdio: "inherit",
    env: {
      ...runtimeEnv,
      NODE_ENV: "development",
      HOST: host,
      PORT: String(port),
      LOG_LEVEL: "warn",
      ...env,
    },
  });
  children.add(child);
  child.once("error", () => stop(1));
  child.once("exit", () => {
    children.delete(child);
    if (!stopping) {
      console.error(`${name} stopped unexpectedly.`);
      stop(1);
    }
  });
}

async function ready(port, path = "/health/ready") {
  for (let i = 0; i < 120 && !stopping; i++) {
    const response = await fetch(origin(port) + path, { signal: AbortSignal.timeout(3000) }).catch(
      () => null,
    );
    if (response?.ok) return;
    await sleep(500);
  }
  throw new Error(`No readiness response on port ${port}`);
}

async function main() {
  const local = parseEnv(readFileSync(".env", "utf8"));
  if (
    local.NODE_ENV !== "development" ||
    process.env.NODE_ENV === "production" ||
    process.env.CI ||
    process.env.VERCEL
  ) {
    throw new Error("Only local development is supported.");
  }
  if (
    process.env.DATABASE_URL ||
    services.some((service) => process.env[service.toUpperCase() + "_DATABASE_URL"])
  ) {
    throw new Error("Unset exported database URLs before running dev.");
  }
  const endpoint =
    process.env.DOCKER_HOST ||
    execFileSync("docker", ["context", "inspect", "--format", "{{.Endpoints.docker.Host}}"], {
      encoding: "utf8",
    });
  if (!/^(unix|npipe):/.test(endpoint)) throw new Error("Select a local Docker engine.");
  const ports = [3000, 4000, ...services.map((_, i) => 4001 + i)];
  for (const port of ports) {
    await new Promise((ok, fail) => {
      const server = createServer();
      server.once("error", () =>
        fail(new Error(`Port ${port} is busy. Stop the previous server before starting WGMS.`)),
      );
      server.listen(port, host, () => server.close(ok));
    });
  }
  const cli = process.env.npm_execpath;
  const pnpm = (...args) =>
    /\.[cm]?js$/i.test(cli) ? run(process.execPath, cli, ...args) : run(cli, ...args);
  run("docker", "compose", "up", "-d", "--wait", "--wait-timeout", "120", "postgres", "rabbitmq");
  const binding = (service, port) =>
    execFileSync("docker", ["compose", "port", service, String(port)], { encoding: "utf8" }).trim();
  const postgres = binding("postgres", 5432);
  const broker = new URL(local.BROKER_URL);
  if (
    !postgres.startsWith(host + ":") ||
    broker.protocol !== "amqp:" ||
    broker.hostname !== host ||
    broker.host !== binding("rabbitmq", 5672)
  ) {
    throw new Error("Expected loopback database and broker bindings matching .env");
  }
  run(process.execPath, "infra/postgres/provision-local.mjs");
  const urls = {};
  for (const service of services) {
    const key = service.toUpperCase() + "_DATABASE_URL";
    for (const [profile, role] of [
      ["runtime", "app"],
      ["migrate", "migrator"],
    ]) {
      const file = `apps/${service}-service/.env.${profile}.local`;
      const url = new URL(parseEnv(readFileSync(file, "utf8"))[key]);
      if (
        url.host !== postgres ||
        url.pathname !== "/wgms_" + service + "_db" ||
        url.username !== service + "_" + role
      ) {
        throw new Error(`Unexpected local database target for ${service}`);
      }
      if (profile === "runtime") urls[service] = url.href;
    }
  }
  pnpm("-r", "--if-present", "run", "db:migrate");
  pnpm("-r", "--if-present", "run", "db:generate");
  pnpm("--filter", "!@wgms/web", "-r", "run", "build");
  await seedAdmin(urls.auth, urls.user);
  const internal = { INTERNAL_SERVICE_TOKEN: randomSecret(), USER_SERVICE_ORIGIN: origin(4002) };
  const issuer = { JWT_ISSUER: origin(4001), JWT_AUDIENCE: "wgms-api" };
  const signingKey = generateKeyPairSync("ed25519").privateKey.export({
    type: "pkcs8",
    format: "pem",
  });
  for (const [i, service] of services.entries()) {
    const env = { [service.toUpperCase() + "_DATABASE_URL"]: urls[service] };
    if (["auth", "user", "audit"].includes(service))
      Object.assign(env, internal, { BROKER_URL: broker.href });
    if (service === "user") Object.assign(env, { EVENT_SERVICE_ORIGIN: origin(4003) });
    if (service === "event") Object.assign(env, internal);
    if (service === "reporting")
      Object.assign(env, internal, {
        EVENT_SERVICE_ORIGIN: origin(4003),
        GUEST_SERVICE_ORIGIN: origin(4004),
        GIFT_SERVICE_ORIGIN: origin(4006),
        BROKER_URL: broker.href,
      });
    if (service === "collection")
      Object.assign(env, internal, {
        EVENT_SERVICE_ORIGIN: origin(4003),
        GIFT_SERVICE_ORIGIN: origin(4006),
        BROKER_URL: broker.href,
      });
    if (service === "gift")
      Object.assign(env, internal, {
        BROKER_URL: broker.href,
        EVENT_SERVICE_ORIGIN: origin(4003),
        GUEST_SERVICE_ORIGIN: origin(4004),
        COLLECTION_SERVICE_ORIGIN: origin(4007),
      });
    if (service === "guest") Object.assign(env, internal, { EVENT_SERVICE_ORIGIN: origin(4003) });
    if (service === "auth") Object.assign(env, issuer, { JWT_SIGNING_PRIVATE_KEY_PEM: signingKey });
    start(service + "-service", 4001 + i, env);
  }
  await Promise.all(services.map((_, i) => ready(4001 + i)));
  // Run one bounded recovery pass only after User can confirm assignments.
  const recovery = spawnSync(process.execPath, ["apps/event-service/dist/reconcile-owners.js"], {
    env: { ...runtimeEnv, ...internal, EVENT_DATABASE_URL: urls.event },
    stdio: "inherit",
  });
  if (recovery.status !== 0)
    console.warn("Owner recovery incomplete. Pending weddings remain hidden.");
  start("gateway", 4000, {
    ...internal,
    ...issuer,
    AUTH_SERVICE_ORIGIN: origin(4001),
    EVENT_SERVICE_ORIGIN: origin(4003),
    GUEST_SERVICE_ORIGIN: origin(4004),
    GIFT_SERVICE_ORIGIN: origin(4006),
    COLLECTION_SERVICE_ORIGIN: origin(4007),
    AUDIT_SERVICE_ORIGIN: origin(4011),
    REPORTING_SERVICE_ORIGIN: origin(4008),
    JWKS_URL: origin(4001) + "/.well-known/jwks.json",
    GATEWAY_MONITOR_TOKEN: randomSecret(),
  });
  await ready(4000);
  start(
    "web",
    3000,
    {
      AUTH_SECRET: randomSecret(),
      AUTH_URL: "http://localhost:3000",
      API_GATEWAY_URL: origin(4000),
    },
    ["node_modules/next/dist/bin/next", "dev", "-H", host, "-p", "3000"],
  );
  await ready(3000, "/api/health/ready");
  console.log(
    "WGMS ready at http://localhost:3000/login — local credentials in .env.dev-admin.local. Ctrl+C stops the application servers.",
  );
}

main().catch((error) => {
  if (!stopping) console.error(error.code || error.message);
  stop(1);
});
