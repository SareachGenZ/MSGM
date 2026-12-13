import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "../../apps/event-service/generated/prisma/index.js";
import { transitionEvent } from "../../apps/event-service/dist/lifecycle.js";

// Supply a disposable database explicitly. Never load a developer's runtime file.
const url = new URL(process.env.WGMS_TEST_EVENT_URL);
assert.equal(url.hostname, "127.0.0.1");
assert.equal(url.username, "event_app");
assert.equal(url.pathname, "/wgms_event_db");
const db = new PrismaClient({ datasourceUrl: url.href });
const actorId = randomUUID();
const create = () =>
  db.weddingEvent.create({
    data: {
      ownerId: actorId,
      title: "Synthetic wedding",
      coupleNames: ["A", "B"],
      startsAt: new Date(),
    },
  });
const context = {
  correlationId: randomUUID(),
  currentAccess: async (eventId) => ({
    actorId,
    eventId,
    active: true,
    permissions: ["events.transition"],
    role: "OWNER",
  }),
  archiveReady: async () => true,
};
try {
  const event = await create();
  const eventId = event.id;
  assert.equal(event.timezone, "Asia/Phnom_Penh");
  const change = (expectedVersion, toStatus, reason, ctx = context) =>
    transitionEvent(db, ctx, { eventId, expectedVersion, toStatus, reason });
  await assert.rejects(
    change(1, "UPCOMING", undefined, {
      ...context,
      currentAccess: async (id) => ({
        ...(await context.currentAccess(id)),
        actorId: randomUUID(),
      }),
    }),
    /denied/,
  );
  await assert.rejects(change(1, "ACTIVE"), /Invalid event transition/);
  const direct = (data) => db.weddingEvent.update({ where: { id: eventId }, data });
  await assert.rejects(direct({ status: "ACTIVE", version: 2 }), /Invalid event transition/);
  await assert.rejects(direct({ status: "UPCOMING", version: 2 }), /Missing lifecycle audit/);
  assert.equal((await db.weddingEvent.findUniqueOrThrow({ where: { id: eventId } })).version, 1);
  const results = await Promise.allSettled([change(1, "UPCOMING"), change(1, "UPCOMING")]);
  assert.equal(results.filter((x) => x.status === "fulfilled").length, 1);
  assert.match(results.find((x) => x.status === "rejected").reason.message, /Stale event version/);
  await change(2, "ACTIVE");
  await change(3, "COMPLETED");
  await assert.rejects(
    change(4, "ARCHIVED", undefined, { ...context, archiveReady: async () => false }),
    /closure pending/,
  );
  await change(4, "ARCHIVED");
  await assert.rejects(direct({ title: "Forbidden" }), /read-only/);
  await assert.rejects(change(5, "COMPLETED"), /reason/);
  await change(5, "COMPLETED", "  private audit note  ");
  const history = await db.eventStatusHistory.findMany({
    where: { eventId },
    orderBy: { version: "asc" },
  });
  const messages = await db.outboxEvent.findMany({
    where: { aggregateId: eventId },
    orderBy: { aggregateVersion: "asc" },
  });
  assert.equal(history.length, 5);
  assert.equal(messages.length, 5);
  assert.equal(history.at(-1).reason, "private audit note");
  assert.ok(!JSON.stringify(messages).includes("private audit note"));
  for (const [index, entry] of history.entries()) {
    assert.equal(messages[index].payloadJson.historyId, entry.id);
    assert.equal(messages[index].correlationId, context.correlationId);
    assert.equal(messages[index].aggregateVersion, index + 2);
  }
  await assert.rejects(
    db.eventStatusHistory.update({ where: { id: history[0].id }, data: { reason: "overwrite" } }),
    /permission denied/,
  );
  const second = await create();
  await transitionEvent(db, context, {
    eventId: second.id,
    expectedVersion: 1,
    toStatus: "CANCELLED",
    reason: "Schedule changed",
  });
  await assert.rejects(
    db.weddingEvent.update({ where: { id: second.id }, data: { title: "Forbidden" } }),
    /read-only/,
  );
  console.log("PASS WG-S3-01 lifecycle, scope, rollback, concurrency, history and outbox");
} finally {
  await db.$disconnect();
}
