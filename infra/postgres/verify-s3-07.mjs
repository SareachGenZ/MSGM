import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

// Both actors can create weddings. Neither has a grant on the other's wedding.
export async function verifyOwners({ db, users, request, draft, eventId, roleId }) {
  const ownerB = randomUUID();
  await users.user.create({
    data: { id: ownerB, emailNormalized: ownerB + "@example.test", displayName: "Owner B" },
  });
  await users.platformRole.create({ data: { userId: ownerB, roleId } });
  const headers = { "x-actor-id": ownerB, "idempotency-key": randomUUID() };
  const asB = (path, status, body, method) => request(path, status, body, { headers, method });
  const title = "Private wedding B";
  const { data } = await asB("", 201, { ...draft, title });
  const id = data.eventId;
  const path = "/" + id;
  assert.notEqual(id, eventId);
  const grants = await users.eventAssignment.findMany({
    where: { eventId: id },
    include: { role: true },
  });
  assert.equal(grants.length, 1);
  assert.equal(grants[0].userId, ownerB);
  assert.equal(grants[0].role.name, "OWNER");
  assert.equal(grants[0].status, "ACTIVE");
  assert.deepEqual(
    (await asB("", 200)).data.map((row) => row.id),
    [id],
  );
  await asB("/" + eventId, 403);
  assert.deepEqual((await request("?q=Private", 200)).data, []);
  const snapshot = async () => ({
    wedding: await db.weddingEvent.findUniqueOrThrow({ where: { id } }),
    settings: await db.eventSetting.findUnique({ where: { eventId: id } }),
    history: await db.eventStatusHistory.findMany({ where: { eventId: id } }),
    messages: await db.outboxEvent.findMany({
      where: { aggregateId: id },
      orderBy: { aggregateVersion: "asc" },
    }),
  });
  const before = await snapshot();
  assert.equal(before.wedding.ownerId, ownerB);
  assert.equal(before.messages.length, 1);
  assert.equal(before.messages[0].payloadJson.assignmentId, grants[0].id);
  for (const suffix of ["", "/settings"]) {
    const denied = await request(path + suffix, 403);
    assert.equal(denied.data, undefined);
    assert.ok(!JSON.stringify(denied).includes(title));
    const change = suffix ? { allowedCurrencies: ["USD"] } : { title: "Unauthorized" };
    await request(path + suffix, 403, { expectedVersion: 1, ...change }, { method: "PATCH" });
  }
  const transition = path + "/transitions";
  await request(transition, 403, { expectedVersion: 1, toStatus: "UPCOMING" });
  await asB(transition, 409, { expectedVersion: 1, toStatus: "ACTIVE" });
  assert.deepEqual(await snapshot(), before);

  await asB(path, 200, { expectedVersion: 1, title: "Updated B" }, "PATCH");
  assert.equal((await asB(path, 200)).data.title, "Updated B");
  await request(path, 403);
  await asB(transition, 200, { expectedVersion: 2, toStatus: "UPCOMING" });
  const { messages, history } = await snapshot();
  assert.deepEqual(
    messages.map((row) => row.eventType),
    ["event.created", "event.metadata_updated", "event.status_changed"],
  );
  assert.ok(messages.every((row) => row.payloadJson.actorId === ownerB));
  assert.equal(history.length, 1);
  assert.equal(history[0].actorId, ownerB);
  assert.equal(history[0].toStatus, "UPCOMING");
  assert.equal(messages[2].payloadJson.historyId, history[0].id);
  console.log("PASS WG-S3-07 separate owners, denied writes, persisted update and audit linkage");
}

function requireRuntimeUrl(service) {
  const envName = `WGMS_TEST_${service.toUpperCase()}_URL`;
  const raw = process.env[envName];
  assert.ok(raw, `${envName} is required for standalone WG-S3-07 verification`);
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

async function waitForAuditEntries(auditPrisma, correlationIds, expectedCount) {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    const entries = await auditPrisma.auditEntry.findMany({
      where: { correlationId: { in: correlationIds } },
    });
    if (entries.length >= expectedCount) return entries;
    await new Promise((r) => setTimeout(r, 200));
  }
  const actual = await auditPrisma.auditEntry.findMany({
    where: { correlationId: { in: correlationIds } },
  });
  throw new Error(
    `Timed out waiting for ${expectedCount} AuditEntry rows (found ${actual.length}: ${actual.map((e) => e.action).join(", ")})`,
  );
}

