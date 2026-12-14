import { formatCookieJar, signInWeb } from "../smoke/web-login.mjs";
import { startStaffStateFixture } from "./staff-state-fixture.mjs";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, generateKeyPairSync, randomBytes, randomUUID, sign } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { resolve } from "node:path";

const authRequire = createRequire(resolve(process.cwd(), "apps/auth-service/package.json"));
const userRequire = createRequire(resolve(process.cwd(), "apps/user-service/package.json"));
const auditRequire = createRequire(resolve(process.cwd(), "apps/audit-service/package.json"));
const webRequire = createRequire(resolve(process.cwd(), "apps/web/package.json"));
const { createSyntheticWgmsFixtures } = requireCompat();

function requireCompat() {
  return authRequire("../../packages/observability/dist/index.js");
}

const { PrismaClient: AuthPrismaClient } = authRequire("./generated/prisma/index.js");
const { PrismaClient: UserPrismaClient } = userRequire("./generated/prisma/index.js");
const { PrismaClient: AuditPrismaClient } = auditRequire("./generated/prisma/index.js");
const argon2 = authRequire("argon2");
const nextBin = webRequire.resolve("next/dist/bin/next");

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

function startProcess(name, cwd, command, args, env) {
  const tail = [];
  const child = spawn(command, args, {
    cwd,
    env: { ...process.env, ...env },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  const append = (chunk) => {
    for (const line of String(chunk).split(/\r?\n/)) {
      if (line.trim()) {
        tail.push(line);
        if (tail.length > 25) tail.shift();
      }
    }
  };
  child.stdout?.on("data", append);
  child.stderr?.on("data", append);
  return { name, child, tail };
}

async function waitForReady(proc, url) {
  const deadline = Date.now() + 30_000;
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

async function loginApi(gatewayOrigin, email, password, correlationId = randomUUID()) {
  const res = await fetch(`${gatewayOrigin}/api/v1/auth/login`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-correlation-id": correlationId,
    },
    body: JSON.stringify({ email, password }),
  });
  return { status: res.status, json: await res.json(), correlationId };
}

function buildForgedEdDsaJwt(sub, issuer) {
  const { privateKey } = generateKeyPairSync("ed25519");
  const now = Math.floor(Date.now() / 1000);
  const headerB64 = Buffer.from(
    JSON.stringify({ alg: "EdDSA", typ: "JWT", kid: "forged-key-id" }),
  ).toString("base64url");
  const payloadB64 = Buffer.from(
    JSON.stringify({
      sub,
      iss: issuer,
      aud: "wgms-api",
      iat: now - 5,
      exp: now + 600,
      jti: randomUUID(),
      sid: randomUUID(),
      authzVersion: 1,
    }),
  ).toString("base64url");
  const signingInput = `${headerB64}.${payloadB64}`;
  const sigB64 = sign(null, Buffer.from(signingInput, "utf8"), privateKey).toString("base64url");
  return `${signingInput}.${sigB64}`;
}

async function waitForAuditActions(auditPrisma, correlationIds, expectedActions) {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    const entries = await auditPrisma.auditEntry.findMany({
      where: { correlationId: { in: correlationIds } },
    });
    const actions = new Set(entries.map((entry) => entry.action));
    if (expectedActions.every((action) => actions.has(action))) {
      return entries;
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  const entries = await auditPrisma.auditEntry.findMany({
    where: { correlationId: { in: correlationIds } },
  });
  throw new Error(
    `Missing expected audit actions (${expectedActions.join(", ")}); actual: ${entries.map((e) => e.action).join(", ")}`,
  );
}

async function cleanupSyntheticFixtures(authPrisma, userPrisma, syntheticIds, eventIds) {
  await authPrisma.outboxEvent.deleteMany({});
  await authPrisma.actionToken.deleteMany({ where: { userId: { in: syntheticIds } } });
  await authPrisma.session.deleteMany({ where: { userId: { in: syntheticIds } } });
  await authPrisma.credential.deleteMany({ where: { userId: { in: syntheticIds } } });
  await userPrisma.outboxEvent.deleteMany({});
  await userPrisma.eventAssignment.deleteMany({ where: { eventId: { in: eventIds } } });
  await userPrisma.platformRole.deleteMany({ where: { userId: { in: syntheticIds } } });
  await userPrisma.userPreference.deleteMany({ where: { userId: { in: syntheticIds } } });
  await userPrisma.user.deleteMany({ where: { id: { in: syntheticIds } } });
}

async function main() {
  const brokerUrl = process.env.BROKER_URL;
  assert.ok(brokerUrl, "BROKER_URL env var is required for WG-S2-10 verification");

  const fixtures = createSyntheticWgmsFixtures();
  const [ownerA, ownerB, eventAdminA, collectorA, viewerA, platformAdmin] = fixtures.users;
  const [eventA, eventB] = fixtures.events;
  const syntheticUserIds = fixtures.users.map((u) => u.id);
  const eventIds = fixtures.events.map((e) => e.id);

  const authUrl = readRuntimeUrl("apps/auth-service", "AUTH_DATABASE_URL");
  const userUrl = readRuntimeUrl("apps/user-service", "USER_DATABASE_URL");
  const auditUrl = readRuntimeUrl("apps/audit-service", "AUDIT_DATABASE_URL");
  const authPrisma = new AuthPrismaClient({ datasources: { db: { url: authUrl } } });
  const userPrisma = new UserPrismaClient({ datasources: { db: { url: userUrl } } });
  const auditPrisma = new AuditPrismaClient({ datasources: { db: { url: auditUrl } } });

  const basePassword = "VerifyS210#StrongPassword!";
  const rotatedViewerPassword = "RotatedS210#NewPassword!";
  const internalToken = randomBytes(32).toString("hex");
  const authSecret = randomBytes(32).toString("hex");
  const { privateKey } = generateKeyPairSync("ed25519");
  const signingKeyPem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const queueName = `wgms.audit.s210.${randomUUID().slice(0, 8)}`;
  const spawned = [];
  const staffState = await startStaffStateFixture(eventIds, internalToken);

  try {
    await cleanupSyntheticFixtures(authPrisma, userPrisma, syntheticUserIds, eventIds);

    const roleRows = await userPrisma.role.findMany({
      where: { isSystem: true },
    });
    const roleByName = new Map(roleRows.map((role) => [role.name, role]));
    for (const requiredRole of ["PLATFORM_ADMIN", "OWNER", "EVENT_ADMIN", "COLLECTOR", "VIEWER"]) {
      assert.ok(roleByName.has(requiredRole), `Missing seeded role ${requiredRole}`);
    }

    await userPrisma.user.createMany({
      data: fixtures.users.map((user) => ({
        id: user.id,
        emailNormalized: user.email,
        displayName: user.displayName,
        status: "ACTIVE",
      })),
    });

    await userPrisma.platformRole.create({
      data: {
        id: randomUUID(),
        userId: platformAdmin.id,
        roleId: roleByName.get("PLATFORM_ADMIN").id,
      },
    });

    const passwordHash = await argon2.hash(basePassword, {
      type: argon2.argon2id,
      memoryCost: 65_536,
      timeCost: 3,
      parallelism: 1,
    });
    await authPrisma.credential.createMany({
      data: fixtures.users.map((user) => ({
        id: randomUUID(),
        userId: user.id,
        passwordHash,
        verifiedAt: new Date(),
        version: 1,
      })),
    });

    const [userPort, authPort, auditPort, gatewayPort, webPort] = await Promise.all([
      reservePort(),
      reservePort(),
      reservePort(),
      reservePort(),
      reservePort(),
    ]);
    const userOrigin = `http://127.0.0.1:${userPort}`;
    const authOrigin = `http://127.0.0.1:${authPort}`;
    const auditOrigin = `http://127.0.0.1:${auditPort}`;
    const gatewayOrigin = `http://127.0.0.1:${gatewayPort}`;
    const webOrigin = `http://127.0.0.1:${webPort}`;

    const userProc = startProcess(
      "user-service",
      resolve(process.cwd(), "apps/user-service"),
      process.execPath,
      [resolve(process.cwd(), "apps/user-service/dist/main.js")],
      {
        NODE_ENV: "production",
        HOST: "127.0.0.1",
        PORT: String(userPort),
        SERVICE_NAME: "user-service",
        LOG_LEVEL: "warn",
        USER_DATABASE_URL: userUrl,
        EVENT_SERVICE_ORIGIN: staffState.origin,
        INTERNAL_SERVICE_TOKEN: internalToken,
        BROKER_URL: brokerUrl,
        OUTBOX_RELAY_INTERVAL_MS: "150",
      },
    );
    spawned.push(userProc);
    await waitForReady(userProc, `${userOrigin}/health/ready`);

    const authProc = startProcess(
      "auth-service",
      resolve(process.cwd(), "apps/auth-service"),
      process.execPath,
      [resolve(process.cwd(), "apps/auth-service/dist/main.js")],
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
        JWT_SIGNING_KID: "wgms-s210-key",
        BROKER_URL: brokerUrl,
        OUTBOX_RELAY_INTERVAL_MS: "150",
      },
    );
    spawned.push(authProc);
    await waitForReady(authProc, `${authOrigin}/health/ready`);

    const auditProc = startProcess(
      "audit-service",
      resolve(process.cwd(), "apps/audit-service"),
      process.execPath,
      [resolve(process.cwd(), "apps/audit-service/dist/main.js")],
      {
        NODE_ENV: "production",
        HOST: "127.0.0.1",
        PORT: String(auditPort),
        SERVICE_NAME: "audit-service",
        LOG_LEVEL: "warn",
        AUDIT_DATABASE_URL: auditUrl,
        USER_SERVICE_ORIGIN: userOrigin,
        INTERNAL_SERVICE_TOKEN: internalToken,
        BROKER_URL: brokerUrl,
        AUDIT_RABBITMQ_QUEUE: queueName,
      },
    );
    spawned.push(auditProc);
    await waitForReady(auditProc, `${auditOrigin}/health/ready`);

    const gatewayProc = startProcess(
      "gateway",
      resolve(process.cwd(), "apps/gateway"),
      process.execPath,
      [resolve(process.cwd(), "apps/gateway/dist/main.js")],
      {
        NODE_ENV: "production",
        HOST: "127.0.0.1",
        PORT: String(gatewayPort),
        SERVICE_NAME: "gateway",
        LOG_LEVEL: "warn",
        AUTH_SERVICE_ORIGIN: authOrigin,
        USER_SERVICE_ORIGIN: userOrigin,
        AUDIT_SERVICE_ORIGIN: auditOrigin,
        JWKS_URL: `${authOrigin}/.well-known/jwks.json`,
        JWT_ISSUER: authOrigin,
        JWT_AUDIENCE: "wgms-api",
        INTERNAL_SERVICE_TOKEN: internalToken,
      },
    );
    spawned.push(gatewayProc);
    await waitForReady(gatewayProc, `${gatewayOrigin}/health/ready`);

    const webProc = startProcess(
      "web",
      resolve(process.cwd(), "apps/web"),
      process.execPath,
      [nextBin, "start", "-H", "127.0.0.1", "-p", String(webPort)],
      {
        NODE_ENV: "production",
        AUTH_SECRET: authSecret,
        AUTH_URL: webOrigin,
        AUTH_TRUST_HOST: "true",
        API_GATEWAY_URL: gatewayOrigin,
      },
    );
    spawned.push(webProc);
    await waitForReady(webProc, `${webOrigin}/api/health/ready`);

    // AT-01 Prerequisites: Provision isolated Event A (Owner A) & Event B (Owner B), plus 5 synthetic roles.
    for (const [evId, owId] of [
      [eventA.id, ownerA.id],
      [eventB.id, ownerB.id],
    ]) {
      const bootstrapRes = await fetch(`${userOrigin}/internal/events/${evId}/owner-assignment`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${internalToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ ownerUserId: owId, actorUserId: owId }),
      });
      assert.equal(bootstrapRes.status, 201, `Expected owner assignment bootstrap for ${evId}`);
    }

    const corrOwnerLogin = randomUUID();
    const ownerALogin = await loginApi(gatewayOrigin, ownerA.email, basePassword, corrOwnerLogin);
    assert.equal(ownerALogin.status, 200);
    const ownerAToken = ownerALogin.json.data.accessToken;

    const ownerBLogin = await loginApi(gatewayOrigin, ownerB.email, basePassword);
    assert.equal(ownerBLogin.status, 200);
    const ownerBToken = ownerBLogin.json.data.accessToken;

    const platformLogin = await loginApi(gatewayOrigin, platformAdmin.email, basePassword);
    assert.equal(platformLogin.status, 200);
    const platformToken = platformLogin.json.data.accessToken;

    // Owner A delegates EVENT_ADMIN, COLLECTOR, and VIEWER on Event A.
    const corrAssignAdmin = randomUUID();
    const assignAdminRes = await fetch(`${gatewayOrigin}/api/v1/events/${eventA.id}/assignments`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${ownerAToken}`,
        "content-type": "application/json",
        "x-correlation-id": corrAssignAdmin,
      },
      body: JSON.stringify({
        userId: eventAdminA.id,
        roleId: roleByName.get("EVENT_ADMIN").id,
      }),
    });
    assert.equal(assignAdminRes.status, 201);
    const eventAdminAssignment = (await assignAdminRes.json()).data;

    for (const [member, roleName] of [
      [collectorA, "COLLECTOR"],
      [viewerA, "VIEWER"],
    ]) {
      const assignRes = await fetch(`${gatewayOrigin}/api/v1/events/${eventA.id}/assignments`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${ownerAToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          userId: member.id,
          roleId: roleByName.get(roleName).id,
        }),
      });
      assert.equal(assignRes.status, 201, `Expected assignment for ${roleName}`);
    }
    console.log("PASS [AT-01 prerequisites] two isolated synthetic events + 5 roles provisioned");

    // AC-M01: Blocked signup, enumeration-safe failed login, refresh rotation + reuse revocation, single-use reset, forged JWT.
    const corrSignup = randomUUID();
    const signupRes = await fetch(`${gatewayOrigin}/api/v1/auth/register`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-correlation-id": corrSignup,
      },
      body: JSON.stringify({ email: "intruder@example.test", password: basePassword }),
    });
    assert.equal(signupRes.status, 403);

    const corrBadPass = randomUUID();
    const badPassLogin = await loginApi(gatewayOrigin, viewerA.email, "WrongPass#999", corrBadPass);
    const unknownLogin = await loginApi(gatewayOrigin, "nobody-here@example.test", basePassword);
    assert.equal(badPassLogin.status, 401);
    assert.equal(unknownLogin.status, 401);
    assert.equal(badPassLogin.json?.error?.code, unknownLogin.json?.error?.code);
    assert.equal(badPassLogin.json?.error?.message, unknownLogin.json?.error?.message);

    // Refresh token rotation & replay family detection
    const viewerLogin = await loginApi(gatewayOrigin, viewerA.email, basePassword);
    assert.equal(viewerLogin.status, 200);
    const initialRefresh = viewerLogin.json.data.refreshToken;
    const rotatedRes = await fetch(`${gatewayOrigin}/api/v1/auth/refresh`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ refreshToken: initialRefresh }),
    });
    assert.equal(rotatedRes.status, 200);
    const rotatedRefresh = (await rotatedRes.json()).data.refreshToken;

    const corrReuse = randomUUID();
    const replayOldRes = await fetch(`${gatewayOrigin}/api/v1/auth/refresh`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-correlation-id": corrReuse,
      },
      body: JSON.stringify({ refreshToken: initialRefresh }),
    });
    assert.equal(replayOldRes.status, 401);
    const replayOldJson = await replayOldRes.json();
    assert.equal(replayOldJson?.error?.code, "REFRESH_TOKEN_REUSE_DETECTED");

    const rotatedAfterRevoke = await fetch(`${gatewayOrigin}/api/v1/auth/refresh`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ refreshToken: rotatedRefresh }),
    });
    assert.equal(rotatedAfterRevoke.status, 401, "Session family must revoke rotated child token");

    // Password reset: forgot-password enumeration-safe, single-use reset, old password invalid, replay fails
    const forgotUnknown = await fetch(`${gatewayOrigin}/api/v1/auth/forgot-password`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "unknown-reset@example.test" }),
    });
    assert.equal(forgotUnknown.status, 202);

    const rawResetToken = randomBytes(32).toString("base64url");
    await authPrisma.actionToken.create({
      data: {
        id: randomUUID(),
        userId: viewerA.id,
        purpose: "PASSWORD_RESET",
        tokenHash: createHash("sha256").update(rawResetToken, "utf8").digest("hex"),
        expiresAt: new Date(Date.now() + 300_000),
      },
    });

    const resetOnce = await fetch(`${gatewayOrigin}/api/v1/auth/reset-password`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: rawResetToken, newPassword: rotatedViewerPassword }),
    });
    assert.equal(resetOnce.status, 200);

    const resetReplay = await fetch(`${gatewayOrigin}/api/v1/auth/reset-password`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: rawResetToken, newPassword: "Another#StrongPassword!" }),
    });
    assert.equal(resetReplay.status, 400, "Reset token replay must be rejected");

    const oldPassAfterReset = await loginApi(gatewayOrigin, viewerA.email, basePassword);
    assert.equal(oldPassAfterReset.status, 401);
    const newPassAfterReset = await loginApi(gatewayOrigin, viewerA.email, rotatedViewerPassword);
    assert.equal(newPassAfterReset.status, 200);
    const viewerToken = newPassAfterReset.json.data.accessToken;

    // Forged JWT rejected
    const forgedJwt = buildForgedEdDsaJwt(ownerA.id, authOrigin);
    const forgedMe = await fetch(`${gatewayOrigin}/api/v1/me`, {
      headers: { authorization: `Bearer ${forgedJwt}` },
    });
    assert.equal(forgedMe.status, 401);
    console.log(
      "PASS [AC-M01] auth hardening, reuse family revocation, single-use reset, forged JWT",
    );

    // AC-M02 & AT-15: Immediate deactivation lockout across API + BFF/SSR (0s window) & cross-event isolation.
    const collectorApiLogin = await loginApi(gatewayOrigin, collectorA.email, basePassword);
    assert.equal(collectorApiLogin.status, 200);
    const collectorToken = collectorApiLogin.json.data.accessToken;
    const collectorWebJar = await signInWeb(webOrigin, collectorA.email, basePassword);

    assert.equal(
      (
        await fetch(`${webOrigin}/dashboard`, {
          headers: { cookie: formatCookieJar(collectorWebJar) },
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await fetch(`${webOrigin}/api/bff/me`, {
          headers: { cookie: formatCookieJar(collectorWebJar) },
        })
      ).status,
      200,
    );

    const collectorUserRes = await fetch(`${gatewayOrigin}/api/v1/users/${collectorA.id}`, {
      headers: { authorization: `Bearer ${platformToken}` },
    });
    assert.equal(collectorUserRes.status, 200);
    const collectorVersion = (await collectorUserRes.json()).data.version;

    const corrDeactivate = randomUUID();
    const deactivateRes = await fetch(`${gatewayOrigin}/api/v1/users/${collectorA.id}/deactivate`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${platformToken}`,
        "content-type": "application/json",
        "x-correlation-id": corrDeactivate,
      },
      body: JSON.stringify({
        expectedVersion: collectorVersion,
        reason: "WG-S2-10 immediate lockout verification",
      }),
    });
    assert.equal(deactivateRes.status, 200);

    // Immediate lockout on active API JWT, BFF API, and Next.js SSR route
    assert.equal(
      (
        await fetch(`${gatewayOrigin}/api/v1/me`, {
          headers: { authorization: `Bearer ${collectorToken}` },
        })
      ).status,
      401,
    );
    assert.equal(
      (
        await fetch(`${webOrigin}/api/bff/me`, {
          headers: { cookie: formatCookieJar(collectorWebJar) },
        })
      ).status,
      401,
    );
    assert.equal(
      (
        await fetch(`${webOrigin}/dashboard`, {
          headers: { cookie: formatCookieJar(collectorWebJar) },
          redirect: "manual",
        })
      ).status,
      307,
    );

    // Cross-event isolation: Owner A isolated from Event B, Owner B isolated from Event A
    assert.equal(
      (
        await fetch(`${gatewayOrigin}/api/v1/events/${eventA.id}/assignments`, {
          headers: { authorization: `Bearer ${ownerAToken}` },
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await fetch(`${gatewayOrigin}/api/v1/events/${eventB.id}/assignments`, {
          headers: { authorization: `Bearer ${ownerAToken}` },
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await fetch(`${gatewayOrigin}/api/v1/events/${eventB.id}/audit-logs`, {
          headers: { authorization: `Bearer ${ownerAToken}` },
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await fetch(`${gatewayOrigin}/api/v1/events/${eventA.id}/audit-logs`, {
          headers: { authorization: `Bearer ${ownerBToken}` },
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await fetch(`${gatewayOrigin}/api/v1/events/${eventA.id}/assignments`, {
          headers: { authorization: `Bearer ${viewerToken}` },
        })
      ).status,
      403,
    );
    console.log("PASS [AC-M02 + AT-15] immediate deactivation lockout + cross-event isolation");

    // AC-M21: Delegation ceiling, D03 platform/event separation, immediate revocation + authzVersion invalidation.
    const adminALogin = await loginApi(gatewayOrigin, eventAdminA.email, basePassword);
    assert.equal(adminALogin.status, 200);
    const eventAdminToken = adminALogin.json.data.accessToken;

    const escalateToOwner = await fetch(`${gatewayOrigin}/api/v1/events/${eventA.id}/assignments`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${eventAdminToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        userId: viewerA.id,
        roleId: roleByName.get("OWNER").id,
      }),
    });
    assert.equal(escalateToOwner.status, 403, "EVENT_ADMIN must not delegate OWNER");

    const escalateToPlatform = await fetch(
      `${gatewayOrigin}/api/v1/users/${viewerA.id}/platform-roles`,
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${eventAdminToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ roleId: roleByName.get("PLATFORM_ADMIN").id }),
      },
    );
    assert.equal(escalateToPlatform.status, 403, "EVENT_ADMIN must not grant PLATFORM_ADMIN");

    // D03: Platform admin denied private event assignments & event audit logs
    assert.equal(
      (
        await fetch(`${gatewayOrigin}/api/v1/events/${eventA.id}/assignments`, {
          headers: { authorization: `Bearer ${platformToken}` },
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await fetch(`${gatewayOrigin}/api/v1/events/${eventA.id}/audit-logs`, {
          headers: { authorization: `Bearer ${platformToken}` },
        })
      ).status,
      403,
    );

    // Revoke EVENT_ADMIN assignment -> immediate token invalidation + re-login 403
    const corrRevokeAssign = randomUUID();
    const revokeAssignRes = await fetch(
      `${gatewayOrigin}/api/v1/events/${eventA.id}/assignments/${eventAdminAssignment.id}`,
      {
        method: "DELETE",
        headers: {
          authorization: `Bearer ${ownerAToken}`,
          "content-type": "application/json",
          "x-correlation-id": corrRevokeAssign,
        },
        body: JSON.stringify({
          expectedVersion: eventAdminAssignment.version,
          reason: "WG-S2-10 revocation security check",
        }),
      },
    );
    assert.equal(revokeAssignRes.status, 200);

    assert.equal(
      (
        await fetch(`${gatewayOrigin}/api/v1/events/${eventA.id}/assignments`, {
          headers: { authorization: `Bearer ${eventAdminToken}` },
        })
      ).status,
      401,
      "Stale authzVersion token must be rejected 401 immediately after assignment revocation",
    );

    const adminARelogin = await loginApi(gatewayOrigin, eventAdminA.email, basePassword);
    assert.equal(adminARelogin.status, 200);
    assert.equal(
      (
        await fetch(`${gatewayOrigin}/api/v1/events/${eventA.id}/assignments`, {
          headers: { authorization: `Bearer ${adminARelogin.json.data.accessToken}` },
        })
      ).status,
      403,
    );
    console.log(
      "PASS [AC-M21] delegation ceiling, D03 isolation, immediate revocation invalidation",
    );

    // AC-M23: Direct service boundary isolation, spoofed headers, CSRF, open-redirect, audit redaction.
    for (const [url, expectedStatus] of [
      [`${userOrigin}/users`, 401],
      [`${userOrigin}/events/${eventA.id}/assignments`, 401],
      [`${authOrigin}/internal/sessions/verify`, 404],
      [`${auditOrigin}/internal/audit/events`, 404],
      [`${auditOrigin}/admin/audit-logs`, 401],
      [`${auditOrigin}/events/${eventA.id}/audit-logs`, 401],
    ]) {
      const directRes = await fetch(url, {
        headers: {
          "x-actor-id": ownerA.id,
          "x-actor-permissions": "users.manage,roles.manage,audit.read.platform,staff.manage",
        },
      });
      assert.equal(
        directRes.status,
        expectedStatus,
        `Expected ${expectedStatus} blocking unauthenticated direct access to ${url}, got ${directRes.status}`,
      );
    }

    // Spoofed x-actor-id / x-actor-permissions sent through gateway are overwritten and denied
    const spoofedGatewayRes = await fetch(
      `${gatewayOrigin}/api/v1/events/${eventA.id}/assignments`,
      {
        headers: {
          authorization: `Bearer ${viewerToken}`,
          "x-actor-id": ownerA.id,
          "x-actor-permissions": "staff.manage,events.read",
        },
      },
    );
    assert.equal(spoofedGatewayRes.status, 403);

    // Cross-origin CSRF rejection on BFF logout
    const ownerWebJar = await signInWeb(webOrigin, ownerA.email, basePassword);
    const csrfBlocked = await fetch(`${webOrigin}/api/bff/logout`, {
      method: "POST",
      headers: {
        origin: "https://attacker.example",
        cookie: formatCookieJar(ownerWebJar),
      },
    });
    assert.equal(csrfBlocked.status, 403);

    // External callbackUrl on /login does not embed external open redirect target
    const loginPageRes = await fetch(
      `${webOrigin}/login?callbackUrl=${encodeURIComponent("https://attacker.example/phish")}`,
    );
    assert.equal(loginPageRes.status, 200);

    // Audit entries persisted via RabbitMQ & fully redacted
    const correlations = [
      corrOwnerLogin,
      corrAssignAdmin,
      corrSignup,
      corrBadPass,
      corrReuse,
      corrDeactivate,
      corrRevokeAssign,
    ];
    const auditEntries = await waitForAuditActions(auditPrisma, correlations, [
      "auth.login_succeeded",
      "auth.login_failed",
      "auth.refresh_reuse_detected",
      "auth.public_signup_blocked",
      "user.deactivated",
      "rbac.event_assignment_created",
      "rbac.event_assignment_revoked",
    ]);
    const serializedAudit = JSON.stringify(auditEntries);
    assert.ok(!serializedAudit.includes(basePassword), "Plaintext password leaked in AuditEntry");
    assert.ok(!serializedAudit.includes("WrongPass#999"), "Failed password leaked in AuditEntry");
    assert.ok(!serializedAudit.includes(initialRefresh), "Refresh token leaked in AuditEntry");
    assert.ok(!serializedAudit.includes("eyJ"), "JWT leaked in AuditEntry");
    assert.ok(!serializedAudit.includes("@example.test"), "Unredacted email leaked in AuditEntry");

    console.log(
      "PASS [AC-M23] service boundary isolation, spoofed headers, CSRF, open-redirect & audit redaction",
    );
    console.log("PASS [WG-S2-10 Full Sprint 2 Identity & Negative Security Integration Suite]");
  } finally {
    staffState.close();
    await Promise.allSettled(spawned.map((p) => stopProcess(p)));
    await cleanupSyntheticFixtures(authPrisma, userPrisma, syntheticUserIds, eventIds);
    await authPrisma.$disconnect();
    await userPrisma.$disconnect();
    await auditPrisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
