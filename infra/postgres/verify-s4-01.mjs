import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { resolve } from "node:path";

function requireRuntimeUrl(service) {
  const envName = `WGMS_TEST_${service.toUpperCase()}_URL`;
  const raw = process.env[envName];
  assert.ok(raw, `${envName} is required for WG-S4-01 verification`);
  const url = new URL(raw);
  assert.equal(url.hostname, "127.0.0.1", `${envName} must target loopback 127.0.0.1`);
  assert.equal(url.username, `${service}_app`, `${envName} must use ${service}_app role`);
  assert.equal(url.pathname, `/wgms_${service}_db`, `${envName} must target wgms_${service}_db`);
  assert.ok(url.search === "" || url.search === "?connection_limit=5");
  return url.href;
}

function reservePort() {
  return new Promise((resolvePort, reject) => {
    const server = createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (!addr || typeof addr === "string") {
        server.close(() => reject(new Error("Failed to reserve local port")));
        return;
      }
      const { port } = addr;
      server.close((err) => (err ? reject(err) : resolvePort(port)));
    });
  });
}

function startProcess(name, cwd, args, env) {
  const tail = [];
  const child = spawn(process.execPath, args, {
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
      const response = await fetch(url, { signal: AbortSignal.timeout(2_000) });
      if (response.status === 200) return;
    } catch {
      // Retry until ready
    }
    await new Promise((r) => setTimeout(r, 200));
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
  const authUrl = requireRuntimeUrl("auth");
  const userUrl = requireRuntimeUrl("user");
  const eventUrl = requireRuntimeUrl("event");
  const guestUrl = requireRuntimeUrl("guest");

  const authRequire = createRequire(resolve(process.cwd(), "apps/auth-service/package.json"));
  const userRequire = createRequire(resolve(process.cwd(), "apps/user-service/package.json"));
  const eventRequire = createRequire(resolve(process.cwd(), "apps/event-service/package.json"));
  const guestRequire = createRequire(resolve(process.cwd(), "apps/guest-service/package.json"));
  const { PrismaClient: AuthPrisma } = authRequire("./generated/prisma/index.js");
  const { PrismaClient: UserPrisma } = userRequire("./generated/prisma/index.js");
  const { PrismaClient: EventPrisma } = eventRequire("./generated/prisma/index.js");
  const { PrismaClient: GuestPrisma } = guestRequire("./generated/prisma/index.js");
  const argon2 = authRequire("argon2");

  const authPrisma = new AuthPrisma({ datasourceUrl: authUrl });
  const userPrisma = new UserPrisma({ datasourceUrl: userUrl });
  const eventPrisma = new EventPrisma({ datasourceUrl: eventUrl });
  const guestPrisma = new GuestPrisma({ datasourceUrl: guestUrl });

  const internalToken = randomBytes(32).toString("hex");
  const { privateKey } = generateKeyPairSync("ed25519");
  const signingKeyPem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const password = "VerifyS401#StrongPassword!";
  const passwordHash = await argon2.hash(password, {
    type: argon2.argon2id,
    memoryCost: 65_536,
    timeCost: 3,
    parallelism: 1,
  });

  const ids = {
    ownerA: randomUUID(),
    ownerB: randomUUID(),
    platformAdminOnly: randomUUID(),
    collector: randomUUID(),
    viewer: randomUUID(),
    pendingEvent: randomUUID(),
  };
  let creatorRoleId = null;
  const spawned = [];

  try {
    const roles = Object.fromEntries(
      (await userPrisma.role.findMany({ where: { isSystem: true } })).map((r) => [r.name, r.id]),
    );
    const eventsCreatePerm = await userPrisma.permission.findUniqueOrThrow({
      where: { code: "events.create" },
    });
    const creatorRole = await userPrisma.role.create({
      data: {
        scope: "PLATFORM",
        name: `S401_EVENT_CREATOR_${randomUUID().slice(0, 8)}`,
        description: "Synthetic WG-S4-01 event creator",
        isSystem: false,
        permissions: { create: [{ permissionId: eventsCreatePerm.id }] },
      },
    });
    creatorRoleId = creatorRole.id;

    const usersList = [
      { id: ids.ownerA, name: "S401 Owner A" },
      { id: ids.ownerB, name: "S401 Owner B" },
      { id: ids.platformAdminOnly, name: "S401 Platform Admin" },
      { id: ids.collector, name: "S401 Collector" },
      { id: ids.viewer, name: "S401 Viewer" },
    ];
    const emails = Object.fromEntries(
      usersList.map((u) => [u.id, `s401-${u.id.slice(0, 8)}@example.test`]),
    );

    await userPrisma.user.createMany({
      data: usersList.map((u) => ({
        id: u.id,
        emailNormalized: emails[u.id],
        displayName: u.name,
        status: "ACTIVE",
      })),
    });
    await authPrisma.credential.createMany({
      data: usersList.map((u) => ({
        id: randomUUID(),
        userId: u.id,
        passwordHash,
        verifiedAt: new Date(),
        version: 1,
      })),
    });
    await userPrisma.platformRole.createMany({
      data: [
        { userId: ids.ownerA, roleId: creatorRole.id },
        { userId: ids.ownerB, roleId: creatorRole.id },
        { userId: ids.platformAdminOnly, roleId: roles.PLATFORM_ADMIN },
      ],
    });

    await eventPrisma.ownerProvisioning.create({
      data: {
        eventId: ids.pendingEvent,
        ownerId: ids.ownerA,
        requestKey: randomUUID(),
        requestHash: randomUUID(),
        correlationId: randomUUID(),
        draft: {
          title: "Pending Event S401",
          coupleNames: ["P1", "P2"],
          startsAt: "2031-07-01T10:00:00Z",
        },
      },
    });

    const [userPort, authPort, eventPort, guestPort, gatewayPort] = await Promise.all([
      reservePort(),
      reservePort(),
      reservePort(),
      reservePort(),
      reservePort(),
    ]);
    const userOrigin = `http://127.0.0.1:${userPort}`;
    const authOrigin = `http://127.0.0.1:${authPort}`;
    const eventOrigin = `http://127.0.0.1:${eventPort}`;
    const guestOrigin = `http://127.0.0.1:${guestPort}`;
    const gatewayOrigin = `http://127.0.0.1:${gatewayPort}`;

    const userProc = startProcess(
      "user-service",
      resolve(process.cwd(), "apps/user-service"),
      [resolve(process.cwd(), "apps/user-service/dist/main.js")],
      {
        NODE_ENV: "production",
        HOST: "127.0.0.1",
        PORT: String(userPort),
        SERVICE_NAME: "user-service",
        LOG_LEVEL: "warn",
        USER_DATABASE_URL: userUrl,
        EVENT_SERVICE_ORIGIN: eventOrigin,
        INTERNAL_SERVICE_TOKEN: internalToken,
      },
    );
    spawned.push(userProc);

    const authProc = startProcess(
      "auth-service",
      resolve(process.cwd(), "apps/auth-service"),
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
      },
    );
    spawned.push(authProc);

    const eventProc = startProcess(
      "event-service",
      resolve(process.cwd(), "apps/event-service"),
      [resolve(process.cwd(), "apps/event-service/dist/main.js")],
      {
        NODE_ENV: "production",
        HOST: "127.0.0.1",
        PORT: String(eventPort),
        SERVICE_NAME: "event-service",
        LOG_LEVEL: "warn",
        EVENT_DATABASE_URL: eventUrl,
        USER_SERVICE_ORIGIN: userOrigin,
        INTERNAL_SERVICE_TOKEN: internalToken,
      },
    );
    spawned.push(eventProc);

    const guestProc = startProcess(
      "guest-service",
      resolve(process.cwd(), "apps/guest-service"),
      [resolve(process.cwd(), "apps/guest-service/dist/main.js")],
      {
        NODE_ENV: "production",
        HOST: "127.0.0.1",
        PORT: String(guestPort),
        SERVICE_NAME: "guest-service",
        LOG_LEVEL: "warn",
        GUEST_DATABASE_URL: guestUrl,
        USER_SERVICE_ORIGIN: userOrigin,
        EVENT_SERVICE_ORIGIN: eventOrigin,
        INTERNAL_SERVICE_TOKEN: internalToken,
      },
    );
    spawned.push(guestProc);

    await Promise.all([
      waitForReady(userProc, `${userOrigin}/health/ready`),
      waitForReady(authProc, `${authOrigin}/health/ready`),
      waitForReady(eventProc, `${eventOrigin}/health/ready`),
      waitForReady(guestProc, `${guestOrigin}/health/ready`),
    ]);

    const gatewayProc = startProcess(
      "gateway",
      resolve(process.cwd(), "apps/gateway"),
      [resolve(process.cwd(), "apps/gateway/dist/main.js")],
      {
        NODE_ENV: "production",
        HOST: "127.0.0.1",
        PORT: String(gatewayPort),
        SERVICE_NAME: "gateway",
        LOG_LEVEL: "warn",
        AUTH_SERVICE_ORIGIN: authOrigin,
        USER_SERVICE_ORIGIN: userOrigin,
        EVENT_SERVICE_ORIGIN: eventOrigin,
        GUEST_SERVICE_ORIGIN: guestOrigin,
        JWKS_URL: `${authOrigin}/.well-known/jwks.json`,
        JWT_ISSUER: authOrigin,
        JWT_AUDIENCE: "wgms-api",
        INTERNAL_SERVICE_TOKEN: internalToken,
      },
    );
    spawned.push(gatewayProc);
    await waitForReady(gatewayProc, `${gatewayOrigin}/health/ready`);

    async function api(token, method, path, body, extraHeaders = {}) {
      const response = await fetch(`${gatewayOrigin}/api/v1${path}`, {
        method,
        headers: {
          ...(token ? { authorization: `Bearer ${token}` } : {}),
          "content-type": "application/json",
          ...extraHeaders,
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      const text = await response.text();
      return { status: response.status, json: text ? JSON.parse(text) : undefined, raw: text };
    }

    async function login(userId) {
      const res = await api(null, "POST", "/auth/login", { email: emails[userId], password });
      assert.equal(res.status, 200);
      return {
        accessToken: res.json.data.accessToken,
        refreshToken: res.json.data.refreshToken,
      };
    }

    async function refresh(session) {
      const res = await api(null, "POST", "/auth/refresh", { refreshToken: session.refreshToken });
      assert.equal(res.status, 200);
      session.accessToken = res.json.data.accessToken;
      session.refreshToken = res.json.data.refreshToken;
    }

    const sessions = {
      ownerA: await login(ids.ownerA),
      ownerB: await login(ids.ownerB),
      platformAdminOnly: await login(ids.platformAdminOnly),
      collector: await login(ids.collector),
      viewer: await login(ids.viewer),
    };
    const tok = new Proxy(sessions, { get: (t, p) => t[p]?.accessToken });

    // Create Event A, Event B, and Event C (to cancel later)
    const draftEvent = (title) => ({
      title,
      coupleNames: ["A", "B"],
      startsAt: "2031-08-01T09:00:00+07:00",
      timezone: "Asia/Phnom_Penh",
    });
    const evA = (
      await api(tok.ownerA, "POST", "/events", draftEvent("Guest Alpha"), {
        "idempotency-key": randomUUID(),
      })
    ).json.data.eventId;
    await refresh(sessions.ownerA);
    const evC = (
      await api(tok.ownerA, "POST", "/events", draftEvent("Guest Cancelled"), {
        "idempotency-key": randomUUID(),
      })
    ).json.data.eventId;
    await refresh(sessions.ownerA);
    const evB = (
      await api(tok.ownerB, "POST", "/events", draftEvent("Guest Beta"), {
        "idempotency-key": randomUUID(),
      })
    ).json.data.eventId;
    await refresh(sessions.ownerB);

    await api(tok.ownerA, "POST", `/events/${evA}/assignments`, {
      userId: ids.collector,
      roleId: roles.COLLECTOR,
    });
    await api(tok.ownerA, "POST", `/events/${evA}/assignments`, {
      userId: ids.viewer,
      roleId: roles.VIEWER,
    });
    await Promise.all([refresh(sessions.collector), refresh(sessions.viewer)]);

    // 1. PostgreSQL role & CHECK constraints enforced at database layer.
    await assert.rejects(
      guestPrisma.guest.create({
        data: { eventId: evA, name: "   ", normalizedName: "   " },
      }),
      /Guest_valid_invariants/,
    );
    await assert.rejects(
      guestPrisma.guest.create({
        data: { eventId: evA, name: "Neg", normalizedName: "neg", companionCount: -1 },
      }),
      /Guest_valid_invariants/,
    );

    // 2. Pending provisioning event cannot host guests.
    const pendingRes = await api(tok.ownerA, "GET", `/events/${ids.pendingEvent}/guests`);
    assert.ok([403, 404].includes(pendingRes.status));

    // 3. Create guests with D10 optional fields and D16 separate expected/actual attendance.
    const g1Res = await api(tok.ownerA, "POST", `/events/${evA}/guests`, {
      name: "  Sokha   Chanthou  ",
      phone: "+855 12 345 678",
      email: "Sokha@Example.Test",
      relationship: "Family",
      companionCount: 2,
      expectedAttendanceStatus: "ACCEPTED",
      actualAttendanceStatus: "ATTENDED",
      actualAttendanceCount: 3,
      notes: "VIP table 1",
    });
    assert.equal(g1Res.status, 201);
    const g1 = g1Res.json.data;
    assert.equal(g1.normalizedName, "sokha chanthou");
    assert.equal(g1.email, "sokha@example.test");
    assert.equal(g1.archivedAt, null);
    assert.equal(g1.version, 1);

    const g2Res = await api(tok.collector, "POST", `/events/${evA}/guests`, { name: "Dara Kim" });
    assert.equal(g2Res.status, 201);
    const g2 = g2Res.json.data;

    const g3Res = await api(tok.ownerA, "POST", `/events/${evA}/guests`, { name: "Maly Touch" });
    assert.equal(g3Res.status, 201);

    const gBRes = await api(tok.ownerB, "POST", `/events/${evB}/guests`, {
      name: "Private Guest B",
      phone: "+855 99 999 999",
    });
    assert.equal(gBRes.status, 201);
    const guestB = gBRes.json.data;

    // Validation rejections (422 / 404 / 403).
    for (const bad of [
      { name: "   " },
      { name: "Valid", companionCount: -1 },
      { name: "Valid", actualAttendanceCount: -1 },
      { name: "Valid", email: "bad-email" },
      { name: "Valid", categoryId: "not-a-uuid" },
    ]) {
      assert.equal(
        (await api(tok.ownerA, "POST", `/events/${evA}/guests`, bad)).status,
        422,
        `Expected 422 for ${JSON.stringify(bad)}`,
      );
    }
    assert.equal(
      (
        await api(tok.ownerA, "POST", `/events/${evA}/guests`, {
          name: "Valid",
          categoryId: randomUUID(),
        })
      ).status,
      404,
    );
    assert.equal(
      (await api(tok.ownerA, "POST", `/events/${evA}/guests`, { name: "Cross", eventId: evB }))
        .status,
      403,
    );

    // 4. Cross-event isolation & D03 platform admin isolation.
    assert.equal((await api(tok.ownerB, "GET", `/events/${evA}/guests`)).status, 403);
    assert.equal((await api(tok.platformAdminOnly, "GET", `/events/${evA}/guests`)).status, 403);
    // Owner A attempting to read/update/archive Event B's guest under Event A route returns 404.
    assert.equal((await api(tok.ownerA, "GET", `/events/${evA}/guests/${guestB.id}`)).status, 404);
    assert.equal(
      (
        await api(tok.ownerA, "PATCH", `/events/${evA}/guests/${guestB.id}`, {
          expectedVersion: 1,
          name: "Tamper",
        })
      ).status,
      404,
    );
    assert.equal(
      (
        await api(tok.ownerA, "POST", `/events/${evA}/guests/${guestB.id}/archive`, {
          expectedVersion: 1,
        })
      ).status,
      404,
    );

    // 5. Role boundaries: VIEWER read-only, COLLECTOR no archive.
    assert.equal((await api(tok.viewer, "GET", `/events/${evA}/guests`)).status, 200);
    assert.equal((await api(tok.viewer, "GET", `/events/${evA}/guests/${g1.id}`)).status, 200);
    assert.equal(
      (await api(tok.viewer, "POST", `/events/${evA}/guests`, { name: "Denied" })).status,
      403,
    );
    assert.equal(
      (
        await api(tok.collector, "POST", `/events/${evA}/guests/${g2.id}/archive`, {
          expectedVersion: 1,
        })
      ).status,
      403,
    );

    // 6. Update with optimistic concurrency + archive preservation.
    const patchG1 = await api(tok.collector, "PATCH", `/events/${evA}/guests/${g1.id}`, {
      expectedVersion: 1,
      companionCount: 4,
      notes: null,
    });
    assert.equal(patchG1.status, 200);
    assert.equal(patchG1.json.data.version, 2);
    assert.equal(patchG1.json.data.companionCount, 4);
    assert.equal(patchG1.json.data.notes, null);
    assert.equal(
      (
        await api(tok.ownerA, "PATCH", `/events/${evA}/guests/${g1.id}`, {
          expectedVersion: 1,
          companionCount: 5,
        })
      ).status,
      409,
    );

    const archivedG1 = await api(tok.ownerA, "POST", `/events/${evA}/guests/${g1.id}/archive`, {
      expectedVersion: 2,
    });
    assert.equal(archivedG1.status, 200);
    assert.ok(archivedG1.json.data.archivedAt);
    assert.equal(archivedG1.json.data.version, 3);

    // Archived guest rejects edits and repeat archive (409), cannot be deleted at DB level, remains readable.
    assert.equal(
      (
        await api(tok.ownerA, "PATCH", `/events/${evA}/guests/${g1.id}`, {
          expectedVersion: 3,
          name: "Mutate archived",
        })
      ).status,
      409,
    );
    assert.equal(
      (
        await api(tok.ownerA, "POST", `/events/${evA}/guests/${g1.id}/archive`, {
          expectedVersion: 3,
        })
      ).status,
      409,
    );
    await assert.rejects(guestPrisma.guest.delete({ where: { id: g1.id } }), /permission denied/);
    assert.equal((await api(tok.ownerA, "GET", `/events/${evA}/guests/${g1.id}`)).status, 200);

    // Default list hides archived; includeArchived=true restores it; cursor pagination returns non-overlapping pages.
    const activeList = await api(tok.ownerA, "GET", `/events/${evA}/guests`);
    assert.equal(activeList.status, 200);
    assert.equal(activeList.json.data.length, 2);
    assert.ok(activeList.json.data.every((row) => row.id !== g1.id));

    const page1 = await api(
      tok.ownerA,
      "GET",
      `/events/${evA}/guests?limit=2&includeArchived=true`,
    );
    assert.equal(page1.status, 200);
    assert.equal(page1.json.data.length, 2);
    assert.ok(page1.json.meta.nextCursor);
    const page2 = await api(
      tok.ownerA,
      "GET",
      `/events/${evA}/guests?limit=2&includeArchived=true&cursor=${encodeURIComponent(page1.json.meta.nextCursor)}`,
    );
    assert.equal(page2.status, 200);
    assert.equal(page2.json.data.length, 1);
    assert.equal(new Set([...page1.json.data, ...page2.json.data].map((row) => row.id)).size, 3);

    // 7. Internal guest reference endpoint enforces token + event scope.
    assert.equal(
      (await fetch(`${guestOrigin}/internal/events/${evA}/guests/${g1.id}`)).status,
      404,
    );
    assert.equal(
      (
        await fetch(`${guestOrigin}/internal/events/${evA}/guests/${guestB.id}`, {
          headers: { authorization: `Bearer ${internalToken}` },
        })
      ).status,
      404,
    );
    const refRes = await fetch(`${guestOrigin}/internal/events/${evA}/guests/${g1.id}`, {
      headers: { authorization: `Bearer ${internalToken}` },
    });
    assert.equal(refRes.status, 200);
    const refJson = await refRes.json();
    assert.equal(refJson.data.id, g1.id);
    assert.ok(refJson.data.archivedAt);

    // 8. Cancelled/archived event rejects guest writes (BR-09) while allowing reads.
    const cancelRes = await api(tok.ownerA, "POST", `/events/${evC}/transitions`, {
      expectedVersion: 1,
      toStatus: "CANCELLED",
      reason: "Cancelled before guest intake",
    });
    assert.equal(cancelRes.status, 200);
    assert.equal((await api(tok.ownerA, "GET", `/events/${evC}/guests`)).status, 200);
    assert.equal(
      (await api(tok.ownerA, "POST", `/events/${evC}/guests`, { name: "Late Guest" })).status,
      409,
    );

    // 9. Redacted outbox records written for guest lifecycle without PII.
    const outbox = await guestPrisma.outboxEvent.findMany({
      where: { aggregateId: g1.id },
      orderBy: { aggregateVersion: "asc" },
    });
    assert.deepEqual(
      outbox.map((row) => row.eventType),
      ["guest.created", "guest.updated", "guest.archived"],
    );
    assert.ok(outbox.every((row) => row.eventIdScope === evA));
    const serializedOutbox = JSON.stringify(outbox);
    for (const pii of ["Sokha", "345 678", "sokha@example.test", "VIP table 1"]) {
      assert.equal(serializedOutbox.includes(pii), false, `Guest PII leaked in outbox: ${pii}`);
    }

    console.log(
      "PASS WG-S4-01 guest schema, validation, event isolation, archive preservation and internal reference",
    );
  } finally {
    await Promise.allSettled(spawned.map((proc) => stopProcess(proc)));
    await Promise.allSettled([
      authPrisma.$disconnect(),
      userPrisma.$disconnect(),
      eventPrisma.$disconnect(),
      guestPrisma.$disconnect(),
    ]);
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
