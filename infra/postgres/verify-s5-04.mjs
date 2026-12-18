import assert from "node:assert/strict";
import { randomUUID as uuid } from "node:crypto";
import { createRequire } from "node:module";
import { transitionEvent } from "../../apps/event-service/dist/lifecycle.js";
import { GiftSubmission } from "../../apps/gift-service/dist/submission.js";
import { verifyGiftApi } from "./verify-s5-05.mjs";
import { verifyClosure } from "./verify-s6-07.mjs";

const token = uuid();
const apps = {},
  db = {};
Object.assign(process.env, { NODE_ENV: "test", INTERNAL_SERVICE_TOKEN: token, BROKER_URL: "" });
async function start(name) {
  const prefix = name.toUpperCase();
  const url = new URL(process.env["WGMS_TEST_" + prefix + "_URL"]);
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.username, name + "_app");
  assert.equal(url.pathname, "/wgms_" + name + "_db");
  assert.ok(!url.search || url.search === "?connection_limit=5");
  url.searchParams.set("connection_limit", "5");
  process.env.DATABASE_URL = url.href;
  const base = "../../apps/" + name + "-service/";
  const require = createRequire(new URL(base + "package.json", import.meta.url));
  const { NestFactory } = require("@nestjs/core");
  const { PrismaClient } = require("./generated/prisma/index.js");
  db[name] = new PrismaClient({ datasourceUrl: url.href });
  const { AppModule } = await import(base + "dist/app.module.js");
  const app = await NestFactory.create(AppModule, { logger: false, abortOnError: false });
  apps[name] = app;
  await app.listen(0, "127.0.0.1");
  process.env[prefix + "_SERVICE_ORIGIN"] = await app.getUrl();
}

