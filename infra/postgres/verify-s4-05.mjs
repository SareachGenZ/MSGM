import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { resolve } from "node:path";

function requireRuntimeUrl(service) {
  const envName = `WGMS_TEST_${service.toUpperCase()}_URL`;
  const raw = process.env[envName];
  assert.ok(raw, `${envName} is required for WG-S4-05 verification`);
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

function parseCsvRows(rawCsv) {
  const text = rawCsv.startsWith("\uFEFF") ? rawCsv.slice(1) : rawCsv;
  const rows = [];
  let row = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && text[i + 1] === "\n") i += 1;
      row.push(cell);
      if (row.some((v) => v.length > 0)) rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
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
  const password = "VerifyS405#StrongPassword!";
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
    viewer: randomUUID(),
    exportOnlyUser: randomUUID(),
    platformAdminOnly: randomUUID(),
    creatorRoleId: randomUUID(),
    exportOnlyRoleId: randomUUID(),
  };
  const syntheticUserIds = [
    ids.ownerA,
    ids.ownerB,
    ids.collector,
    ids.viewer,
    ids.exportOnlyUser,
    ids.platformAdminOnly,
  ];
  const spawned = [];

  try {
    const eventsCreatePerm = await userPrisma.permission.findUniqueOrThrow({
      where: { code: "events.create" },
    });
    const reportsExportPerm = await userPrisma.permission.findUniqueOrThrow({
      where: { code: "reports.export" },
    });
    const platformAdminRole = await userPrisma.role.findFirstOrThrow({
      where: { scope: "PLATFORM", name: "PLATFORM_ADMIN" },
    });
    const collectorRole = await userPrisma.role.findFirstOrThrow({
      where: { scope: "EVENT", name: "COLLECTOR" },
    });
    const viewerRole = await userPrisma.role.findFirstOrThrow({
      where: { scope: "EVENT", name: "VIEWER" },
    });

    const creatorRole = await userPrisma.role.create({
      data: {
        id: ids.creatorRoleId,
        scope: "PLATFORM",
        name: `S405_CREATOR_${ids.creatorRoleId.slice(0, 8)}`,
        description: "Synthetic WG-S4-05 event creator",
      },
    });
    await userPrisma.rolePermission.create({
      data: { roleId: creatorRole.id, permissionId: eventsCreatePerm.id },
    });

    // BR-12 check: custom event role holding reports.export without guests.read
    const exportOnlyRole = await userPrisma.role.create({
      data: {
        id: ids.exportOnlyRoleId,
        scope: "EVENT",
        name: `S405_EXPORT_ONLY_${ids.exportOnlyRoleId.slice(0, 8)}`,
        description: "Synthetic WG-S4-05 reports.export without guests.read",
      },
    });
    await userPrisma.rolePermission.create({
      data: { roleId: exportOnlyRole.id, permissionId: reportsExportPerm.id },
    });

    const usersList = [
      { id: ids.ownerA, name: "S405 Owner A" },
      { id: ids.ownerB, name: "S405 Owner B" },
      { id: ids.collector, name: "S405 Collector" },
      { id: ids.viewer, name: "S405 Viewer" },
      { id: ids.exportOnlyUser, name: "S405 Export Only" },
      { id: ids.platformAdminOnly, name: "S405 Platform Admin" },
    ];
    const emails = Object.fromEntries(
      usersList.map((u) => [u.id, `s405-${u.id.slice(0, 8)}@example.test`]),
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
      const rawBuffer = Buffer.from(await response.arrayBuffer());
      const text = rawBuffer.toString("utf8");
      const contentType = response.headers.get("content-type") ?? "";
      return {
        status: response.status,
        headers: response.headers,
        text,
        json: text && contentType.includes("application/json") ? JSON.parse(text) : undefined,
      };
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
      viewer: await login(ids.viewer),
      exportOnlyUser: await login(ids.exportOnlyUser),
      platformAdminOnly: await login(ids.platformAdminOnly),
    };
    const tok = new Proxy(sessions, { get: (t, p) => t[p]?.accessToken });

    const draft = (title) => ({
      title,
      coupleNames: ["A", "B"],
      startsAt: "2031-12-01T09:00:00+07:00",
      timezone: "Asia/Phnom_Penh",
    });

    const evA = (
      await api(tok.ownerA, "POST", "/events", draft("Export Alpha"), {
        "idempotency-key": randomUUID(),
      })
    ).json.data.eventId;
    await refresh(sessions.ownerA);

    const evB = (
      await api(tok.ownerB, "POST", "/events", draft("Export Beta"), {
        "idempotency-key": randomUUID(),
      })
    ).json.data.eventId;
    await refresh(sessions.ownerB);

    for (const [userId, roleId, sessionKey] of [
      [ids.collector, collectorRole.id, "collector"],
      [ids.viewer, viewerRole.id, "viewer"],
      [ids.exportOnlyUser, exportOnlyRole.id, "exportOnlyUser"],
    ]) {
      const assign = await api(tok.ownerA, "POST", `/events/${evA}/assignments`, {
        userId,
        roleId,
      });
      assert.equal(assign.status, 201);
      await refresh(sessions[sessionKey]);
    }

    // Seed Event A taxonomy and guests containing spreadsheet formula payloads + Event B isolated guest
    const catFormula = (
      await api(tok.ownerA, "POST", `/events/${evA}/guest-categories`, { name: "=CatFormula" })
    ).json.data;
    const catBeta = (
      await api(tok.ownerB, "POST", `/events/${evB}/guest-categories`, { name: "BetaCat" })
    ).json.data;
    const grpVip = (await api(tok.ownerA, "POST", `/events/${evA}/guest-groups`, { name: "-VIP" }))
      .json.data;

    const gFormula = (
      await api(tok.ownerA, "POST", `/events/${evA}/guests`, {
        name: '=HYPERLINK("https://evil.test","Click")',
        phone: "+855 12 111 222",
        email: "formula@example.test",
        address: "@SUM(1,1)",
        relationship: "-Colleague",
        categoryId: catFormula.id,
        expectedAttendanceStatus: "ACCEPTED",
        actualAttendanceStatus: "ATTENDED",
        notes: "=cmd|'/C calc'!A0",
      })
    ).json.data;

    const gNormal = (
      await api(tok.ownerA, "POST", `/events/${evA}/guests`, {
        name: "សុខា ចាន់ធូ",
        phone: "012999888",
        expectedAttendanceStatus: "MAYBE",
        notes: "Normal Khmer guest",
      })
    ).json.data;

    const gArchived = (
      await api(tok.ownerA, "POST", `/events/${evA}/guests`, {
        name: "Archived Guest",
        notes: "\t=2+2",
      })
    ).json.data;
    assert.equal(
      (
        await api(tok.ownerA, "POST", `/events/${evA}/guests/${gArchived.id}/archive`, {
          expectedVersion: 1,
        })
      ).status,
      200,
    );

    assert.equal(
      (
        await api(
          tok.ownerA,
          "PUT",
          `/events/${evA}/guest-groups/${grpVip.id}/members/${gFormula.id}`,
        )
      ).status,
      200,
    );

    await api(tok.ownerB, "POST", `/events/${evB}/guests`, {
      name: "Event B Confidential Guest",
      categoryId: catBeta.id,
      email: "secret-b@example.test",
    });

    // 1. Permission boundary & BR-12 check
    for (const deniedToken of [
      tok.ownerB,
      tok.collector,
      tok.viewer,
      tok.exportOnlyUser,
      tok.platformAdminOnly,
    ]) {
      assert.equal((await api(deniedToken, "GET", `/events/${evA}/guests/export`)).status, 403);
    }

    // 2. Reject invalid export format or unknown query fields
    assert.equal(
      (await api(tok.ownerA, "GET", `/events/${evA}/guests/export?format=xlsx`)).status,
      422,
    );
    assert.equal(
      (await api(tok.ownerA, "GET", `/events/${evA}/guests/export?limit=10`)).status,
      422,
    );

    // 3. Full active export verifies headers, UTF-8 BOM, event isolation & formula neutralization
    const fullExport = await api(tok.ownerA, "GET", `/events/${evA}/guests/export?sort=name_asc`);
    assert.equal(fullExport.status, 200);
    assert.ok(fullExport.headers.get("content-type")?.includes("text/csv"));
    assert.equal(
      fullExport.headers.get("content-disposition"),
      `attachment; filename="guests-${evA.slice(0, 8)}.csv"`,
    );
    assert.equal(fullExport.headers.get("x-content-type-options"), "nosniff");
    assert.equal(fullExport.headers.get("cache-control"), "private, no-store");
    assert.equal(fullExport.text.startsWith("\uFEFF"), true);
    assert.equal(fullExport.text.includes("Event B Confidential Guest"), false);

    const parsedFull = parseCsvRows(fullExport.text);
    assert.equal(parsedFull.length, 3); // header + 2 active guests
    const headers = parsedFull[0];
    const formulaRow = parsedFull.find((r) => r[0] === gFormula.id);
    assert.ok(formulaRow);
    const col = (name) => formulaRow[headers.indexOf(name)];
    assert.equal(col("name"), '\'=HYPERLINK("https://evil.test","Click")');
    assert.equal(col("phone"), "'+855 12 111 222");
    assert.equal(col("email"), "formula@example.test");
    assert.equal(col("address"), "'@SUM(1,1)");
    assert.equal(col("relationship"), "'-Colleague");
    assert.equal(col("category"), "'=CatFormula");
    assert.equal(col("groups"), "'-VIP");
    assert.equal(col("notes"), "'=cmd|'/C calc'!A0");

    const khmerRow = parsedFull.find((r) => r[0] === gNormal.id);
    assert.ok(khmerRow);
    assert.equal(khmerRow[headers.indexOf("name")], "សុខា ចាន់ធូ");

    // 4. Filter enforcement & cross-event category filter yields 0 rows
    const groupFiltered = await api(
      tok.ownerA,
      "GET",
      `/events/${evA}/guests/export?groupId=${grpVip.id}&expectedAttendanceStatus=ACCEPTED`,
    );
    assert.equal(groupFiltered.status, 200);
    assert.equal(parseCsvRows(groupFiltered.text).length, 2);

    const includeArchivedExport = await api(
      tok.ownerA,
      "GET",
      `/events/${evA}/guests/export?includeArchived=true&q=Archived`,
    );
    assert.equal(includeArchivedExport.status, 200);
    const archivedRows = parseCsvRows(includeArchivedExport.text);
    assert.equal(archivedRows.length, 2);
    assert.equal(archivedRows[1][headers.indexOf("notes")], "'=2+2");

    const crossEventCatExport = await api(
      tok.ownerA,
      "GET",
      `/events/${evA}/guests/export?categoryId=${catBeta.id}`,
    );
    assert.equal(crossEventCatExport.status, 200);
    assert.equal(parseCsvRows(crossEventCatExport.text).length, 1);

    // 5. Outbox records non-PII export audit metadata
    const exportOutbox = await guestPrisma.outboxEvent.findMany({
      where: { eventIdScope: evA, eventType: "guest.exported" },
    });
    assert.equal(exportOutbox.length, 4);
    for (const row of exportOutbox) {
      const jsonText = JSON.stringify(row.payloadJson);
      assert.equal(jsonText.includes("HYPERLINK"), false);
      assert.equal(jsonText.includes("formula@example.test"), false);
      assert.equal(jsonText.includes("+855"), false);
    }

    // 6. BR-09 cancelled event still allows authorized read export (isWrite: false)
    assert.equal(
      (
        await api(tok.ownerA, "POST", `/events/${evA}/transitions`, {
          expectedVersion: 1,
          toStatus: "CANCELLED",
          reason: "Synthetic read export check",
        })
      ).status,
      200,
    );
    assert.equal((await api(tok.ownerA, "GET", `/events/${evA}/guests/export`)).status, 200);

    console.log(
      "PASS WG-S4-05 authorized guest export, filter scoping, formula neutralization and BR-12 enforcement",
    );
  } finally {
    await Promise.all(spawned.map(stopProcess));
    await userPrisma.eventAssignment.deleteMany({ where: { userId: { in: syntheticUserIds } } });
    await userPrisma.platformRole.deleteMany({ where: { userId: { in: syntheticUserIds } } });
    await userPrisma.user.deleteMany({ where: { id: { in: syntheticUserIds } } });
    await userPrisma.role.deleteMany({
      where: { id: { in: [ids.creatorRoleId, ids.exportOnlyRoleId] } },
    });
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
