import assert from "node:assert/strict";
import { randomUUID as uuid } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { PrismaClient } from "../../apps/reporting-service/generated/prisma/index.js";
import { applyProjection } from "../../apps/reporting-service/dist/projections.js";
import { ProjectionConsumer } from "../../apps/reporting-service/dist/projection-consumer.js";
import { RabbitMqDomainPublisher } from "../../packages/observability/dist/index.js";

const url = new URL(process.env.WGMS_TEST_REPORTING_URL);
assert.equal(url.protocol, "postgresql:");
assert.equal(url.hostname, "127.0.0.1");
assert.equal(url.username, "reporting_app");
assert.equal(url.pathname, "/wgms_reporting_db");
assert.ok(!url.search || url.search === "?connection_limit=5");
const broker = new URL(process.env.WGMS_TEST_BROKER_URL);
assert.equal(broker.protocol, "amqp:");
assert.equal(broker.hostname, "127.0.0.1");
assert.equal(broker.username, "wgms_local");
const db = new PrismaClient({ datasourceUrl: url.href });
const consumer = new ProjectionConsumer(
  { DATABASE_URL: url.href, BROKER_URL: broker.href },
  { get: () => db },
);
const publisher = new RabbitMqDomainPublisher(broker.href);
const eventIdScope = uuid(),
  giftId = uuid(),
  guestId = uuid(),
  collectorId = uuid();
const collectedAt = new Date().toISOString();
function snapshot(version, amount = "8.10") {
  return {
    eventId: uuid(),
    eventIdScope,
    aggregateId: giftId,
    aggregateVersion: version,
    eventType: "gift.correction_approved",
    schemaVersion: 1,
    occurredAt: collectedAt,
    correlationId: uuid(),
    payload: {
      giftId,
      eventIdScope,
      version,
      status: "VERIFIED",
      type: "CASH",
      currency: "USD",
      effectiveAmount: amount,
      estimateAmount: null,
      estimateCurrency: null,
      categoryId: null,
      categoryNameSnapshot: null,
      guestId,
      collectorId,
      collectedAt,
    },
  };
}
const read = () => db.giftProjection.findUniqueOrThrow({ where: { giftId } });
try {
  assert.equal(await db.inboxEvent.count(), 0, "Use a fresh disposable Reporting database");
  const latest = snapshot(4);
  assert.deepEqual(
    (await Promise.all([applyProjection(db, latest), applyProjection(db, latest)])).sort(),
    ["applied", "duplicate"],
  );
  assert.equal(await applyProjection(db, snapshot(2, "7.25")), "stale");
  assert.equal(await applyProjection(db, snapshot(4)), "stale");
  const before = await read();
  assert.equal(before.effectiveAmount.toFixed(2), "8.10");
  const foreign = snapshot(5);
  foreign.payload.eventIdScope = foreign.eventIdScope = uuid();
  await assert.rejects(applyProjection(db, foreign), /another wedding/);
  await assert.rejects(applyProjection(db, snapshot(5, "8.101")));
  const next = snapshot(5, "9.40");
  const broken = db.$extends({
    query: {
      giftProjection: {
        upsert() {
          throw new Error("forced rollback");
        },
      },
    },
  });
  await assert.rejects(applyProjection(broken, next), /forced rollback/);
  assert.equal(await db.inboxEvent.count(), 3);
  assert.deepEqual(await read(), before);
  assert.equal((await db.projectionCheckpoint.findFirstOrThrow()).position, 4);
  assert.equal(await applyProjection(db, next), "applied");
  const guest = {
    ...latest,
    eventId: uuid(),
    aggregateId: guestId,
    eventType: "guest.archived",
    payload: { eventIdScope, guestId },
  };
  await applyProjection(db, guest);
  await applyProjection(db, {
    ...guest,
    eventId: uuid(),
    eventType: "guest.created",
    aggregateVersion: 1,
  });
  assert.equal((await db.guestProjection.findUniqueOrThrow({ where: { guestId } })).archived, true);

  await consumer.onModuleInit();
  const rows = [snapshot(7, "9.20"), snapshot(6, "9.10")];
  for (const { payload, ...event } of [rows[0], rows[0], rows[1]]) {
    await publisher.publish({
      ...event,
      occurredAt: new Date(event.occurredAt),
      payloadJson: payload,
    });
  }
  const where = { eventId: { in: rows.map((row) => row.eventId) } };
  for (let i = 0; i < 100 && (await db.inboxEvent.count({ where })) < 2; i++) await delay(50);
  assert.equal(await db.inboxEvent.count({ where }), 2);
  const final = await read();
  assert.equal(final.aggregateVersion, 7);
  assert.equal(final.effectiveAmount.toFixed(2), "9.20");
  assert.equal(await db.giftProjection.count({ where: { eventId: eventIdScope } }), 1);
  console.log(
    "PASS WG-S8-01 concurrent duplicates, version ordering, isolation, rollback and broker replay",
  );
} finally {
  await publisher.close();
  await consumer.onModuleDestroy();
  await db.$disconnect();
}
