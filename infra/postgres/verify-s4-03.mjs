import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { resolve } from "node:path";

function requireRuntimeUrl(service) {
  const envName = `WGMS_TEST_${service.toUpperCase()}_URL`;
  const raw = process.env[envName];
  assert.ok(raw, `${envName} is required for WG-S4-03 verification`);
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
  const { PrismaClient: AuthPrisma } = authRequire("./generated/prisma/index.js");
  const { PrismaClient: UserPrisma } = userRequire("./generated/prisma/index.js");
  const argon2 = authRequire("argon2");

  const authPrisma = new AuthPrisma({ datasourceUrl: authUrl });
  const userPrisma = new UserPrisma({ datasourceUrl: userUrl });

  const internalToken = randomBytes(32).toString("hex");
  const { privateKey } = generateKeyPairSync("ed25519");
  const signingKeyPem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const password = "VerifyS403#StrongPassword!";
  const passwordHash = await argon2.hash(password, {
    type: argon2.argon2id,
    memoryCost: 65_536,
    timeCost: 3,
    parallelism: 1,
  });

  const ids = { ownerA: randomUUID(), ownerB: randomUUID() };
  let creatorRoleId = null;
  const spawned = [];

  try {
    const eventsCreatePerm = await userPrisma.permission.findUniqueOrThrow({
      where: { code: "events.create" },
    });
    const creatorRole = await userPrisma.role.create({
      data: {
        scope: "PLATFORM",
        name: `S403_EVENT_CREATOR_${randomUUID().slice(0, 8)}`,
        description: "Synthetic WG-S4-03 event creator",
        isSystem: false,
        permissions: { create: [{ permissionId: eventsCreatePerm.id }] },
      },
    });
    creatorRoleId = creatorRole.id;

    const usersList = [
      { id: ids.ownerA, name: "S403 Owner A" },
      { id: ids.ownerB, name: "S403 Owner B" },
    ];
    const emails = Object.fromEntries(
      usersList.map((u) => [u.id, `s403-${u.id.slice(0, 8)}@example.test`]),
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
      data: usersList.map((u) => ({ userId: u.id, roleId: creatorRole.id })),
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
    };
    const tok = new Proxy(sessions, { get: (t, p) => t[p]?.accessToken });

    const draft = (title) => ({
      title,
      coupleNames: ["A", "B"],
      startsAt: "2031-10-01T09:00:00+07:00",
      timezone: "Asia/Phnom_Penh",
    });

    const evA = (
      await api(tok.ownerA, "POST", "/events", draft("Search Alpha"), {
        "idempotency-key": randomUUID(),
      })
    ).json.data.eventId;
    await refresh(sessions.ownerA);
    const evB = (
      await api(tok.ownerB, "POST", "/events", draft("Search Beta"), {
        "idempotency-key": randomUUID(),
      })
    ).json.data.eventId;
    await refresh(sessions.ownerB);

    const catFamily = (
      await api(tok.ownerA, "POST", `/events/${evA}/guest-categories`, { name: "Family" })
    ).json.data;
    const catFriends = (
      await api(tok.ownerA, "POST", `/events/${evA}/guest-categories`, { name: "Friends" })
    ).json.data;
    const grpVip = (await api(tok.ownerA, "POST", `/events/${evA}/guest-groups`, { name: "VIP" }))
      .json.data;

    // Seed 4 guests in Event A + 1 matching guest in Event B
    const g1 = (
      await api(tok.ownerA, "POST", `/events/${evA}/guests`, {
        name: "Bopha Chanthou",
        phone: "+855 12 111 222",
        email: "bopha@example.test",
        categoryId: catFamily.id,
        expectedAttendanceStatus: "ACCEPTED",
        actualAttendanceStatus: "ATTENDED",
      })
    ).json.data;
    const g2 = (
      await api(tok.ownerA, "POST", `/events/${evA}/guests`, {
        name: "Chantha Dara",
        phone: "+855 12 333 444",
        categoryId: catFriends.id,
        expectedAttendanceStatus: "DECLINED",
      })
    ).json.data;
    const g3 = (
      await api(tok.ownerA, "POST", `/events/${evA}/guests`, {
        name: "Arun Meas",
        email: "arun@example.test",
        categoryId: catFriends.id,
        expectedAttendanceStatus: "ACCEPTED",
      })
    ).json.data;
    const gArchived = (
      await api(tok.ownerA, "POST", `/events/${evA}/guests`, {
        name: "Bopha Chanthou",
        phone: "+855 12 999 000",
      })
    ).json.data;
    await api(tok.ownerA, "POST", `/events/${evA}/guests/${gArchived.id}/archive`, {
      expectedVersion: 1,
    });

    await api(tok.ownerA, "PUT", `/events/${evA}/guest-groups/${grpVip.id}/members/${g1.id}`);
    await api(tok.ownerA, "PUT", `/events/${evA}/guest-groups/${grpVip.id}/members/${g3.id}`);

    // Event B guest with identical name/phone/email must stay isolated
    const catB = (
      await api(tok.ownerB, "POST", `/events/${evB}/guest-categories`, { name: "Family" })
    ).json.data;
    await api(tok.ownerB, "POST", `/events/${evB}/guests`, {
      name: "Bopha Chanthou",
      phone: "+855 12 111 222",
      email: "bopha@example.test",
      categoryId: catB.id,
    });

    // 1. Search by normalized name, phone, and email (event-scoped)
    const searchName = await api(tok.ownerA, "GET", `/events/${evA}/guests?q=chanthou`);
    assert.equal(searchName.status, 200);
    assert.deepEqual(
      searchName.json.data.map((r) => r.id),
      [g1.id],
    );
    assert.equal(searchName.json.data[0].categoryName, "Family");
    assert.deepEqual(searchName.json.data[0].groups, [{ id: grpVip.id, name: "VIP" }]);

    const searchPhone = await api(tok.ownerA, "GET", `/events/${evA}/guests?q=333%20444`);
    assert.deepEqual(
      searchPhone.json.data.map((r) => r.id),
      [g2.id],
    );

    const searchEmail = await api(tok.ownerA, "GET", `/events/${evA}/guests?q=ARUN@EXAMPLE.TEST`);
    assert.deepEqual(
      searchEmail.json.data.map((r) => r.id),
      [g3.id],
    );

    // 2. Allowlist filters: categoryId, groupId, expectedAttendanceStatus, actualAttendanceStatus, cross-event categoryId
    const filterCatGroup = await api(
      tok.ownerA,
      "GET",
      `/events/${evA}/guests?categoryId=${catFriends.id}&groupId=${grpVip.id}&expectedAttendanceStatus=ACCEPTED`,
    );
    assert.equal(filterCatGroup.status, 200);
    assert.deepEqual(
      filterCatGroup.json.data.map((r) => r.id),
      [g3.id],
    );

    const filterActual = await api(
      tok.ownerA,
      "GET",
      `/events/${evA}/guests?actualAttendanceStatus=ATTENDED`,
    );
    assert.deepEqual(
      filterActual.json.data.map((r) => r.id),
      [g1.id],
    );

    // Cross-event categoryId returns empty without leaking Event B
    const crossCatFilter = await api(
      tok.ownerA,
      "GET",
      `/events/${evA}/guests?categoryId=${catB.id}`,
    );
    assert.equal(crossCatFilter.status, 200);
    assert.deepEqual(crossCatFilter.json.data, []);

    // Unexpected filter/sort rejected with 422
    assert.equal((await api(tok.ownerA, "GET", `/events/${evA}/guests?sort=invalid`)).status, 422);
    assert.equal((await api(tok.ownerA, "GET", `/events/${evA}/guests?extraField=1`)).status, 422);

    // 3. Sorted bounded pagination (name_asc)
    const p1 = await api(tok.ownerA, "GET", `/events/${evA}/guests?sort=name_asc&limit=2`);
    assert.equal(p1.status, 200);
    assert.deepEqual(
      p1.json.data.map((r) => r.id),
      [g3.id, g1.id],
    );
    assert.ok(p1.json.meta.nextCursor);
    const p2 = await api(
      tok.ownerA,
      "GET",
      `/events/${evA}/guests?sort=name_asc&limit=2&cursor=${encodeURIComponent(p1.json.meta.nextCursor)}`,
    );
    assert.equal(p2.status, 200);
    assert.deepEqual(
      p2.json.data.map((r) => r.id),
      [g2.id],
    );
    assert.equal(p2.json.meta.nextCursor, null);

    // 4. Duplicate hints are event-scoped, ignore archived peers, and NEVER block legitimate same-name guests
    const dupPreview = await api(
      tok.ownerA,
      "GET",
      `/events/${evA}/guests/duplicates?name=${encodeURIComponent("  bopha  chanthou ")}&phone=${encodeURIComponent("+85512111222")}`,
    );
    assert.equal(dupPreview.status, 200);
    assert.equal(dupPreview.json.meta.hasDuplicates, true);
    assert.deepEqual(dupPreview.json.data, [
      {
        id: g1.id,
        name: "Bopha Chanthou",
        phone: "+855 12 111 222",
        email: "bopha@example.test",
        matchReasons: ["NAME", "PHONE"],
      },
    ]);

    // excludeGuestId hides self from duplicate hints
    const dupExcludeSelf = await api(
      tok.ownerA,
      "GET",
      `/events/${evA}/guests/duplicates?name=Bopha+Chanthou&excludeGuestId=${g1.id}`,
    );
    assert.equal(dupExcludeSelf.json.meta.hasDuplicates, false);

    // Creating a legitimate second guest with identical name succeeds (201) and surfaces advisory duplicateHints
    const sameNameCreate = await api(tok.ownerA, "POST", `/events/${evA}/guests`, {
      name: "Bopha Chanthou",
      notes: "Cousin with same name",
    });
    assert.equal(sameNameCreate.status, 201);
    assert.equal(sameNameCreate.json.meta.duplicateHints.length, 1);
    assert.equal(sameNameCreate.json.meta.duplicateHints[0].id, g1.id);
    assert.deepEqual(sameNameCreate.json.meta.duplicateHints[0].matchReasons, ["NAME"]);

    console.log(
      "PASS WG-S4-03 event-scoped guest search, allowlist filters, sorted cursor pagination and non-blocking duplicate hints",
    );
  } finally {
    await Promise.allSettled(spawned.map((proc) => stopProcess(proc)));
    await Promise.allSettled([authPrisma.$disconnect(), userPrisma.$disconnect()]);
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
