import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";
import { createServer as createHttpServer } from "node:http";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { resolve } from "node:path";

function requireRuntimeUrl(service) {
  const envName = `WGMS_TEST_${service.toUpperCase()}_URL`;
  const raw = process.env[envName];
  assert.ok(raw, `${envName} is required for WG-S4-04 verification`);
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
  const password = "VerifyS404#StrongPassword!";
  const passwordHash = await argon2.hash(password, {
    type: argon2.argon2id,
    memoryCost: 65536,
    timeCost: 3,
    parallelism: 1,
  });

  const ids = {
    ownerA: randomUUID(),
    ownerB: randomUUID(),
    collector: randomUUID(),
    platformAdminOnly: randomUUID(),
    creatorRoleId: randomUUID(),
  };
  const syntheticUserIds = [ids.ownerA, ids.ownerB, ids.collector, ids.platformAdminOnly];
  const syntheticFiles = new Map();
  const spawned = [];
  let fileServer = null;

  try {
    const eventsCreatePerm = await userPrisma.permission.findUniqueOrThrow({
      where: { code: "events.create" },
    });
    const platformAdminRole = await userPrisma.role.findFirstOrThrow({
      where: { scope: "PLATFORM", name: "PLATFORM_ADMIN" },
    });
    const collectorRole = await userPrisma.role.findFirstOrThrow({
      where: { scope: "EVENT", name: "COLLECTOR" },
    });
    const creatorRole = await userPrisma.role.create({
      data: {
        id: ids.creatorRoleId,
        scope: "PLATFORM",
        name: `S404_CREATOR_${ids.creatorRoleId.slice(0, 8)}`,
        description: "Synthetic WG-S4-04 event creator",
      },
    });
    await userPrisma.rolePermission.create({
      data: { roleId: creatorRole.id, permissionId: eventsCreatePerm.id },
    });

    const usersList = [
      { id: ids.ownerA, name: "S404 Owner A" },
      { id: ids.ownerB, name: "S404 Owner B" },
      { id: ids.collector, name: "S404 Collector" },
      { id: ids.platformAdminOnly, name: "S404 Platform Admin" },
    ];
    const emails = Object.fromEntries(
      usersList.map((u) => [u.id, `s404-${u.id.slice(0, 8)}@example.test`]),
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
        { userId: ids.platformAdminOnly, roleId: platformAdminRole.id },
      ],
    });

    fileServer = createHttpServer((req, res) => {
      if (req.headers.authorization !== `Bearer ${internalToken}`) {
        res.statusCode = 401;
        res.end();
        return;
      }
      const match = /^\/internal\/events\/([^/]+)\/files\/([^/]+)\/validated-csv$/.exec(
        req.url ?? "",
      );
      if (!match) {
        res.statusCode = 404;
        res.end();
        return;
      }
      const [, reqEventId, reqFileId] = match;
      const entry = syntheticFiles.get(reqFileId.toLowerCase());
      if (!entry || entry.eventId.toLowerCase() !== reqEventId.toLowerCase()) {
        res.statusCode = 404;
        res.end();
        return;
      }
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ data: entry }));
    });
    await new Promise((resolveListen) => fileServer.listen(0, "127.0.0.1", resolveListen));
    const fileAddr = fileServer.address();
    assert.ok(fileAddr && typeof fileAddr !== "string");
    const fileOrigin = `http://127.0.0.1:${fileAddr.port}`;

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
        FILE_SERVICE_ORIGIN: fileOrigin,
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
      collector: await login(ids.collector),
      platformAdminOnly: await login(ids.platformAdminOnly),
    };
    const tok = new Proxy(sessions, { get: (t, p) => t[p]?.accessToken });

    const draft = (title) => ({
      title,
      coupleNames: ["A", "B"],
      startsAt: "2031-11-01T09:00:00+07:00",
      timezone: "Asia/Phnom_Penh",
    });

    const evA = (
      await api(tok.ownerA, "POST", "/events", draft("Import Alpha"), {
        "idempotency-key": randomUUID(),
      })
    ).json.data.eventId;
    await refresh(sessions.ownerA);

    const evB = (
      await api(tok.ownerB, "POST", "/events", draft("Import Beta"), {
        "idempotency-key": randomUUID(),
      })
    ).json.data.eventId;
    await refresh(sessions.ownerB);

    const assignCollector = await api(tok.ownerA, "POST", `/events/${evA}/assignments`, {
      userId: ids.collector,
      roleId: collectorRole.id,
    });
    assert.equal(assignCollector.status, 201);
    await refresh(sessions.collector);

    // Seed Family category and ArchivedCat in Event A + ForeignCat in Event B
    const catFamily = (
      await api(tok.ownerA, "POST", `/events/${evA}/guest-categories`, { name: "Family" })
    ).json.data;
    const catArchived = (
      await api(tok.ownerA, "POST", `/events/${evA}/guest-categories`, { name: "ArchivedCat" })
    ).json.data;
    assert.equal(
      (
        await api(tok.ownerA, "PATCH", `/events/${evA}/guest-categories/${catArchived.id}`, {
          expectedVersion: 1,
          archived: true,
        })
      ).status,
      200,
    );
    assert.equal(
      (await api(tok.ownerB, "POST", `/events/${evB}/guest-categories`, { name: "ForeignCat" }))
        .status,
      201,
    );

    // Seed existing guest in Event A to verify non-blocking duplicate hints during CSV preview/import
    const existingGuest = (
      await api(tok.ownerA, "POST", `/events/${evA}/guests`, {
        name: "Sokha Chanthou",
        phone: "+855 12 111 222",
      })
    ).json.data;

    // 1. Permission boundary: COLLECTOR & unassigned PLATFORM_ADMIN denied guests.import
    const sampleCsv =
      "\uFEFFname,phone,email,category,companionCount,expectedAttendance,notes\r\n" +
      'Sokha Chanthou,+855 12 111 222,sokha@example.test,Family,2,ACCEPTED,"=CMD|calc"\r\n' +
      "Bopha Seng,+855 12 333 444,bopha@example.test,Family,1,MAYBE,Legitimate guest\r\n" +
      ",099112233,bad-email,UnknownCat,-1,WRONG,Missing name\r\n" +
      "Dara Touch,+855 12 555 666,,ArchivedCat,0,PENDING,Archived cat rejected\r\n" +
      "Malis Kim,+855 12 777 888,,ForeignCat,0,PENDING,Cross-event cat rejected\r\n";

    assert.equal(
      (
        await api(tok.collector, "POST", `/events/${evA}/guest-imports/preview`, {
          csvContent: sampleCsv,
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await api(tok.platformAdminOnly, "POST", `/events/${evA}/guest-imports/preview`, {
          csvContent: sampleCsv,
        })
      ).status,
      403,
    );

    // 2. Preview validates rows without persisting guests
    const previewRes = await api(tok.ownerA, "POST", `/events/${evA}/guest-imports/preview`, {
      csvContent: sampleCsv,
      originalFileName: "wedding-list.csv",
    });
    assert.equal(previewRes.status, 200);
    assert.equal(previewRes.json.data.defaultPolicy, "PARTIAL_SUCCESS");
    assert.deepEqual(previewRes.json.data.rowCounts, { total: 5, valid: 2, invalid: 3 });
    assert.equal(previewRes.json.data.duplicateHintCount, 1);
    assert.equal(previewRes.json.data.rows[0].duplicateHints[0].existingGuestId, existingGuest.id);
    assert.equal(previewRes.json.data.rows[2].errorCode, "MISSING_REQUIRED_NAME");
    assert.equal(previewRes.json.data.rows[3].errorCode, "CATEGORY_NOT_FOUND");
    assert.equal(previewRes.json.data.rows[4].errorCode, "CATEGORY_NOT_FOUND");

    // Verify zero additional guests persisted during preview
    const beforeImportGuests = await guestPrisma.guest.count({ where: { eventId: evA } });
    assert.equal(beforeImportGuests, 1);

    // 3. Partial-success import (approved D10 default) + safe Idempotency-Key retries
    assert.equal(
      (
        await api(tok.ownerA, "POST", `/events/${evA}/guest-imports`, {
          csvContent: sampleCsv,
        })
      ).status,
      400,
    );

    const idemKey1 = randomUUID();
    const importRes1 = await api(
      tok.ownerA,
      "POST",
      `/events/${evA}/guest-imports`,
      { csvContent: sampleCsv, originalFileName: "wedding-list.csv" },
      { "idempotency-key": idemKey1 },
    );
    assert.equal(importRes1.status, 201);
    const job1 = importRes1.json.data;
    assert.equal(job1.policy, "PARTIAL_SUCCESS");
    assert.equal(job1.status, "PARTIAL_SUCCESS");
    assert.deepEqual(job1.rowCounts, { total: 5, imported: 2, invalid: 3, skipped: 0 });
    assert.equal(job1.duplicateHintCount, 1);

    // Same-name guest & formula text stored safely without execution or blocking
    const importedGuests = await guestPrisma.guest.findMany({
      where: { eventId: evA, id: { not: existingGuest.id } },
      orderBy: { name: "asc" },
    });
    assert.equal(importedGuests.length, 2);
    assert.equal(importedGuests[0].name, "Bopha Seng");
    assert.equal(importedGuests[0].categoryId, catFamily.id);
    assert.equal(importedGuests[1].name, "Sokha Chanthou");
    assert.equal(importedGuests[1].notes, "=CMD|calc");

    // Retry with identical Idempotency-Key & payload returns original jobId with zero extra inserts
    const replayRes = await api(
      tok.ownerA,
      "POST",
      `/events/${evA}/guest-imports`,
      { csvContent: sampleCsv, originalFileName: "wedding-list.csv" },
      { "idempotency-key": idemKey1 },
    );
    assert.equal(replayRes.status, 201);
    assert.equal(replayRes.json.data.id, job1.id);
    assert.equal(await guestPrisma.guest.count({ where: { eventId: evA } }), 3);

    // Reusing Idempotency-Key with altered payload or policy returns 409 CONFLICT
    assert.equal(
      (
        await api(
          tok.ownerA,
          "POST",
          `/events/${evA}/guest-imports`,
          { csvContent: sampleCsv, originalFileName: "wedding-list.csv", policy: "ALL_OR_NOTHING" },
          { "idempotency-key": idemKey1 },
        )
      ).status,
      409,
    );

    // Inspect paginated /errors (limit=2 -> 2 rows + cursor -> 1 row)
    const errPage1 = await api(
      tok.ownerA,
      "GET",
      `/events/${evA}/guest-imports/${job1.id}/errors?limit=2`,
    );
    assert.equal(errPage1.status, 200);
    assert.equal(errPage1.json.data.length, 2);
    assert.equal(errPage1.json.meta.hasMore, true);
    assert.equal(errPage1.json.data[0].rowNumber, 4);
    assert.equal(errPage1.json.data[1].rowNumber, 5);

    const errPage2 = await api(
      tok.ownerA,
      "GET",
      `/events/${evA}/guest-imports/${job1.id}/errors?limit=2&cursor=${encodeURIComponent(errPage1.json.meta.nextCursor)}`,
    );
    assert.equal(errPage2.status, 200);
    assert.equal(errPage2.json.data.length, 1);
    assert.equal(errPage2.json.data[0].rowNumber, 6);
    assert.equal(errPage2.json.meta.hasMore, false);

    // 4. ALL_OR_NOTHING rolls back all guest creation when any row fails
    const atomicRes = await api(
      tok.ownerA,
      "POST",
      `/events/${evA}/guest-imports`,
      {
        csvContent: "name,email\nValid Atomic,valid.atomic@example.test\nBroken Email,not-email\n",
        policy: "ALL_OR_NOTHING",
      },
      { "idempotency-key": randomUUID() },
    );
    assert.equal(atomicRes.status, 201);
    assert.equal(atomicRes.json.data.status, "FAILED");
    assert.deepEqual(atomicRes.json.data.rowCounts, {
      total: 2,
      imported: 0,
      invalid: 1,
      skipped: 1,
    });
    assert.equal(await guestPrisma.guest.count({ where: { eventId: evA } }), 3);

    const atomicRows = await api(
      tok.ownerA,
      "GET",
      `/events/${evA}/guest-imports/${atomicRes.json.data.id}/errors`,
    );
    assert.equal(atomicRows.status, 200);
    assert.deepEqual(
      atomicRows.json.data.map((r) => ({ rowNumber: r.rowNumber, outcome: r.outcome })),
      [
        { rowNumber: 2, outcome: "SKIPPED" },
        { rowNumber: 3, outcome: "FAILED" },
      ],
    );

    // 5. Early file-adapter contract (fileId) & cross-event file/job isolation
    const fileA = randomUUID();
    const fileBadMime = randomUUID();
    const fileCsv = "name,phone\nFile Imported Guest,+855 12 900 100\n";
    syntheticFiles.set(fileA, {
      fileId: fileA,
      eventId: evA,
      mimeType: "text/csv",
      sizeBytes: Buffer.byteLength(fileCsv, "utf8"),
      originalFileName: "from-file-service.csv",
      csvContent: fileCsv,
    });
    syntheticFiles.set(fileBadMime, {
      fileId: fileBadMime,
      eventId: evA,
      mimeType: "application/pdf",
      sizeBytes: 12,
      originalFileName: "bad.pdf",
      csvContent: "%PDF-1.4\n",
    });

    const fileImport = await api(
      tok.ownerA,
      "POST",
      `/events/${evA}/guest-imports`,
      { fileId: fileA },
      { "idempotency-key": randomUUID() },
    );
    assert.equal(fileImport.status, 201);
    assert.equal(fileImport.json.data.status, "COMPLETED");
    assert.equal(fileImport.json.data.fileId, fileA);
    assert.equal(await guestPrisma.guest.count({ where: { eventId: evA } }), 4);

    assert.equal(
      (
        await api(
          tok.ownerA,
          "POST",
          `/events/${evA}/guest-imports`,
          { fileId: fileBadMime },
          { "idempotency-key": randomUUID() },
        )
      ).status,
      422,
    );
    assert.equal(
      (
        await api(
          tok.ownerB,
          "POST",
          `/events/${evB}/guest-imports`,
          { fileId: fileA },
          { "idempotency-key": randomUUID() },
        )
      ).status,
      404,
    );
    assert.equal(
      (await api(tok.ownerB, "GET", `/events/${evA}/guest-imports/${job1.id}`)).status,
      403,
    );
    assert.equal(
      (await api(tok.ownerB, "GET", `/events/${evB}/guest-imports/${job1.id}`)).status,
      404,
    );

    // 6. Outbox contains non-PII import events and DB FK enforces same-event row links
    const outboxRows = await guestPrisma.outboxEvent.findMany({
      where: { aggregateId: { in: [job1.id, atomicRes.json.data.id, fileImport.json.data.id] } },
    });
    assert.equal(outboxRows.length, 3);
    for (const row of outboxRows) {
      const serialized = JSON.stringify(row.payloadJson);
      assert.equal(serialized.includes("Sokha"), false);
      assert.equal(serialized.includes("sokha@example.test"), false);
      assert.equal(serialized.includes("+855"), false);
    }

    await assert.rejects(() =>
      guestPrisma.guestImportRow.create({
        data: {
          id: randomUUID(),
          eventId: evB,
          importId: job1.id,
          rowNumber: 99,
          outcome: "FAILED",
          errorCode: "CROSS_EVENT_TEST",
        },
      }),
    );

    // 7. BR-09 cancelled event allows import reads/previews while blocking import mutations (409)
    const cancelRes = await api(tok.ownerA, "POST", `/events/${evA}/transitions`, {
      expectedVersion: 1,
      toStatus: "CANCELLED",
      reason: "Synthetic read-only check",
    });
    assert.equal(cancelRes.status, 200);
    assert.equal(
      (
        await api(
          tok.ownerA,
          "POST",
          `/events/${evA}/guest-imports`,
          { csvContent: "name\nBlocked Guest" },
          { "idempotency-key": randomUUID() },
        )
      ).status,
      409,
    );
    assert.equal(
      (await api(tok.ownerA, "GET", `/events/${evA}/guest-imports/${job1.id}`)).status,
      200,
    );

    console.log(
      "PASS WG-S4-04 CSV preview, row validation, partial/atomic policies, file adapter and safe retries",
    );
  } finally {
    await Promise.all(spawned.map(stopProcess));
    if (fileServer) {
      await new Promise((resolveClose) => fileServer.close(() => resolveClose()));
    }
    await userPrisma.eventAssignment.deleteMany({ where: { userId: { in: syntheticUserIds } } });
    await userPrisma.platformRole.deleteMany({ where: { userId: { in: syntheticUserIds } } });
    await userPrisma.user.deleteMany({ where: { id: { in: syntheticUserIds } } });
    await userPrisma.role.deleteMany({ where: { id: ids.creatorRoleId } });
    await authPrisma.credential.deleteMany({ where: { userId: { in: syntheticUserIds } } });
    await authPrisma.$disconnect();
    await userPrisma.$disconnect();
    await guestPrisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
