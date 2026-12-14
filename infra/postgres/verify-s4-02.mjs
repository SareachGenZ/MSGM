import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { resolve } from "node:path";

function requireRuntimeUrl(service) {
  const envName = `WGMS_TEST_${service.toUpperCase()}_URL`;
  const raw = process.env[envName];
  assert.ok(raw, `${envName} is required for WG-S4-02 verification`);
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
  const guestRequire = createRequire(resolve(process.cwd(), "apps/guest-service/package.json"));
  const { PrismaClient: AuthPrisma } = authRequire("./generated/prisma/index.js");
  const { PrismaClient: UserPrisma } = userRequire("./generated/prisma/index.js");
  const { PrismaClient: GuestPrisma } = guestRequire("./generated/prisma/index.js");
  const argon2 = authRequire("argon2");

  const authPrisma = new AuthPrisma({ datasourceUrl: authUrl });
  const userPrisma = new UserPrisma({ datasourceUrl: userUrl });
  const guestPrisma = new GuestPrisma({ datasourceUrl: guestUrl });

  const internalToken = randomBytes(32).toString("hex");
  const { privateKey } = generateKeyPairSync("ed25519");
  const signingKeyPem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const password = "VerifyS402#StrongPassword!";
  const passwordHash = await argon2.hash(password, {
    type: argon2.argon2id,
    memoryCost: 65_536,
    timeCost: 3,
    parallelism: 1,
  });

  const ids = {
    ownerA: randomUUID(),
    ownerB: randomUUID(),
    staffAdmin: randomUUID(),
    collector: randomUUID(),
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
        name: `S402_EVENT_CREATOR_${randomUUID().slice(0, 8)}`,
        description: "Synthetic WG-S4-02 event creator",
        isSystem: false,
        permissions: { create: [{ permissionId: eventsCreatePerm.id }] },
      },
    });
    creatorRoleId = creatorRole.id;

    const usersList = [
      { id: ids.ownerA, name: "S402 Owner A" },
      { id: ids.ownerB, name: "S402 Owner B" },
      { id: ids.staffAdmin, name: "S402 Event Admin" },
      { id: ids.collector, name: "S402 Collector" },
    ];
    const emails = Object.fromEntries(
      usersList.map((u) => [u.id, `s402-${u.id.slice(0, 8)}@example.test`]),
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
      ],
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
      return { status: response.status, json: text ? JSON.parse(text) : undefined };
    }

    async function login(userId) {
      const res = await api(null, "POST", "/auth/login", { email: emails[userId], password });
      assert.equal(res.status, 200);
      return { accessToken: res.json.data.accessToken, refreshToken: res.json.data.refreshToken };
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
      staffAdmin: await login(ids.staffAdmin),
      collector: await login(ids.collector),
    };
    const tok = new Proxy(sessions, { get: (t, p) => t[p]?.accessToken });

    const draft = (title) => ({
      title,
      coupleNames: ["A", "B"],
      startsAt: "2031-09-01T09:00:00+07:00",
      timezone: "Asia/Phnom_Penh",
    });

    const evA = (
      await api(tok.ownerA, "POST", "/events", draft("Taxonomy Alpha"), {
        "idempotency-key": randomUUID(),
      })
    ).json.data.eventId;
    await refresh(sessions.ownerA);
    const evC = (
      await api(tok.ownerA, "POST", "/events", draft("Taxonomy Cancelled"), {
        "idempotency-key": randomUUID(),
      })
    ).json.data.eventId;
    await refresh(sessions.ownerA);
    const evB = (
      await api(tok.ownerB, "POST", "/events", draft("Taxonomy Beta"), {
        "idempotency-key": randomUUID(),
      })
    ).json.data.eventId;
    await refresh(sessions.ownerB);

    await api(tok.ownerA, "POST", `/events/${evA}/assignments`, {
      userId: ids.staffAdmin,
      roleId: roles.EVENT_ADMIN,
    });
    await api(tok.ownerA, "POST", `/events/${evA}/assignments`, {
      userId: ids.collector,
      roleId: roles.COLLECTOR,
    });
    await Promise.all([refresh(sessions.staffAdmin), refresh(sessions.collector)]);

    // 1. Permission boundary: COLLECTOR lacks groups.manage; EVENT_ADMIN has groups.manage.
    assert.equal((await api(tok.collector, "GET", `/events/${evA}/guest-categories`)).status, 403);
    assert.equal((await api(tok.collector, "GET", `/events/${evA}/guest-groups`)).status, 403);
    assert.equal((await api(tok.ownerB, "GET", `/events/${evA}/guest-categories`)).status, 403);

    // 2. Categories: create, case-insensitive uniqueness, update, archive, reference policy.
    const catFamilyRes = await api(tok.staffAdmin, "POST", `/events/${evA}/guest-categories`, {
      name: "  Family  ",
    });
    assert.equal(catFamilyRes.status, 201);
    const catFamily = catFamilyRes.json.data;
    assert.equal(catFamily.normalizedName, "family");

    // Duplicate case-insensitive category rejected with 409
    assert.equal(
      (
        await api(tok.ownerA, "POST", `/events/${evA}/guest-categories`, {
          name: "family",
        })
      ).status,
      409,
    );

    const catUnusedRes = await api(tok.ownerA, "POST", `/events/${evA}/guest-categories`, {
      name: "Temporary",
    });
    assert.equal(catUnusedRes.status, 201);
    const catUnused = catUnusedRes.json.data;

    const catBRes = await api(tok.ownerB, "POST", `/events/${evB}/guest-categories`, {
      name: "Family",
    });
    assert.equal(catBRes.status, 201);
    const catB = catBRes.json.data;

    // Cross-event category assignment blocked (404 at service + composite FK at PostgreSQL)
    assert.equal(
      (
        await api(tok.ownerA, "POST", `/events/${evA}/guests`, {
          name: "Cross Category Guest",
          categoryId: catB.id,
        })
      ).status,
      404,
    );
    await assert.rejects(
      guestPrisma.guest.create({
        data: { eventId: evA, name: "FK Test", normalizedName: "fk test", categoryId: catB.id },
      }),
      /Guest_eventId_categoryId_fkey/,
    );

    // Assign Event A category to Event A guest
    const guestARes = await api(tok.ownerA, "POST", `/events/${evA}/guests`, {
      name: "Guest In Family",
      categoryId: catFamily.id,
    });
    assert.equal(guestARes.status, 201);
    const guestA = guestARes.json.data;
    assert.equal(guestA.categoryId, catFamily.id);

    // Reference policy: deleting a referenced category is rejected (409) and DB ON DELETE RESTRICT also blocks it.
    assert.equal(
      (
        await api(tok.ownerA, "DELETE", `/events/${evA}/guest-categories/${catFamily.id}`, {
          expectedVersion: 1,
        })
      ).status,
      409,
    );
    await assert.rejects(
      guestPrisma.guestCategory.delete({ where: { id: catFamily.id } }),
      /Guest_eventId_categoryId_fkey/,
    );

    // Referenced category can be archived via PATCH, which blocks new assignments (409) while preserving existing guest link.
    const archivedCat = await api(
      tok.ownerA,
      "PATCH",
      `/events/${evA}/guest-categories/${catFamily.id}`,
      { expectedVersion: 1, archived: true },
    );
    assert.equal(archivedCat.status, 200);
    assert.ok(archivedCat.json.data.archivedAt);
    assert.equal(
      (
        await api(tok.ownerA, "POST", `/events/${evA}/guests`, {
          name: "Blocked Archived Cat",
          categoryId: catFamily.id,
        })
      ).status,
      409,
    );

    // Unreferenced category can be deleted cleanly
    assert.equal(
      (
        await api(tok.ownerA, "DELETE", `/events/${evA}/guest-categories/${catUnused.id}`, {
          expectedVersion: 1,
        })
      ).status,
      200,
    );

    // 3. Groups & cross-event membership isolation.
    const gVipRes = await api(tok.staffAdmin, "POST", `/events/${evA}/guest-groups`, {
      name: "VIP Table",
      description: "Front row",
    });
    assert.equal(gVipRes.status, 201);
    const gVip = gVipRes.json.data;

    const gOtherRes = await api(tok.ownerA, "POST", `/events/${evA}/guest-groups`, {
      name: "University Friends",
    });
    assert.equal(gOtherRes.status, 201);

    // Duplicate group name rejected (409)
    assert.equal(
      (await api(tok.ownerA, "POST", `/events/${evA}/guest-groups`, { name: "vip table" })).status,
      409,
    );

    // Search & list groups
    const searchGroups = await api(tok.staffAdmin, "GET", `/events/${evA}/guest-groups?q=VIP`);
    assert.equal(searchGroups.status, 200);
    assert.deepEqual(
      searchGroups.json.data.map((g) => g.id),
      [gVip.id],
    );

    // Create Event B guest and Event B group
    const guestB = (await api(tok.ownerB, "POST", `/events/${evB}/guests`, { name: "Guest B" }))
      .json.data;
    const groupB = (
      await api(tok.ownerB, "POST", `/events/${evB}/guest-groups`, { name: "Group B" })
    ).json.data;

    // Cross-event membership rejected at service (404) and PostgreSQL composite FK
    assert.equal(
      (await api(tok.ownerA, "PUT", `/events/${evA}/guest-groups/${gVip.id}/members/${guestB.id}`))
        .status,
      404,
    );
    assert.equal(
      (
        await api(
          tok.ownerA,
          "PUT",
          `/events/${evA}/guest-groups/${groupB.id}/members/${guestA.id}`,
        )
      ).status,
      404,
    );
    await assert.rejects(
      guestPrisma.guestGroupMember.create({
        data: { eventId: evA, groupId: gVip.id, guestId: guestB.id },
      }),
      /GuestGroupMember_eventId_guestId_fkey/,
    );

    // Idempotent PUT membership in same event
    assert.equal(
      (
        await api(
          tok.staffAdmin,
          "PUT",
          `/events/${evA}/guest-groups/${gVip.id}/members/${guestA.id}`,
        )
      ).status,
      200,
    );
    assert.equal(
      (
        await api(
          tok.staffAdmin,
          "PUT",
          `/events/${evA}/guest-groups/${gVip.id}/members/${guestA.id}`,
        )
      ).status,
      200,
    );
    const membersRes = await api(
      tok.staffAdmin,
      "GET",
      `/events/${evA}/guest-groups/${gVip.id}/members`,
    );
    assert.equal(membersRes.status, 200);
    assert.equal(membersRes.json.data.length, 1);

    // Archived guest cannot be added to a group (409)
    const guestArch = (
      await api(tok.ownerA, "POST", `/events/${evA}/guests`, { name: "Soon Archived" })
    ).json.data;
    await api(tok.ownerA, "POST", `/events/${evA}/guests/${guestArch.id}/archive`, {
      expectedVersion: 1,
    });
    assert.equal(
      (
        await api(
          tok.ownerA,
          "PUT",
          `/events/${evA}/guest-groups/${gVip.id}/members/${guestArch.id}`,
        )
      ).status,
      409,
    );

    // Remove member and delete group cleanly while Guest remains intact
    assert.equal(
      (
        await api(
          tok.staffAdmin,
          "DELETE",
          `/events/${evA}/guest-groups/${gVip.id}/members/${guestA.id}`,
        )
      ).status,
      200,
    );
    assert.equal(
      (
        await api(tok.ownerA, "DELETE", `/events/${evA}/guest-groups/${gVip.id}`, {
          expectedVersion: 1,
        })
      ).status,
      200,
    );
    assert.equal((await api(tok.ownerA, "GET", `/events/${evA}/guests/${guestA.id}`)).status, 200);

    // 4. Cancelled/archived event blocks taxonomy writes (BR-09).
    await api(tok.ownerA, "POST", `/events/${evC}/transitions`, {
      expectedVersion: 1,
      toStatus: "CANCELLED",
      reason: "Cancelled before taxonomy setup",
    });
    assert.equal((await api(tok.ownerA, "GET", `/events/${evC}/guest-categories`)).status, 200);
    assert.equal(
      (await api(tok.ownerA, "POST", `/events/${evC}/guest-categories`, { name: "Blocked" }))
        .status,
      409,
    );
    assert.equal(
      (await api(tok.ownerA, "POST", `/events/${evC}/guest-groups`, { name: "Blocked" })).status,
      409,
    );

    // 5. Redacted outbox events persisted for categories/groups without PII.
    const outbox = await guestPrisma.outboxEvent.findMany({
      where: { eventIdScope: evA },
      orderBy: { createdAt: "asc" },
    });
    const eventTypes = new Set(outbox.map((row) => row.eventType));
    for (const expected of [
      "guest.category_created",
      "guest.category_updated",
      "guest.category_deleted",
      "guest.group_created",
      "guest.group_deleted",
      "guest.group_member_added",
      "guest.group_member_removed",
    ]) {
      assert.ok(eventTypes.has(expected), `Missing outbox event ${expected}`);
    }
    const serialized = JSON.stringify(outbox);
    for (const label of ["VIP Table", "Front row", "Guest In Family", "Temporary"]) {
      assert.equal(serialized.includes(label), false, `Outbox leaked taxonomy label: ${label}`);
    }

    console.log(
      "PASS WG-S4-02 categories, reference deletion policy, groups, and cross-event composite FK isolation",
    );
  } finally {
    await Promise.allSettled(spawned.map((proc) => stopProcess(proc)));
    await Promise.allSettled([
      authPrisma.$disconnect(),
      userPrisma.$disconnect(),
      guestPrisma.$disconnect(),
    ]);
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