try {
  for (const name of ["user", "event", "guest", "collection", "audit", "gift"]) await start(name);
  if (process.env.WGMS_TEST_REPORTING_URL) await start("reporting");
  // Ephemeral Gift port becomes available only after Collection starts.
  const { SERVICE_ENV_TOKEN } = await import("../../apps/collection-service/dist/config/env.js");
  apps.collection.get(SERVICE_ENV_TOKEN).GIFT_SERVICE_ORIGIN = await apps.gift.getUrl();
  const actorId = uuid(),
    eventId = uuid(),
    ownerId = uuid();
  const role = await db.user.role.findFirstOrThrow({
    where: { scope: "EVENT", name: "COLLECTOR" },
  });
  await db.user.user.create({
    data: { id: actorId, emailNormalized: actorId + "@example.test", displayName: "Synthetic" },
  });
  const staff = await db.user.eventAssignment.create({
    data: { eventId, userId: actorId, roleId: role.id },
  });
  await db.event.weddingEvent.create({
    data: { id: eventId, ownerId, title: "Test", coupleNames: ["A", "B"], startsAt: new Date() },
  });
  const change = (expectedVersion, toStatus) =>
    transitionEvent(
      db.event,
      {
        currentAccess: async () => ({
          eventId,
          actorId: ownerId,
          active: true,
          permissions: ["events.transition"],
          role: "OWNER",
        }),
        archiveReady: async () => false,
        correlationId: uuid(),
      },
      { eventId, expectedVersion, toStatus },
    );
  const guest = await db.guest.guest.create({
    data: { eventId, name: "Synthetic", normalizedName: "synthetic" },
  });
  const session = await db.collection.collectionSession.create({
    data: { eventId, name: "Front desk" },
  });
  const sessionId = session.id;
  const grant = { eventId, sessionId, userId: actorId, status: "ACTIVE" };
  await assert.rejects(
    db.collection.collectorAssignment.create({ data: { ...grant, eventId: uuid() } }),
    { code: "P2003" },
  );
  const assignment = await db.collection.collectorAssignment.create({ data: grant });
  const context = { actorId, eventId, correlationId: uuid(), idempotencyKey: uuid() };
  const draft = {
    guestId: guest.id,
    sessionId,
    collectedAt: new Date().toISOString(),
    type: "CASH",
    amount: "5",
    currency: "USD",
  };
  const service = apps.gift.get(GiftSubmission);
  const submit = (input = draft, ctx = context) => service.submit(ctx, input);
  const denied = async () => {
    for (const ctx of [context, { ...context, idempotencyKey: uuid() }])
      await assert.rejects(submit(draft, ctx), (e) => e.getStatus?.() === 403);
  };
  const path = "/internal/events/" + eventId + "/sessions/" + sessionId + "/collectors/" + actorId;
  const origin = await apps.collection.getUrl();
  const get = (path) => fetch(origin + path, { headers: { authorization: "Bearer " + token } });
  assert.equal((await fetch(origin + path)).status, 404);
  await change(1, "UPCOMING");
  await change(2, "ACTIVE");
  await denied();
  await db.collection.collectionSession.update({
    where: { id: sessionId },
    data: { status: "OPEN", openedAt: new Date() },
  });
  assert.equal((await get(path.replace(eventId, uuid()))).status, 404);
  assert.equal((await get(path.replace(actorId, uuid()))).status, 404);
  assert.equal((await get(path)).headers.get("cache-control"), "no-store");
  await assert.rejects(submit({ ...draft, guestId: uuid() }), (e) => e.getStatus?.() === 403);
  const result = await submit();
  assert.deepEqual(await submit(), result);
  await verifyGiftApi({ db, context, draft, token });
  const setGrant = (status) =>
    db.collection.collectorAssignment.update({ where: { id: assignment.id }, data: { status } });
  await setGrant("REVOKED");
  await denied();
  await setGrant("ACTIVE");
  const archive = (archivedAt) =>
    db.guest.guest.update({ where: { id: guest.id }, data: { archivedAt } });
  await archive(new Date());
  await denied();
  await archive(null);
  const viewer = await db.user.role.findFirstOrThrow({ where: { scope: "EVENT", name: "VIEWER" } });
  const setRole = (roleId) =>
    db.user.eventAssignment.update({ where: { id: staff.id }, data: { roleId } });
  await setRole(viewer.id);
  await denied();
  await setRole(role.id);
  assert.deepEqual(await submit(), result);
  const second = await db.collection.collectionSession.create({
    data: { eventId, name: "Second desk", status: "OPEN", openedAt: new Date() },
  });
  await db.collection.collectorAssignment.create({ data: { ...grant, sessionId: second.id } });
  const secondPath = path.replace(sessionId, second.id);
  await db.collection.collectionSession.update({
    where: { id: sessionId },
    data: { status: "CLOSED", closedAt: new Date() },
  });
  assert.equal((await get(path)).status, 404);
  await denied();
  assert.equal((await get(secondPath)).status, 200);
  await change(3, "COMPLETED");
  await assert.rejects(
    submit({ ...draft, sessionId: second.id }, { ...context, idempotencyKey: uuid() }),
    (e) => e.getStatus?.() === 403,
  );
  await verifyClosure({ db, app: apps.gift, actorId, roleId: role.id, draft });
  await apps.collection.close();
  delete apps.collection;
  await assert.rejects(submit(), (e) => e.getStatus?.() === 503);
  // Four submissions, four initial decisions, two resubmissions, two proposals and two decisions.
  assert.equal(await db.gift.gift.count({ where: { eventId } }), 4);
  assert.equal(
    await db.gift.idempotencyRecord.count({ where: { eventId, operation: "gift.submit" } }),
    4,
  );
  assert.equal(await db.gift.idempotencyRecord.count({ where: { eventId } }), 14);
  assert.equal(
    await db.gift.outboxEvent.count({
      where: { eventIdScope: eventId, eventType: "gift.submitted" },
    }),
    4,
  );
  assert.equal(await db.gift.outboxEvent.count({ where: { eventIdScope: eventId } }), 14);
  console.log("PASS WG-S5-04 five-service admission, isolation, revocation, closure and outage");
} finally {
  await Promise.all(Object.values(apps).map((app) => app.close()));
  await Promise.all(Object.values(db).map((client) => client.$disconnect()));
}