async function runStandaloneSuite() {
  const authUrl = requireRuntimeUrl("auth");
  const userUrl = requireRuntimeUrl("user");
  const eventUrl = requireRuntimeUrl("event");
  const brokerUrl = process.env.BROKER_URL || "";
  const auditUrl = brokerUrl && process.env.WGMS_TEST_AUDIT_URL ? requireRuntimeUrl("audit") : null;

  const authRequire = createRequire(resolve(process.cwd(), "apps/auth-service/package.json"));
  const userRequire = createRequire(resolve(process.cwd(), "apps/user-service/package.json"));
  const eventRequire = createRequire(resolve(process.cwd(), "apps/event-service/package.json"));
  const { PrismaClient: AuthPrisma } = authRequire("./generated/prisma/index.js");
  const { PrismaClient: UserPrisma } = userRequire("./generated/prisma/index.js");
  const { PrismaClient: EventPrisma } = eventRequire("./generated/prisma/index.js");
  const { transitionEvent } = await import("../../apps/event-service/dist/lifecycle.js");
  const argon2 = authRequire("argon2");

  let auditPrisma = null;
  if (auditUrl) {
    const auditRequire = createRequire(resolve(process.cwd(), "apps/audit-service/package.json"));
    const { PrismaClient: AuditPrisma } = auditRequire("./generated/prisma/index.js");
    auditPrisma = new AuditPrisma({ datasourceUrl: auditUrl });
  }

  const authPrisma = new AuthPrisma({ datasourceUrl: authUrl });
  const userPrisma = new UserPrisma({ datasourceUrl: userUrl });
  const eventPrisma = new EventPrisma({ datasourceUrl: eventUrl });

  const internalToken = randomBytes(32).toString("hex");
  const { privateKey } = generateKeyPairSync("ed25519");
  const signingKeyPem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const password = "VerifyS307#StrongPassword!";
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
    staffAdmin: randomUUID(),
    collector: randomUUID(),
    viewer: randomUUID(),
    outsider: randomUUID(),
    pendingEvent: randomUUID(),
  };
  const createdEventIds = [];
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
        name: `S307_EVENT_CREATOR_${randomUUID().slice(0, 8)}`,
        description: "Synthetic WG-S3-07 event creator without platform admin permissions",
        isSystem: false,
        permissions: { create: [{ permissionId: eventsCreatePerm.id }] },
      },
    });
    creatorRoleId = creatorRole.id;

    const usersList = [
      { id: ids.ownerA, name: "Synthetic Owner A" },
      { id: ids.ownerB, name: "Synthetic Owner B" },
      { id: ids.platformAdminOnly, name: "Synthetic Platform Admin" },
      { id: ids.staffAdmin, name: "Synthetic Event Admin" },
      { id: ids.collector, name: "Synthetic Collector" },
      { id: ids.viewer, name: "Synthetic Viewer" },
      { id: ids.outsider, name: "Synthetic Outsider" },
    ];
    const emails = {};
    for (const u of usersList) {
      emails[u.id] = `s307-${u.id.slice(0, 8)}@example.test`;
    }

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

    // Seed an incomplete OwnerProvisioning record (assignmentId = null, no WeddingEvent row).
    await eventPrisma.ownerProvisioning.create({
      data: {
        eventId: ids.pendingEvent,
        ownerId: ids.ownerA,
        requestKey: randomUUID(),
        requestHash: randomUUID(),
        correlationId: randomUUID(),
        draft: {
          title: "Pending Invisible Wedding",
          coupleNames: ["Pending A", "Pending B"],
          startsAt: "2031-06-01T10:00:00Z",
        },
      },
    });

    const [userPort, authPort, eventPort, gatewayPort] = await Promise.all([
      reservePort(),
      reservePort(),
      reservePort(),
      reservePort(),
    ]);
    const userOrigin = `http://127.0.0.1:${userPort}`;
    const authOrigin = `http://127.0.0.1:${authPort}`;
    const eventOrigin = `http://127.0.0.1:${eventPort}`;
    const gatewayOrigin = `http://127.0.0.1:${gatewayPort}`;

    let auditOrigin;
    const queueName = `wgms.audit.s307.${randomUUID().slice(0, 8)}`;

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
        BROKER_URL: brokerUrl || undefined,
        OUTBOX_RELAY_INTERVAL_MS: "150",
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
        BROKER_URL: brokerUrl || undefined,
        OUTBOX_RELAY_INTERVAL_MS: "150",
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

    const readyWaits = [
      waitForReady(userProc, `${userOrigin}/health/ready`),
      waitForReady(authProc, `${authOrigin}/health/ready`),
      waitForReady(eventProc, `${eventOrigin}/health/ready`),
    ];

    if (auditPrisma && brokerUrl) {
      const auditPort = await reservePort();
      auditOrigin = `http://127.0.0.1:${auditPort}`;
      const auditProc = startProcess(
        "audit-service",
        resolve(process.cwd(), "apps/audit-service"),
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
          AUDIT_SERVICE_QUEUE: queueName,
        },
      );
      spawned.push(auditProc);
      readyWaits.push(waitForReady(auditProc, `${auditOrigin}/health/ready`));
    }

    await Promise.all(readyWaits);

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
        AUDIT_SERVICE_ORIGIN: auditOrigin,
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
      const json = text ? JSON.parse(text) : undefined;
      return { status: response.status, json, raw: text };
    }

    async function login(userId) {
      const res = await api(null, "POST", "/auth/login", { email: emails[userId], password });
      assert.equal(res.status, 200, `Login failed for ${userId}`);
      return {
        accessToken: res.json.data.accessToken,
        refreshToken: res.json.data.refreshToken,
      };
    }

    async function refreshSession(session) {
      const res = await api(null, "POST", "/auth/refresh", { refreshToken: session.refreshToken });
      assert.equal(res.status, 200, "Session refresh failed");
      session.accessToken = res.json.data.accessToken;
      session.refreshToken = res.json.data.refreshToken;
      return session.accessToken;
    }

    const sessions = {
      ownerA: await login(ids.ownerA),
      ownerB: await login(ids.ownerB),
      platformAdminOnly: await login(ids.platformAdminOnly),
      staffAdmin: await login(ids.staffAdmin),
      collector: await login(ids.collector),
      viewer: await login(ids.viewer),
      outsider: await login(ids.outsider),
    };
    const tokens = new Proxy(sessions, {
      get(target, prop) {
        return target[prop]?.accessToken;
      },
    });

    // 1. Incomplete provisioning must remain invisible and inaccessible.
    const listBefore = await api(tokens.ownerA, "GET", "/events");
    assert.equal(listBefore.status, 200);
    assert.deepEqual(listBefore.json.data, []);
    const pendingRead = await api(tokens.ownerA, "GET", `/events/${ids.pendingEvent}`);
    assert.ok([403, 404].includes(pendingRead.status));

    // 2. Owner A & Owner B create separate weddings through Gateway with idempotency checks.
    const draftA = {
      title: "Wedding Alpha Secret",
      coupleNames: ["Sokha", "Dara"],
      startsAt: "2031-03-15T10:00:00+07:00",
      timezone: "Asia/Phnom_Penh",
      venue: "Royal Hall Alpha",
      contact: "+855 12 000 001",
    };
    const draftB = {
      title: "Wedding Beta Confidential",
      coupleNames: ["Nary", "Vanna"],
      startsAt: "2031-04-20T09:00:00Z",
      timezone: "Asia/Phnom_Penh",
      venue: "Emerald Pavilion Beta",
      contact: "+855 12 000 002",
    };

    const keyA = randomUUID();
    const corrCreateA = randomUUID();
    const createA = await api(tokens.ownerA, "POST", "/events", draftA, {
      "idempotency-key": keyA,
      "x-correlation-id": corrCreateA,
    });
    assert.equal(createA.status, 201);
    const eventA = createA.json.data.eventId;
    createdEventIds.push(eventA);

    // Owner bootstrap increments authzVersion; stale token returns 401 until refreshed.
    assert.equal(
      (await api(tokens.ownerA, "POST", "/events", draftA, { "idempotency-key": keyA })).status,
      401,
    );
    await refreshSession(sessions.ownerA);

    const replayA = await api(tokens.ownerA, "POST", "/events", draftA, {
      "idempotency-key": keyA,
    });
    assert.equal(replayA.status, 201);
    assert.equal(replayA.json.data.eventId, eventA);

    const conflictKeyA = await api(
      tokens.ownerA,
      "POST",
      "/events",
      { ...draftA, title: "Changed Title" },
      { "idempotency-key": keyA },
    );
    assert.equal(conflictKeyA.status, 409);

    const createB = await api(tokens.ownerB, "POST", "/events", draftB, {
      "idempotency-key": randomUUID(),
    });
    assert.equal(createB.status, 201);
    const eventB = createB.json.data.eventId;
    createdEventIds.push(eventB);
    await refreshSession(sessions.ownerB);

    // Unprivileged outsider cannot create events.
    assert.equal(
      (await api(tokens.outsider, "POST", "/events", draftA, { "idempotency-key": randomUUID() }))
        .status,
      403,
    );

    // AC-M04: Owner assignments created automatically.
    const ownerAGrants = await userPrisma.eventAssignment.findMany({
      where: { eventId: eventA, status: "ACTIVE" },
      include: { role: true },
    });
    assert.equal(ownerAGrants.length, 1);
    assert.equal(ownerAGrants[0].userId, ids.ownerA);
    assert.equal(ownerAGrants[0].role.name, "OWNER");

    // 3. Owner A vs Owner B + D03 Platform Admin isolation across Gateway routes.
    const listA = await api(tokens.ownerA, "GET", "/events");
    assert.equal(listA.status, 200);
    assert.deepEqual(
      listA.json.data.map((row) => row.id),
      [eventA],
    );
    const searchBetaAsA = await api(tokens.ownerA, "GET", "/events?q=Confidential");
    assert.equal(searchBetaAsA.status, 200);
    assert.deepEqual(searchBetaAsA.json.data, []);

    const listAdmin = await api(tokens.platformAdminOnly, "GET", "/events");
    assert.equal(listAdmin.status, 200);
    assert.deepEqual(listAdmin.json.data, []);

    for (const [actorLabel, tok] of [
      ["ownerA->B", tokens.ownerA],
      ["platformAdmin->B", tokens.platformAdminOnly],
      ["outsider->B", tokens.outsider],
    ]) {
      for (const [method, path, body] of [
        ["GET", `/events/${eventB}`],
        ["PATCH", `/events/${eventB}`, { expectedVersion: 1, title: "Tamper" }],
        ["GET", `/events/${eventB}/settings`],
        ["PATCH", `/events/${eventB}/settings`, { expectedVersion: 1, allowedCurrencies: ["USD"] }],
        ["POST", `/events/${eventB}/transitions`, { expectedVersion: 1, toStatus: "UPCOMING" }],
        ["GET", `/events/${eventB}/assignments`],
        [
          "POST",
          `/events/${eventB}/assignments`,
          { userId: ids.collector, roleId: roles.COLLECTOR },
        ],
      ]) {
        const res = await api(tok, method, path, body);
        assert.equal(res.status, 403, `${actorLabel} ${method} ${path} expected 403`);
        assert.ok(!res.raw.includes(draftB.title), `Leaked Event B title to ${actorLabel}`);
        assert.ok(!res.raw.includes(draftB.venue), `Leaked Event B venue to ${actorLabel}`);
      }
      if (auditOrigin) {
        const auditRes = await api(tok, "GET", `/events/${eventB}/audit-logs`);
        assert.equal(auditRes.status, 403, `${actorLabel} GET audit-logs expected 403`);
      }
    }

    // Platform Admin without assignment denied Event A private reads/writes (D03).
    assert.equal((await api(tokens.platformAdminOnly, "GET", `/events/${eventA}`)).status, 403);
    assert.equal(
      (await api(tokens.platformAdminOnly, "GET", `/events/${eventA}/assignments`)).status,
      403,
    );

    // Cross-scope query/body ID mismatches blocked at Gateway/service boundary.
    assert.equal(
      (await api(tokens.ownerA, "GET", `/events/${eventA}?eventId=${eventB}`)).status,
      403,
    );
    assert.equal(
      (
        await api(tokens.ownerA, "PATCH", `/events/${eventA}`, {
          eventId: eventB,
          expectedVersion: 1,
          title: "Cross-scope",
        })
      ).status,
      403,
    );

    // 4. Delegated staff roles on Event A & permission matrix enforcement.
    const corrStaffAdmin = randomUUID();
    const assignAdmin = await api(
      tokens.ownerA,
      "POST",
      `/events/${eventA}/assignments`,
      { userId: ids.staffAdmin, roleId: roles.EVENT_ADMIN },
      { "x-correlation-id": corrStaffAdmin },
    );
    assert.equal(assignAdmin.status, 201);
    const assignCollector = await api(tokens.ownerA, "POST", `/events/${eventA}/assignments`, {
      userId: ids.collector,
      roleId: roles.COLLECTOR,
    });
    assert.equal(assignCollector.status, 201);
    const corrViewer = randomUUID();
    const assignViewer = await api(
      tokens.ownerA,
      "POST",
      `/events/${eventA}/assignments`,
      { userId: ids.viewer, roleId: roles.VIEWER },
      { "x-correlation-id": corrViewer },
    );
    assert.equal(assignViewer.status, 201);

    await Promise.all([
      refreshSession(sessions.staffAdmin),
      refreshSession(sessions.collector),
      refreshSession(sessions.viewer),
    ]);

    // EVENT_ADMIN cannot escalate to OWNER or PLATFORM_ADMIN, and lacks events.transition.
    assert.equal(
      (
        await api(tokens.staffAdmin, "POST", `/events/${eventA}/assignments`, {
          userId: ids.outsider,
          roleId: roles.OWNER,
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await api(tokens.staffAdmin, "POST", `/events/${eventA}/assignments`, {
          userId: ids.outsider,
          roleId: roles.PLATFORM_ADMIN,
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await api(tokens.staffAdmin, "POST", `/events/${eventA}/transitions`, {
          expectedVersion: 1,
          toStatus: "UPCOMING",
        })
      ).status,
      403,
    );

    // COLLECTOR and VIEWER can read Event A metadata, denied edits/settings/staff/transitions.
    for (const [roleName, tok] of [
      ["COLLECTOR", tokens.collector],
      ["VIEWER", tokens.viewer],
    ]) {
      assert.equal((await api(tok, "GET", `/events/${eventA}`)).status, 200, `${roleName} read`);
      assert.equal(
        (await api(tok, "PATCH", `/events/${eventA}`, { expectedVersion: 1, title: "Nope" }))
          .status,
        403,
      );
      assert.equal((await api(tok, "GET", `/events/${eventA}/settings`)).status, 403);
      assert.equal((await api(tok, "GET", `/events/${eventA}/assignments`)).status, 403);
      assert.equal(
        (
          await api(tok, "POST", `/events/${eventA}/transitions`, {
            expectedVersion: 1,
            toStatus: "UPCOMING",
          })
        ).status,
        403,
      );
    }

    // 5. AC-M05: Field, date, timezone, currency validation + optimistic concurrency.
    for (const bad of [
      { title: "   " },
      { coupleNames: [] },
      { timezone: "Mars/Olympus" },
      { startsAt: "2027-02-30T10:00:00Z" },
      { startsAt: "2027-05-01T09:30:00" },
    ]) {
      const res = await api(tokens.ownerA, "PATCH", `/events/${eventA}`, {
        expectedVersion: 1,
        ...bad,
      });
      assert.equal(res.status, 422, `Expected 422 for ${JSON.stringify(bad)}`);
    }
    assert.equal(
      (
        await api(tokens.ownerA, "PATCH", `/events/${eventA}/settings`, {
          expectedVersion: 1,
          allowedCurrencies: ["EUR"],
        })
      ).status,
      422,
    );

    const corrMeta = randomUUID();
    const patchMeta = await api(
      tokens.staffAdmin,
      "PATCH",
      `/events/${eventA}`,
      {
        expectedVersion: 1,
        title: "Wedding Alpha Updated",
        timezone: "Asia/Tokyo",
        startsAt: "2031-05-01T09:30:00+09:00",
        venue: "Updated Hall Alpha",
      },
      { "x-correlation-id": corrMeta },
    );
    assert.equal(patchMeta.status, 200);
    assert.equal(patchMeta.json.data.version, 2);
    assert.equal(patchMeta.json.data.startsAt, "2031-05-01T00:30:00.000Z");

    // Stale expectedVersion conflict.
    assert.equal(
      (
        await api(tokens.ownerA, "PATCH", `/events/${eventA}`, {
          expectedVersion: 1,
          title: "Stale",
        })
      ).status,
      409,
    );

    const corrSettings = randomUUID();
    const patchSettings = await api(
      tokens.staffAdmin,
      "PATCH",
      `/events/${eventA}/settings`,
      { expectedVersion: 2, allowedCurrencies: ["KHR"] },
      { "x-correlation-id": corrSettings },
    );
    assert.equal(patchSettings.status, 200);
    assert.equal(patchSettings.json.data.version, 3);
    assert.deepEqual(patchSettings.json.data.allowedCurrencies, ["KHR"]);
    assert.deepEqual(patchSettings.json.data.precisionPolicy, { KHR: 0, USD: 2 });

    // 6. AC-M04 / BR-09: Lifecycle transitions, archive read-only enforcement & audited reopen.
    assert.equal(
      (
        await api(tokens.ownerA, "POST", `/events/${eventA}/transitions`, {
          expectedVersion: 3,
          toStatus: "ACTIVE",
        })
      ).status,
      409,
    );

    const corrTransitions = [];
    for (const [idx, toStatus] of ["UPCOMING", "ACTIVE", "COMPLETED"].entries()) {
      const corr = randomUUID();
      corrTransitions.push(corr);
      const tr = await api(
        tokens.ownerA,
        "POST",
        `/events/${eventA}/transitions`,
        { expectedVersion: 3 + idx, toStatus },
        { "x-correlation-id": corr },
      );
      assert.equal(tr.status, 200);
      assert.equal(tr.json.data.status, toStatus);
      assert.equal(tr.json.data.version, 4 + idx);
    }

    // D07 closure guard rejects HTTP archive until Gift authority confirms closure.
    assert.equal(
      (
        await api(tokens.ownerA, "POST", `/events/${eventA}/transitions`, {
          expectedVersion: 6,
          toStatus: "ARCHIVED",
        })
      ).status,
      409,
    );

    // Exercise ARCHIVED read-only + audited reopen via authoritative transitionEvent.
    const corrArchive = randomUUID();
    await transitionEvent(
      eventPrisma,
      {
        correlationId: corrArchive,
        currentAccess: async () => ({
          actorId: ids.ownerA,
          eventId: eventA,
          active: true,
          role: "OWNER",
          permissions: ["events.transition"],
        }),
        archiveReady: async () => true,
      },
      { eventId: eventA, expectedVersion: 6, toStatus: "ARCHIVED", reason: "Closure verified" },
    );

    assert.equal((await api(tokens.ownerA, "GET", `/events/${eventA}`)).status, 200);
    assert.equal(
      (
        await api(tokens.ownerA, "PATCH", `/events/${eventA}`, {
          expectedVersion: 7,
          title: "Blocked while archived",
        })
      ).status,
      409,
    );
    assert.equal(
      (
        await api(tokens.ownerA, "PATCH", `/events/${eventA}/settings`, {
          expectedVersion: 7,
          allowedCurrencies: ["USD"],
        })
      ).status,
      409,
    );
    assert.equal(
      (
        await api(tokens.ownerA, "POST", `/events/${eventA}/assignments`, {
          userId: ids.outsider,
          roleId: roles.VIEWER,
        })
      ).status,
      409,
    );
    assert.equal(
      (
        await api(tokens.ownerA, "POST", `/events/${eventA}/transitions`, {
          expectedVersion: 7,
          toStatus: "COMPLETED",
        })
      ).status,
      400,
    );

    const corrReopen = randomUUID();
    const reopen = await api(
      tokens.ownerA,
      "POST",
      `/events/${eventA}/transitions`,
      { expectedVersion: 7, toStatus: "COMPLETED", reason: "Audited reopening for correction" },
      { "x-correlation-id": corrReopen },
    );
    assert.equal(reopen.status, 200);
    assert.equal(reopen.json.data.version, 8);

    const afterReopen = await api(tokens.ownerA, "PATCH", `/events/${eventA}`, {
      expectedVersion: 8,
      title: "Wedding Alpha Reopened",
    });
    assert.equal(afterReopen.status, 200);
    assert.equal(afterReopen.json.data.version, 9);

    // Event C: cancellation requires reason and is terminal read-only.
    const createC = await api(tokens.ownerA, "POST", "/events", draftA, {
      "idempotency-key": randomUUID(),
    });
    assert.equal(createC.status, 201);
    const eventC = createC.json.data.eventId;
    createdEventIds.push(eventC);
    await refreshSession(sessions.ownerA);
    assert.equal(
      (
        await api(tokens.ownerA, "POST", `/events/${eventC}/transitions`, {
          expectedVersion: 1,
          toStatus: "CANCELLED",
        })
      ).status,
      400,
    );
    const cancelReason = "Private venue cancellation reason";
    const cancelC = await api(tokens.ownerA, "POST", `/events/${eventC}/transitions`, {
      expectedVersion: 1,
      toStatus: "CANCELLED",
      reason: cancelReason,
    });
    assert.equal(cancelC.status, 200);
    assert.equal(
      (
        await api(tokens.ownerA, "PATCH", `/events/${eventC}`, {
          expectedVersion: 2,
          title: "Post-cancel edit",
        })
      ).status,
      409,
    );

    // 7. D04 0s revocation & deactivation with already-issued active JWTs.
    const corrRevokeViewer = randomUUID();
    const revokeViewer = await api(
      tokens.ownerA,
      "DELETE",
      `/events/${eventA}/assignments/${assignViewer.json.data.id}`,
      { expectedVersion: 1, reason: "Shift ended" },
      { "x-correlation-id": corrRevokeViewer },
    );
    assert.equal(revokeViewer.status, 200);
    assert.equal((await api(tokens.viewer, "GET", `/events/${eventA}`)).status, 401);
    await refreshSession(sessions.viewer);
    assert.equal((await api(tokens.viewer, "GET", `/events/${eventA}`)).status, 403);

    const deactivateStaff = await api(
      tokens.platformAdminOnly,
      "POST",
      `/users/${ids.staffAdmin}/deactivate`,
      { expectedVersion: 1, reason: "Account suspended" },
    );
    assert.equal(deactivateStaff.status, 200);
    assert.equal((await api(tokens.staffAdmin, "GET", `/events/${eventA}`)).status, 401);

    // 8. Audit records present & redacted across EventStatusHistory, OutboxEvent, and AuditEntry.
    const historyA = await eventPrisma.eventStatusHistory.findMany({
      where: { eventId: eventA },
      orderBy: { version: "asc" },
    });
    assert.equal(historyA.length, 5);
    assert.equal(historyA.at(-1).reason, "Audited reopening for correction");
    assert.equal(historyA.at(-1).correlationId, corrReopen);

    const outboxA = await eventPrisma.outboxEvent.findMany({
      where: { aggregateId: eventA },
      orderBy: { aggregateVersion: "asc" },
    });
    assert.deepEqual(
      outboxA.map((r) => r.eventType),
      [
        "event.created",
        "event.metadata_updated",
        "event.settings_updated",
        "event.status_changed",
        "event.status_changed",
        "event.status_changed",
        "event.status_changed",
        "event.status_changed",
        "event.metadata_updated",
      ],
    );
    assert.ok(outboxA.every((r) => r.eventIdScope === eventA));
    const outboxAJson = JSON.stringify(outboxA);
    for (const privateText of [
      draftA.title,
      draftA.venue,
      draftA.contact,
      "Audited reopening for correction",
    ]) {
      assert.equal(
        outboxAJson.includes(privateText),
        false,
        `Private detail leaked into event OutboxEvent: ${privateText}`,
      );
    }

    const outboxC = await eventPrisma.outboxEvent.findMany({ where: { aggregateId: eventC } });
    assert.equal(JSON.stringify(outboxC).includes(cancelReason), false);

    const userOutbox = await userPrisma.outboxEvent.findMany({
      where: { eventIdScope: eventA },
      orderBy: { createdAt: "asc" },
    });
    assert.ok(userOutbox.some((r) => r.eventType === "rbac.event_assignment_created"));
    assert.ok(userOutbox.some((r) => r.eventType === "rbac.event_assignment_revoked"));

    if (auditPrisma && brokerUrl) {
      const entries = await waitForAuditEntries(
        auditPrisma,
        [corrStaffAdmin, corrViewer, corrRevokeViewer],
        3,
      );
      assert.ok(entries.every((e) => e.eventId === eventA));
      const eventAuditRes = await api(tokens.ownerA, "GET", `/events/${eventA}/audit-logs`);
      assert.equal(eventAuditRes.status, 200);
      assert.ok(
        eventAuditRes.json.data.some((row) => row.correlationId === corrRevokeViewer),
        "Expected ownerA event audit query to return relayed RBAC revocation entry",
      );
    }

    console.log(
      "PASS WG-S3-07 end-to-end event isolation, provisioning, lifecycle, revocation and audit verification",
    );
  } finally {
    await Promise.allSettled(spawned.map((proc) => stopProcess(proc)));
    // event_app intentionally lacks DELETE on OwnerProvisioning, WeddingEvent, and EventStatusHistory.
    const userIds = [
      ids.ownerA,
      ids.ownerB,
      ids.platformAdminOnly,
      ids.staffAdmin,
      ids.collector,
      ids.viewer,
      ids.outsider,
    ];
    try {
      const sessions = await authPrisma.session.findMany({
        where: { userId: { in: userIds } },
        select: { id: true },
      });
      const sessionIds = sessions.map((s) => s.id);
      await authPrisma.outboxEvent.deleteMany({
        where: { aggregateId: { in: [...userIds, ...sessionIds] } },
      });
      await authPrisma.session.deleteMany({ where: { userId: { in: userIds } } });
      await authPrisma.credential.deleteMany({ where: { userId: { in: userIds } } });
      await userPrisma.outboxEvent.deleteMany({
        where: {
          OR: [{ eventIdScope: { in: createdEventIds } }, { aggregateId: { in: userIds } }],
        },
      });
      await userPrisma.eventAssignment.deleteMany({ where: { userId: { in: userIds } } });
      await userPrisma.platformRole.deleteMany({ where: { userId: { in: userIds } } });
      if (creatorRoleId) {
        await userPrisma.role.deleteMany({ where: { id: creatorRoleId } });
      }
      await userPrisma.user.deleteMany({ where: { id: { in: userIds } } });
    } catch {
      // Never mask a test assertion failure during best-effort cleanup on disposable DBs.
    }
    await Promise.allSettled([
      authPrisma.$disconnect(),
      userPrisma.$disconnect(),
      eventPrisma.$disconnect(),
      auditPrisma?.$disconnect(),
    ]);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  runStandaloneSuite().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
