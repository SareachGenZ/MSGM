import { startStaffStateFixture } from "./staff-state-fixture.mjs";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { resolve } from "node:path";

const authRequire = createRequire(resolve(process.cwd(), "apps/auth-service/package.json"));
const userRequire = createRequire(resolve(process.cwd(), "apps/user-service/package.json"));
const { PrismaClient: AuthPrismaClient } = authRequire("./generated/prisma/index.js");
const { PrismaClient: UserPrismaClient } = userRequire("./generated/prisma/index.js");
const argon2 = authRequire("argon2");

function readRuntimeUrl(serviceDir, key) {
  const lines = readFileSync(
    resolve(process.cwd(), serviceDir, ".env.runtime.local"),
    "utf8",
  ).split(/\r?\n/);
  const prefix = `${key}=`;
  const match = lines.find((line) => line.startsWith(prefix));
  if (!match) {
    throw new Error(`Missing ${key} in ${serviceDir}/.env.runtime.local`);
  }
  return match.slice(prefix.length).trim();
}

function reservePort() {
  return new Promise((resolvePort, reject) => {
    const server = createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (!addr || typeof addr === "string") {
        server.close(() => reject(new Error("Failed to allocate port")));
        return;
      }
      const { port } = addr;
      server.close((err) => (err ? reject(err) : resolvePort(port)));
    });
  });
}

