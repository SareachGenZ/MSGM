import assert from "node:assert/strict";
import { randomUUID as uuid } from "node:crypto";
import { PrismaClient } from "../../apps/gift-service/generated/prisma/index.js";

const url = new URL(process.env.WGMS_TEST_GIFT_URL);
assert.equal(url.hostname, "127.0.0.1");
assert.equal(url.username, "gift_app");
assert.equal(url.pathname, "/wgms_gift_db");
assert.ok(!url.search || url.search === "?connection_limit=5");
const db = new PrismaClient({ datasourceUrl: url.href });
const eventId = uuid(),
  actorId = uuid(),
  guestId = uuid(),
  key = uuid();
const base = {
  eventId,
  guestId,
  collectorId: actorId,
  sessionId: uuid(),
  collectedAt: new Date(),
  type: "CASH",
  reference: "G-1",
};
const cash = { amount: "100.01", currency: "USD" };
const request = { eventId, actorId, operation: "submit", key, payloadHash: "synthetic" };

async function write(gift, value, retryKey = uuid()) {
  const id = uuid();
  return db.$transaction(async (tx) => {
    await tx.idempotencyRecord.create({
      data: { ...request, eventId: gift.eventId, key: retryKey, resultRef: id },
    });
    const row = await tx.gift.create({ data: { ...gift, id } });
    const revision = await tx.giftRevision.create({
      data: {
        eventId: gift.eventId,
        giftId: id,
        type: gift.type,
        categoryId: gift.categoryId,
        revisionNo: 1,
        authorId: actorId,
        ...value,
      },
    });
    await tx.outboxEvent.create({
      data: {
        eventId: uuid(),
        eventIdScope: gift.eventId,
        aggregateId: id,
        aggregateVersion: 1,
        eventType: "gift.submitted",
        schemaVersion: 1,
        correlationId: uuid(),
        occurredAt: new Date(),
        payloadJson: { giftId: id },
      },
    });
    return { row, revision };
  });
}

try {
  const category = await db.giftCategory.create({ data: { eventId, type: "CASH", name: "Cash" } });
  const { row, revision } = await write({ ...base, categoryId: category.id }, cash, key);
  assert.equal(row.status, "PENDING");
  assert.equal(row.version, 1);
  assert.equal(row.effectiveRevisionId, null);
  assert.equal(revision.amount.toFixed(2), cash.amount);
  const other = await write({ ...base, eventId: uuid() }, cash, key);
  await assert.rejects(write({ ...base, reference: "G-2" }, cash, key), { code: "P2002" });
  await assert.rejects(write(base, cash), { code: "P2002" });
  await assert.rejects(write({ ...base, eventId: uuid(), categoryId: category.id }, cash), {
    code: "P2003",
  });
  await assert.rejects(
    db.gift.create({ data: { ...base, reference: "missing" } }),
    /original collector revision/,
  );
  for (const value of [
    {},
    { amount: "1" },
    { ...cash, amount: "0" },
    { ...cash, amount: "1.00001" },
    { ...cash, amount: "100000.01" },
    { currency: "KHR", amount: "1.1" },
    { currency: "KHR", amount: "400000001" },
    { ...cash, estimateAmount: "1", estimateCurrency: "USD" },
  ]) {
    await assert.rejects(write({ ...base, reference: "invalid" }, value), /gift_value_shape/);
  }
  const physical = { ...base, type: "PHYSICAL", reference: "G-2" };
  for (const value of [
    { description: "  " },
    { description: "Item", estimateAmount: "1" },
    { description: "Item", ...cash },
  ]) {
    await assert.rejects(write(physical, value), /gift_value_shape/);
  }
  // The deferred constraint fires after the outbox write. All four inserts must roll back.
  await assert.rejects(
    write({ ...base, reference: "wrong-author" }, { ...cash, authorId: uuid() }),
    /original collector revision/,
  );
  assert.equal(await db.giftRevision.count({ where: { eventId } }), 1);
  assert.equal(await db.gift.count({ where: { eventId } }), 1);
  assert.equal(await db.idempotencyRecord.count({ where: { eventId } }), 1);
  assert.equal(await db.outboxEvent.count({ where: { eventIdScope: eventId } }), 1);
  const second = await write(physical, { description: "Item" });
  assert.equal(second.revision.estimateAmount, null);
  await write(
    { ...base, type: "OTHER", reference: "G-3" },
    { description: "Item", estimateAmount: "400000000", estimateCurrency: "KHR" },
  );
  const where = { id: revision.id };
  await assert.rejects(
    db.giftRevision.update({ where, data: { amount: "1" } }),
    /permission denied/,
  );
  await assert.rejects(db.giftRevision.delete({ where }), /permission denied/);
  await assert.rejects(db.giftRevision.create({ data: { ...revision, id: uuid() } }), {
    code: "P2002",
  });
  await assert.rejects(
    db.giftRevision.create({
      data: {
        ...revision,
        id: uuid(),
        categoryId: null,
        eventId: other.row.eventId,
        revisionNo: 2,
      },
    }),
    { code: "P2003" },
  );
  const verify = (effectiveRevisionId) =>
    db.gift.update({
      where: { id: row.id },
      data: { effectiveRevisionId, status: "VERIFIED", version: 2 },
    });
  await assert.rejects(verify(second.revision.id), { code: "P2003" });
  await assert.rejects(verify(revision.id), /Independent verification/);
  const decision = {
    eventId,
    giftId: row.id,
    revisionId: revision.id,
    decision: "VERIFY",
    reviewerId: uuid(),
  };
  await assert.rejects(
    db.$transaction([
      db.giftDecision.create({ data: { ...decision, reviewerId: actorId } }),
      verify(revision.id),
    ]),
    /Independent verification/,
  );
  const [review, verified] = await db.$transaction([
    db.giftDecision.create({ data: decision }),
    verify(revision.id),
  ]);
  assert.equal(verified.effectiveRevisionId, revision.id);
  await assert.rejects(db.giftDecision.delete({ where: { id: review.id } }), /permission denied/);
  console.log(
    "PASS WG-S5-01 scope, exact values, history, verification, idempotency and atomic outbox",
  );
} finally {
  await db.$disconnect();
}
