import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { resolve } from "node:path";
import { formatCookieJar, signInWeb } from "../smoke/web-login.mjs";

function requireRuntimeUrl(service) {
  const envName = `WGMS_TEST_${service.toUpperCase()}_URL`;
  const raw = process.env[envName];
  assert.ok(raw, `${envName} is required for WG-S4-07 verification`);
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
        if (tail.length > 30) tail.shift();
      }
    }
  };
  child.stdout?.on("data", append);
  child.stderr?.on("data", append);
  return { name, child, tail };
}

async function waitForReady(proc, url) {
  const deadline = Date.now() + 45_000;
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

function extractPartitionFromHtml(html) {
  const unescaped = /"partition":"([^"]+)"/.exec(html);
  if (unescaped?.[1]) return unescaped[1];
  const escaped = /\\"partition\\":\\"([^"\\]+)\\"/.exec(html);
  return escaped?.[1] ?? null;
}

async function main() {
  const authUrl = requireRuntimeUrl("auth");
  const userUrl = requireRuntimeUrl("user");
  const eventUrl = requireRuntimeUrl("event");
  const guestUrl = requireRuntimeUrl("guest");

  const authRequire = createRequire(resolve(process.cwd(), "apps/auth-service/package.json"));
  const userRequire = createRequire(resolve(process.cwd(), "apps/user-service/package.json"));
  const guestRequire = createRequire(resolve(process.cwd(), "apps/guest-service/package.json"));
  const webRequire = createRequire(resolve(process.cwd(), "apps/web/package.json"));

  const { PrismaClient: AuthPrisma } = authRequire("./generated/prisma/index.js");
  const { PrismaClient: UserPrisma } = userRequire("./generated/prisma/index.js");
  const { PrismaClient: GuestPrisma } = guestRequire("./generated/prisma/index.js");
  const argon2 = authRequire("argon2");
  const nextBin = webRequire.resolve("next/dist/bin/next");

  const authPrisma = new AuthPrisma({ datasourceUrl: authUrl });
  const userPrisma = new UserPrisma({ datasourceUrl: userUrl });
  const guestPrisma = new GuestPrisma({ datasourceUrl: guestUrl });

  const internalToken = randomBytes(32).toString("hex");
  const authSecret = randomBytes(32).toString("hex");
  const { privateKey } = generateKeyPairSync("ed25519");
  const signingKeyPem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const password = "VerifyS407#StrongPassword!";
  const passwordHash = await argon2.hash(password, {
    type: argon2.argon2id,
    memoryCost: 65536,
    timeCost: 3,
    parallelism: 1,
  });

  const ids = {
    ownerA: randomUUID(),
    ownerB: randomUUID(),
    reviewer: randomUUID(),
    collector: randomUUID(),
    viewer: randomUUID(),
    platformAdminOnly: randomUUID(),
    creatorRoleId: randomUUID(),
  };
  const syntheticUserIds = [
    ids.ownerA,
    ids.ownerB,
    ids.reviewer,
    ids.collector,
    ids.viewer,
    ids.platformAdminOnly,
  ];
  const spawned = [];
  let files;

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
    const viewerRole = await userPrisma.role.findFirstOrThrow({
      where: { scope: "EVENT", name: "VIEWER" },
    });
    const creatorRole = await userPrisma.role.create({
      data: {
        id: ids.creatorRoleId,
        scope: "PLATFORM",
        name: `S407_CREATOR_${ids.creatorRoleId.slice(0, 8)}`,
        description: "Synthetic WG-S4-07 event creator",
      },
    });
    await userPrisma.rolePermission.create({
      data: { roleId: creatorRole.id, permissionId: eventsCreatePerm.id },
    });

    const usersList = [
      { id: ids.ownerA, name: "S407 Owner A" },
      { id: ids.ownerB, name: "S407 Owner B" },
      { id: ids.reviewer, name: "S706 Reviewer" },
      { id: ids.collector, name: "S407 Collector" },
      { id: ids.viewer, name: "S407 Viewer" },
      { id: ids.platformAdminOnly, name: "S407 Platform Admin" },
    ];
    const emails = Object.fromEntries(
      usersList.map((u) => [u.id, `s407-${u.id.slice(0, 8)}@example.test`]),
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

    const [userPort, authPort, eventPort, guestPort, gatewayPort, webPort] = await Promise.all([
      reservePort(),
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
    const webOrigin = `http://127.0.0.1:${webPort}`;

    spawned.push(
      startProcess(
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
      ),
      startProcess(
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
      ),
      startProcess(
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
      ),
      startProcess(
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
      ),
    );

    await Promise.all([
      waitForReady(spawned[0], `${userOrigin}/health/ready`),
      waitForReady(spawned[1], `${authOrigin}/health/ready`),
      waitForReady(spawned[2], `${eventOrigin}/health/ready`),
      waitForReady(spawned[3], `${guestOrigin}/health/ready`),
    ]);

    const giftEnabled = !!process.env.WGMS_TEST_GIFT_URL;
    let giftOrigin, collectionOrigin, reportingOrigin;
    if (giftEnabled) {
      const collectionPort = await reservePort();
      const giftPort = await reservePort();
      const shared = {
        BROKER_URL: "",
        NODE_ENV: "production",
        HOST: "127.0.0.1",
        INTERNAL_SERVICE_TOKEN: internalToken,
      };
      const names = ["collection", "gift"];
      if (process.env.WGMS_TEST_REPORTING_URL) names.push("reporting");
      for (const name of names) {
        const port =
          name === "collection" ? collectionPort : name === "gift" ? giftPort : await reservePort();
        const cwd = resolve("apps/" + name + "-service");
        const proc = startProcess(name, cwd, [resolve(cwd, "dist/main.js")], {
          ...shared,
          NODE_ENV: name === "reporting" ? "test" : shared.NODE_ENV,
          PORT: String(port),
          [name.toUpperCase() + "_DATABASE_URL"]: requireRuntimeUrl(name),
          USER_SERVICE_ORIGIN: userOrigin,
          EVENT_SERVICE_ORIGIN: eventOrigin,
          GUEST_SERVICE_ORIGIN: guestOrigin,
          COLLECTION_SERVICE_ORIGIN: "http://127.0.0.1:" + collectionPort,
          GIFT_SERVICE_ORIGIN: "http://127.0.0.1:" + giftPort,
        });
        spawned.push(proc);
        const origin = "http://127.0.0.1:" + port;
        await waitForReady(proc, origin + "/health/ready");
        if (name === "gift") giftOrigin = origin;
        if (name === "collection") collectionOrigin = origin;
        if (name === "reporting") reportingOrigin = origin;
      }
    }
    let invitationOrigin, auditOrigin;
    const broker = process.env.WGMS_TEST_BROKER_URL;
    const auditQueue = "wgms.audit.rsvp." + randomUUID();
    if (broker) {
      const url = new URL(broker);
      assert.equal(url.protocol, "amqp:");
      assert.equal(url.hostname, "127.0.0.1");
      assert.equal(url.username, "wgms_local");
    }
    if (broker && process.env.WGMS_TEST_INVITATION_URL) {
      const port = await reservePort();
      const cwd = resolve("apps/audit-service");
      const proc = startProcess("audit", cwd, [resolve(cwd, "dist/main.js")], {
        NODE_ENV: "production",
        HOST: "127.0.0.1",
        PORT: String(port),
        INTERNAL_SERVICE_TOKEN: internalToken,
        USER_SERVICE_ORIGIN: userOrigin,
        BROKER_URL: broker,
        AUDIT_SERVICE_QUEUE: auditQueue,
        AUDIT_DATABASE_URL: requireRuntimeUrl("audit"),
      });
      spawned.push(proc);
      auditOrigin = "http://127.0.0.1:" + port;
      await waitForReady(proc, auditOrigin + "/health/ready");
    }
    if (process.env.WGMS_TEST_INVITATION_URL) {
      const port = await reservePort();
      const cwd = resolve("apps/invitation-service");
      const proc = startProcess("invitation", cwd, [resolve(cwd, "dist/main.js")], {
        NODE_ENV: "production",
        HOST: "127.0.0.1",
        PORT: String(port),
        INTERNAL_SERVICE_TOKEN: internalToken,
        USER_SERVICE_ORIGIN: userOrigin,
        EVENT_SERVICE_ORIGIN: eventOrigin,
        GUEST_SERVICE_ORIGIN: guestOrigin,
        BROKER_URL: broker ?? "",
        AUDIT_SERVICE_QUEUE: auditQueue,
        INVITATION_DATABASE_URL: requireRuntimeUrl("invitation"),
      });
      spawned.push(proc);
      invitationOrigin = "http://127.0.0.1:" + port;
      await waitForReady(proc, invitationOrigin + "/health/ready");
    }
    let notificationOrigin, notificationProcess;
    const webhookSecret = "whsec_" + randomBytes(32).toString("base64");
    if (process.env.WGMS_TEST_NOTIFICATION_URL) {
      const port = await reservePort();
      const cwd = resolve("apps/notification-service");
      const proc = startProcess("notification", cwd, [resolve(cwd, "dist/main.js")], {
        NODE_ENV: "production",
        HOST: "127.0.0.1",
        PORT: String(port),
        INTERNAL_SERVICE_TOKEN: internalToken,
        USER_SERVICE_ORIGIN: userOrigin,
        NOTIFICATION_DATABASE_URL: requireRuntimeUrl("notification"),
        BROKER_URL: broker ?? "",
        NOTIFICATION_EMAIL_ENABLED: "false",
        RESEND_WEBHOOK_SECRET: webhookSecret,
        RESEND_API_KEY: "",
        EMAIL_FROM: "",
        RESEND_VERIFIED_DOMAIN: "",
      });
      spawned.push(proc);
      notificationOrigin = "http://127.0.0.1:" + port;
      notificationProcess = proc;
      await waitForReady(proc, notificationOrigin + "/health/ready");
    }
    if (process.env.WGMS_TEST_FILE_URL) {
      const { startFiles } = await import("./verify-s10-01.mjs");
      files = await startFiles({
        url: requireRuntimeUrl("file"),
        userOrigin,
        eventOrigin,
        guestOrigin,
        internalToken,
      });
    }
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
        GIFT_SERVICE_ORIGIN: giftOrigin,
        FILE_SERVICE_ORIGIN: files?.origin ?? "",
        AUDIT_SERVICE_ORIGIN: auditOrigin,
        NOTIFICATION_SERVICE_ORIGIN: notificationOrigin,
        RESEND_WEBHOOK_ENABLED: notificationOrigin ? "true" : "false",
        INVITATION_SERVICE_ORIGIN: invitationOrigin,
        REPORTING_SERVICE_ORIGIN: reportingOrigin,
        COLLECTION_SERVICE_ORIGIN: collectionOrigin,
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
      [nextBin, "start", "-H", "127.0.0.1", "-p", String(webPort)],
      {
        NODE_ENV: "production",
        AUTH_SECRET: authSecret,
        AUTH_URL: webOrigin,
        API_GATEWAY_URL: gatewayOrigin,
      },
    );
    spawned.push(webProc);
    await waitForReady(webProc, `${webOrigin}/api/health/ready`);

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
      const buf = Buffer.from(await response.arrayBuffer());
      const text = buf.toString("utf8");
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
      platformAdminOnly: await login(ids.platformAdminOnly),
    };
    const tok = new Proxy(sessions, { get: (t, p) => t[p]?.accessToken });

    const draft = (title) => ({
      title,
      coupleNames: ["A", "B"],
      startsAt: "2032-01-15T09:00:00+07:00",
      timezone: "Asia/Phnom_Penh",
    });

    const evA = (
      await api(tok.ownerA, "POST", "/events", draft("Guest Module Alpha"), {
        "idempotency-key": randomUUID(),
      })
    ).json.data.eventId;
    await refresh(sessions.ownerA);

    const evB = (
      await api(tok.ownerB, "POST", "/events", draft("Guest Module Beta"), {
        "idempotency-key": randomUUID(),
      })
    ).json.data.eventId;
    await refresh(sessions.ownerB);

    for (const [userId, roleId, key] of [
      [ids.collector, collectorRole.id, "collector"],
      [ids.viewer, viewerRole.id, "viewer"],
    ]) {
      assert.equal(
        (await api(tok.ownerA, "POST", `/events/${evA}/assignments`, { userId, roleId })).status,
        201,
      );
      await refresh(sessions[key]);
    }

    if (notificationOrigin) {
      const { verifyInbox } = await import("./verify-s9-04.mjs");
      await verifyInbox({
        api,
        ids,
        tok,
        evA,
        evB,
        origin: notificationOrigin,
        url: requireRuntimeUrl("notification"),
        userPrisma,
      });
      const { verifyMail } = await import("./verify-s9-05.mjs");
      await verifyMail({
        webhookSecret,
        gatewayOrigin,
        userOrigin,
        internalToken,
        evA,
        evB,
        ids,
        url: requireRuntimeUrl("notification"),
      });
      if (broker) {
        const { verifyNotifications } = await import("./verify-s9-06.mjs");
        await verifyNotifications({
          broker,
          userOrigin,
          internalToken,
          ids,
          evA,
          evB,
          url: requireRuntimeUrl("notification"),
        });
      }
    }
    // 1. Seed Event A taxonomy + guests + formula payload and isolated Event B guest
    const catFamA = (
      await api(tok.ownerA, "POST", `/events/${evA}/guest-categories`, { name: "Family" })
    ).json.data;
    const catBeta = (
      await api(tok.ownerB, "POST", `/events/${evB}/guest-categories`, { name: "BetaOnly" })
    ).json.data;
    const grpVipA = (await api(tok.ownerA, "POST", `/events/${evA}/guest-groups`, { name: "-VIP" }))
      .json.data;

    const g1 = (
      await api(tok.ownerA, "POST", `/events/${evA}/guests`, {
        name: "Sokha Chanthou",
        phone: "+855 12 111 222",
        categoryId: catFamA.id,
        expectedAttendanceStatus: "ACCEPTED",
      })
    ).json.data;
    assert.equal(
      (await api(tok.ownerA, "PUT", `/events/${evA}/guest-groups/${grpVipA.id}/members/${g1.id}`))
        .status,
      200,
    );

    if (files)
      await files.verify({ api, tok, ids, evA, evB, guestId: g1.id, gatewayOrigin, userPrisma });

    const importCsv =
      "\uFEFFname,phone,email,category,companionCount,expectedAttendance,notes\r\n" +
      "Sokha Chanthou,+855 12 111 222,sokha.dup@example.test,Family,1,ACCEPTED,=CMD|calc\r\n" +
      ",099111222,bad-email,UnknownCat,-1,WRONG,Invalid row\r\n";

    const importRes = await api(
      tok.ownerA,
      "POST",
      `/events/${evA}/guest-imports`,
      { csvContent: importCsv, originalFileName: "s407.csv" },
      { "idempotency-key": randomUUID() },
    );
    assert.equal(importRes.status, 201);
    assert.equal(importRes.json.data.status, "PARTIAL_SUCCESS");

    const betaGuest = await api(tok.ownerB, "POST", `/events/${evB}/guests`, {
      name: "Confidential Beta Guest",
      categoryId: catBeta.id,
      email: "beta@example.test",
    });

    if (invitationOrigin) {
      const { verifyInvitations } = await import("./verify-s9-01.mjs");
      await verifyInvitations({
        api,
        tok,
        eventId: evA,
        other: evB,
        guestId: g1.id,
        foreign: betaGuest.json.data.id,
        actorId: ids.ownerA,
        origin: invitationOrigin,
        url: requireRuntimeUrl("invitation"),
      });
    }
    // 2. Unauthenticated web SSR routes redirect to /login and BFF rejects with 401
    for (const protectedPath of [
      `/events/${evA}/guests`,
      `/events/${evA}/guests/${g1.id}`,
      `/events/${evA}/groups`,
    ]) {
      const anonRes = await fetch(`${webOrigin}${protectedPath}`, { redirect: "manual" });
      assert.equal(anonRes.status, 307);
      assert.ok(anonRes.headers.get("location")?.includes("/login"));
    }
    const anonBff = await fetch(`${webOrigin}/api/bff/guests/${evA}/list`);
    assert.equal(anonBff.status, 401);

    // 3. Authenticated Next.js SSR + BFF verification across Owner A, Owner B, Collector, Viewer, Platform Admin
    const webAuth = async (email) => {
      const jar = await signInWeb(webOrigin, email, password);
      const cookie = formatCookieJar(jar);
      const eventsHtml = await (
        await fetch(`${webOrigin}/events/${evA}/guests`, { headers: { cookie } })
      ).text();
      const partition = extractPartitionFromHtml(eventsHtml);
      assert.ok(partition, "Expected SSR cachePartition in protected layout");
      return { cookie, partition };
    };

    const webOwnerA = await webAuth(emails[ids.ownerA]);
    const webOwnerB = await webAuth(emails[ids.ownerB]);
    const webCollector = await webAuth(emails[ids.collector]);
    const webViewer = await webAuth(emails[ids.viewer]);
    const webAdmin = await webAuth(emails[ids.platformAdminOnly]);
    if (invitationOrigin && notificationOrigin) {
      const { verifyCommunicationWeb } = await import("./verify-s9-07.mjs");
      await verifyCommunicationWeb({
        webOrigin,
        webOwnerA,
        webOwnerB,
        webCollector,
        evA,
        guestId: g1.id,
        actorId: ids.ownerA,
        url: requireRuntimeUrl("invitation"),
      });
    }

    async function bff(user, path, overridePartition) {
      const response = await fetch(`${webOrigin}/api/bff/guests/${path}`, {
        headers: {
          cookie: user.cookie,
          "x-wgms-partition": overridePartition ?? user.partition,
        },
        redirect: "manual",
      });
      const text = Buffer.from(await response.arrayBuffer()).toString("utf8");
      const contentType = response.headers.get("content-type") ?? "";
      return {
        status: response.status,
        headers: response.headers,
        text,
        json: text && contentType.includes("application/json") ? JSON.parse(text) : undefined,
      };
    }

    // Partition mismatch blocked cleanly with 409
    assert.equal((await bff(webOwnerA, `${evA}/list`, "stale-partition")).status, 409);

    // Permissions reflected cleanly through BFF
    const ownerAPerms = await bff(webOwnerA, `${evA}/permissions`);
    assert.equal(ownerAPerms.status, 200);
    assert.deepEqual(ownerAPerms.json.data.permissions, {
      canRead: true,
      canWrite: true,
      canArchive: true,
      canImport: true,
      canManageGroups: true,
      canExport: true,
    });

    const collectorPerms = await bff(webCollector, `${evA}/permissions`);
    assert.equal(collectorPerms.status, 200);
    assert.deepEqual(collectorPerms.json.data.permissions, {
      canRead: true,
      canWrite: true,
      canArchive: false,
      canImport: false,
      canManageGroups: false,
      canExport: false,
    });

    // AC-M06 & AC-M07 through BFF: Owner A reads both same-name guests, duplicate hints, import errors & neutralized CSV export
    const bffListA = await bff(webOwnerA, `${evA}/list?q=Sokha&groupId=${grpVipA.id}`);
    assert.equal(bffListA.status, 200);
    assert.equal(bffListA.json.data.length, 1);

    const bffAllA = await bff(webOwnerA, `${evA}/list?sort=name_asc`);
    assert.equal(bffAllA.status, 200);
    assert.equal(bffAllA.json.data.length, 2); // Both legitimate same-name Sokha guests present

    const bffErrorsA = await bff(webOwnerA, `${evA}/import-errors?jobId=${importRes.json.data.id}`);
    assert.equal(bffErrorsA.status, 200);
    assert.equal(bffErrorsA.json.data.length, 1);
    assert.equal(bffErrorsA.json.data[0].errorCode, "MISSING_REQUIRED_NAME");

    // AT-10 exported CSV through BFF preserves UTF-8 BOM, attachment headers, and neutralizes formulas
    const bffExportA = await bff(webOwnerA, `${evA}/export?sort=name_asc&format=csv`);
    assert.equal(bffExportA.status, 200);
    assert.ok(bffExportA.headers.get("content-type")?.includes("text/csv"));
    assert.equal(bffExportA.headers.get("x-content-type-options"), "nosniff");
    assert.equal(bffExportA.text.startsWith("\uFEFF"), true);
    assert.equal(bffExportA.text.includes("'+855 12 111 222"), true);
    assert.equal(bffExportA.text.includes("'=CMD|calc"), true);
    assert.equal(bffExportA.text.includes("'-VIP"), true);
    assert.equal(bffExportA.text.includes("Confidential Beta Guest"), false);

    // Cross-event isolation & BR-12 export denials via BFF
    for (const denied of [webOwnerB, webAdmin]) {
      assert.equal((await bff(denied, `${evA}/permissions`)).status, 403);
      assert.equal((await bff(denied, `${evA}/list`)).status, 403);
      assert.equal((await bff(denied, `${evA}/export`)).status, 403);
    }
    for (const limited of [webCollector, webViewer]) {
      assert.equal((await bff(limited, `${evA}/list`)).status, 200);
      assert.equal((await bff(limited, `${evA}/export`)).status, 403);
      assert.equal((await bff(limited, `${evA}/categories?includeArchived=false`)).status, 403);
      assert.equal((await bff(limited, `${evA}/imports`)).status, 403);
    }

    if (giftEnabled) {
      const { verifyGiftWeb } = await import("./verify-s5-06.mjs");
      await verifyGiftWeb({
        webOrigin,
        webCollector,
        webViewer,
        evA,
        evB,
        ids,
        g1,
        api,
        tok,
        collectionUrl: requireRuntimeUrl("collection"),
      });
      const { verifyCollectionWeb } = await import("./verify-s6-05.mjs");
      await verifyCollectionWeb({
        webOrigin,
        webOwnerA,
        webOwnerB,
        webViewer,
        webCollector,
        evA,
        ids,
        g1,
      });
      const { verifyVerificationWeb } = await import("./verify-s6-06.mjs");
      const reviewerRole = await userPrisma.role.findFirstOrThrow({
        where: { scope: "EVENT", name: "EVENT_ADMIN" },
      });
      assert.equal(
        (
          await api(tok.ownerA, "POST", `/events/${evA}/assignments`, {
            userId: ids.reviewer,
            roleId: reviewerRole.id,
          })
        ).status,
        201,
      );
      await verifyVerificationWeb({
        webReviewer: await webAuth(emails[ids.reviewer]),
        webOrigin,
        webOwnerA,
        webOwnerB,
        webViewer,
        webCollector,
        evA,
      });
    }
    if (reportingOrigin) {
      const { verifyReportWeb } = await import("./verify-s8-04.mjs");
      await verifyReportWeb({ webOrigin, evA, guestId: g1.id, webOwnerA, webCollector, webViewer });
      if (broker && notificationProcess) {
        const { verifyGiftOutage } = await import("./verify-s9-08.mjs");
        // Leave the durable queue in place and resume with a manually driven worker.
        await stopProcess(notificationProcess);
        await verifyGiftOutage({
          broker,
          userOrigin,
          internalToken,
          webOrigin,
          webOwnerA,
          webCollector,
          eventId: evA,
          guestId: g1.id,
          collectorId: ids.collector,
          giftUrl: requireRuntimeUrl("gift"),
          reportingUrl: requireRuntimeUrl("reporting"),
          notificationUrl: requireRuntimeUrl("notification"),
        });
      }
    }
    // 4. Audit outbox PII safety across guest workflows
    const outboxRows = await guestPrisma.outboxEvent.findMany({ where: { eventIdScope: evA } });
    assert.ok(outboxRows.length >= 4);
    for (const row of outboxRows) {
      const jsonText = JSON.stringify(row.payloadJson);
      assert.equal(jsonText.includes("Sokha"), false);
      assert.equal(jsonText.includes("sokha.dup@example.test"), false);
      assert.equal(jsonText.includes("+855"), false);
    }

    console.log(
      "PASS WG-S4-07 end-to-end guest module, BFF permissions, AC-M06, AC-M07, AT-10 and isolation verification",
    );
  } finally {
    await Promise.all(spawned.map(stopProcess));
    await files?.close();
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