function startNodeService(name, cwd, entry, env) {
  const tail = [];
  const child = spawn(process.execPath, [entry], {
    cwd,
    env: { ...process.env, ...env },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  const onData = (chunk) => {
    for (const line of String(chunk).split(/\r?\n/)) {
      if (line.trim()) {
        tail.push(line);
        if (tail.length > 25) tail.shift();
      }
    }
  };
  child.stdout?.on("data", onData);
  child.stderr?.on("data", onData);
  return { name, child, tail };
}

async function waitForReady(proc, url) {
  const deadline = Date.now() + 25_000;
  while (Date.now() < deadline) {
    if (proc.child.exitCode !== null) {
      throw new Error(
        `${proc.name} exited early (${proc.child.exitCode}):\n${proc.tail.join("\n")}`,
      );
    }
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(2_000) });
      if (res.status === 200) return;
    } catch {
      // Retry until ready
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for ${proc.name}:\n${proc.tail.join("\n")}`);
}

async function stopProcess(proc) {
  if (!proc || proc.child.exitCode !== null) return;
  await new Promise((resolveStop) => {
    const timer = setTimeout(() => {
      try {
        proc.child.kill("SIGKILL");
      } catch {
        // Ignore
      }
      resolveStop();
    }, 3_000);
    proc.child.once("exit", () => {
      clearTimeout(timer);
      resolveStop();
    });
    try {
      proc.child.kill("SIGTERM");
    } catch {
      clearTimeout(timer);
      resolveStop();
    }
  });
}

async function main() {
  const authUrl = readRuntimeUrl("apps/auth-service", "AUTH_DATABASE_URL");
  const userUrl = readRuntimeUrl("apps/user-service", "USER_DATABASE_URL");
  const authPrisma = new AuthPrismaClient({ datasources: { db: { url: authUrl } } });
  const userPrisma = new UserPrismaClient({ datasources: { db: { url: userUrl } } });

  const adminId = randomUUID();
  const memberId = randomUUID();
  const eventA = randomUUID();
  const eventB = randomUUID();
  const adminEmail = `s206-admin-${adminId.slice(0, 8)}@example.test`;
  const memberEmail = `s206-member-${memberId.slice(0, 8)}@example.test`;
  const password = "VerifyS206#StrongPassword!";
  const internalToken = randomBytes(32).toString("hex");
  const { privateKey } = generateKeyPairSync("ed25519");
  const signingKeyPem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();

  const spawned = [];
  const staffState = await startStaffStateFixture([eventA, eventB], internalToken);

  try {
    const roles = await userPrisma.role.findMany();
    const roleByKey = new Map(roles.map((r) => [`${r.scope}:${r.name}`, r]));
    const platformAdminRole = roleByKey.get("PLATFORM:PLATFORM_ADMIN");
    const eventOwnerRole = roleByKey.get("EVENT:OWNER");
    assert.ok(platformAdminRole && eventOwnerRole, "Missing seeded system roles");

    await userPrisma.user.createMany({
      data: [
        {
          id: adminId,
          emailNormalized: adminEmail,
          displayName: "S206 Admin",
          status: "ACTIVE",
        },
        {
          id: memberId,
          emailNormalized: memberEmail,
          displayName: "S206 Member",
          status: "ACTIVE",
        },
      ],
    });

    await userPrisma.platformRole.create({
      data: { id: randomUUID(), userId: adminId, roleId: platformAdminRole.id },
    });

    await userPrisma.eventAssignment.create({
      data: {
        id: randomUUID(),
        eventId: eventA,
        userId: memberId,
        roleId: eventOwnerRole.id,
        assignedById: adminId,
        status: "ACTIVE",
        version: 1,
      },
    });

    const passwordHash = await argon2.hash(password, {
      type: argon2.argon2id,
      memoryCost: 65_536,
      timeCost: 3,
      parallelism: 1,
    });

    await authPrisma.credential.createMany({
      data: [
        {
          id: randomUUID(),
          userId: adminId,
          passwordHash,
          verifiedAt: new Date(),
          version: 1,
        },
        {
          id: randomUUID(),
          userId: memberId,
          passwordHash,
          verifiedAt: new Date(),
          version: 1,
        },
      ],
    });

    const userPort = await reservePort();
    const authPort = await reservePort();
    const gatewayPort = await reservePort();
    const userOrigin = `http://127.0.0.1:${userPort}`;
    const authOrigin = `http://127.0.0.1:${authPort}`;
    const gatewayOrigin = `http://127.0.0.1:${gatewayPort}`;

    const userProc = startNodeService(
      "user-service",
      resolve(process.cwd(), "apps/user-service"),
      resolve(process.cwd(), "apps/user-service/dist/main.js"),
      {
        NODE_ENV: "production",
        HOST: "127.0.0.1",
        PORT: String(userPort),
        SERVICE_NAME: "user-service",
        LOG_LEVEL: "warn",
        USER_DATABASE_URL: userUrl,
        EVENT_SERVICE_ORIGIN: staffState.origin,
        INTERNAL_SERVICE_TOKEN: internalToken,
      },
    );
    spawned.push(userProc);
    await waitForReady(userProc, `${userOrigin}/health/ready`);

    const authProc = startNodeService(
      "auth-service",
      resolve(process.cwd(), "apps/auth-service"),
      resolve(process.cwd(), "apps/auth-service/dist/main.js"),
      {
        NODE_ENV: "production",
        HOST: "127.0.0.1",
        PORT: String(authPort),
        SERVICE_NAME: "auth-service",
        LOG_LEVEL: "warn",
        AUTH_DATABASE_URL: authUrl,
        USER_SERVICE_ORIGIN: userOrigin,
        INTERNAL_SERVICE_TOKEN: internalToken,
        JWT_ISSUER: authOrigin,
        JWT_AUDIENCE: "wgms-api",
        JWT_SIGNING_PRIVATE_KEY_PEM: signingKeyPem,
      },
    );
    spawned.push(authProc);
    await waitForReady(authProc, `${authOrigin}/health/ready`);

    const gatewayProc = startNodeService(
      "gateway",
      resolve(process.cwd(), "apps/gateway"),
      resolve(process.cwd(), "apps/gateway/dist/main.js"),
      {
        NODE_ENV: "production",
        HOST: "127.0.0.1",
        PORT: String(gatewayPort),
        SERVICE_NAME: "gateway",
        LOG_LEVEL: "warn",
        AUTH_SERVICE_ORIGIN: authOrigin,
        USER_SERVICE_ORIGIN: userOrigin,
        JWKS_URL: `${authOrigin}/.well-known/jwks.json`,
        JWT_ISSUER: authOrigin,
        JWT_AUDIENCE: "wgms-api",
        INTERNAL_SERVICE_TOKEN: internalToken,
      },
    );
    spawned.push(gatewayProc);
    await waitForReady(gatewayProc, `${gatewayOrigin}/health/ready`);

    // 1. Unauthenticated deny-by-default and direct user-service denial.
    const unauthMe = await fetch(`${gatewayOrigin}/api/v1/me`);
    assert.equal(unauthMe.status, 401);

    const directSpoof = await fetch(`${userOrigin}/users`, {
      headers: {
        "x-actor-id": adminId,
        "x-actor-permissions": JSON.stringify(["users.manage"]),
      },
    });
    assert.equal(directSpoof.status, 401);

    // 2. Authenticate member via real auth-service behind gateway.
    const loginRes = await fetch(`${gatewayOrigin}/api/v1/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: memberEmail, password }),
    });
    assert.equal(loginRes.status, 200);
    const loginJson = await loginRes.json();
    const memberToken = loginJson?.data?.accessToken;
    assert.ok(typeof memberToken === "string" && memberToken.length > 20);

    // 3. Valid self call succeeds; spoofed header privilege escalation fails 403.
    const meRes = await fetch(`${gatewayOrigin}/api/v1/me`, {
      headers: {
        authorization: `Bearer ${memberToken}`,
        "x-actor-id": adminId,
        "x-actor-permissions": JSON.stringify(["users.manage"]),
      },
    });
    assert.equal(meRes.status, 200);
    const meJson = await meRes.json();
    assert.equal(meJson?.data?.id, memberId);

    const spoofedPlatform = await fetch(`${gatewayOrigin}/api/v1/users`, {
      headers: {
        authorization: `Bearer ${memberToken}`,
        "x-actor-id": adminId,
        "x-actor-permissions": JSON.stringify(["users.manage"]),
      },
    });
    assert.equal(spoofedPlatform.status, 403);

    // 4. Event-scoped access succeeds on eventA and denies cross-event & body ID mismatch (403).
    const allowedAssignments = await fetch(`${gatewayOrigin}/api/v1/events/${eventA}/assignments`, {
      headers: { authorization: `Bearer ${memberToken}` },
    });
    assert.equal(allowedAssignments.status, 200);

    const crossEvent = await fetch(`${gatewayOrigin}/api/v1/events/${eventB}/assignments`, {
      headers: { authorization: `Bearer ${memberToken}` },
    });
    assert.equal(crossEvent.status, 403);

    const crossBodyMismatch = await fetch(`${gatewayOrigin}/api/v1/events/${eventA}/assignments`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${memberToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ eventId: eventB, userId: adminId, roleId: eventOwnerRole.id }),
    });
    assert.equal(crossBodyMismatch.status, 403);

    // 5. Internal endpoint concealed behind 404.
    const internalProbe = await fetch(
      `${gatewayOrigin}/api/v1/internal/users/${memberId}/permissions`,
      { headers: { authorization: `Bearer ${memberToken}` } },
    );
    assert.equal(internalProbe.status, 404);

    // 6. Logout revokes session immediately across gateway.
    const logoutRes = await fetch(`${gatewayOrigin}/api/v1/auth/logout`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${memberToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({}),
    });
    assert.equal(logoutRes.status, 200);

    const postLogoutMe = await fetch(`${gatewayOrigin}/api/v1/me`, {
      headers: { authorization: `Bearer ${memberToken}` },
    });
    assert.equal(postLogoutMe.status, 401);

    // 7. Re-authenticate member, then admin deactivates member via gateway: active token fails immediately.
    const secondLogin = await fetch(`${gatewayOrigin}/api/v1/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: memberEmail, password }),
    });
    assert.equal(secondLogin.status, 200);
    const secondMemberToken = (await secondLogin.json())?.data?.accessToken;
    assert.ok(typeof secondMemberToken === "string" && secondMemberToken.length > 20);

    const adminLoginRes = await fetch(`${gatewayOrigin}/api/v1/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: adminEmail, password }),
    });
    assert.equal(adminLoginRes.status, 200);
    const adminToken = (await adminLoginRes.json())?.data?.accessToken;
    assert.ok(typeof adminToken === "string" && adminToken.length > 20);

    const adminDeactivate = await fetch(`${gatewayOrigin}/api/v1/users/${memberId}/deactivate`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${adminToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ expectedVersion: 1, reason: "S2-06 security revocation test" }),
    });
    assert.equal(adminDeactivate.status, 200);

    const revokedMemberMe = await fetch(`${gatewayOrigin}/api/v1/me`, {
      headers: { authorization: `Bearer ${secondMemberToken}` },
    });
    assert.equal(revokedMemberMe.status, 401);

    console.log(
      "PASS [WG-S2-06 Gateway + Auth + User RBAC + Session/Deactivation PostgreSQL verification]",
    );
  } finally {
    staffState.close();
    await Promise.allSettled(spawned.map((proc) => stopProcess(proc)));
    await authPrisma.session.deleteMany({ where: { userId: { in: [adminId, memberId] } } });
    await authPrisma.credential.deleteMany({ where: { userId: { in: [adminId, memberId] } } });
    await userPrisma.eventAssignment.deleteMany({
      where: { eventId: { in: [eventA, eventB] } },
    });
    await userPrisma.platformRole.deleteMany({ where: { userId: { in: [adminId, memberId] } } });
    await userPrisma.user.deleteMany({ where: { id: { in: [adminId, memberId] } } });
    await authPrisma.$disconnect();
    await userPrisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
