import assert from "node:assert/strict";
import { randomUUID as uuid } from "node:crypto";
import { PrismaClient } from "../../apps/gift-service/generated/prisma/index.js";
import { GiftSubmission } from "../../apps/gift-service/dist/submission.js";

const url = new URL(process.env.WGMS_TEST_GIFT_URL);
assert.equal(url.hostname, "127.0.0.1");
assert.equal(url.username, "gift_app");
assert.equal(url.pathname, "/wgms_gift_db");
assert.ok(!url.search || url.search === "?connection_limit=5");
url.searchParams.set("connection_limit", "5");
const connect = () => new PrismaClient({ datasourceUrl: url.href });
const db = connect();
const eventId = uuid();
const context = { eventId, actorId: uuid(), idempotencyKey: uuid(), correlationId: uuid() };
const cash = {
  guestId: uuid(),
  sessionId: uuid(),
  collectedAt: "2026-12-14T03:00:00Z",
  type: "CASH",
  amount: "12.5",
  currency: "USD",
  notes: "private fixture",
};
const access = async (scope) => ({ ...scope, allowedCurrencies: ["USD", "KHR"] });
const service = new GiftSubmission(db, access);
const status = (expected) => (error) => error.getStatus?.() === expected;
async function checkCounts(count) {
  assert.equal(await db.gift.count({ where: { eventId } }), count);
  assert.equal(await db.giftRevision.count({ where: { eventId } }), count);
  assert.equal(await db.idempotencyRecord.count({ where: { eventId } }), count);
  assert.equal(await db.outboxEvent.count({ where: { eventIdScope: eventId } }), count);
}
try {
  const receipts = await Promise.all(
    Array.from({ length: 10 }, () => service.submit({ ...context, correlationId: uuid() }, cash)),
  );
  const [first] = receipts;
  for (const result of receipts) assert.deepEqual(result, first);
  assert.match(first.reference, /^G-.+/);
  assert.equal(first.status, "PENDING");
  assert.equal(first.amount, "12.50");
  await checkCounts(1);
  const message = await db.outboxEvent.findFirstOrThrow({ where: { aggregateId: first.id } });
  assert.equal(message.eventType, "gift.submitted");
  assert.equal(message.payloadJson.effectiveAmount, null);
  assert.ok(!JSON.stringify(message).includes(cash.notes));
  await assert.rejects(service.submit(context, { ...cash, amount: "13" }), status(409));
  await assert.rejects(service.submit({ ...context, actorId: uuid() }, cash), status(409));
  await assert.rejects(new GiftSubmission(db, async () => null).submit(context, cash), status(403));
  await assert.rejects(
    new GiftSubmission(db, async (scope) => ({ ...(await access(scope)), eventId: uuid() })).submit(
      context,
      cash,
    ),
    status(403),
  );
  await assert.rejects(service.submit(context, { ...cash, amount: 12 }), status(422));
  await checkCounts(1);
  const original = await db.giftRevision.findFirstOrThrow({ where: { giftId: first.id } });
  assert.equal(original.amount.toFixed(2), "12.50");

  // Lose the acknowledgement and reconnect using only the original key and draft.
  const retry = { ...context, idempotencyKey: uuid() };
  const client = connect();
  try {
    await new GiftSubmission(client, access).submit(retry, cash);
  } finally {
    await client.$disconnect();
  }
  const saved = await db.idempotencyRecord.findFirstOrThrow({
    where: { eventId, key: retry.idempotencyKey },
  });
  const replay = await service.submit(
    { ...retry, correlationId: uuid() },
    { ...cash, amount: "12.50", categoryId: null },
  );
  assert.equal(replay.id, saved.resultRef);
  assert.notEqual(replay.reference, first.reference);
  await checkCounts(2);

  const failed = db.$extends({
    query: {
      outboxEvent: {
        create() {
          throw new Error("synthetic outbox failure");
        },
      },
    },
  });
  const next = { ...context, idempotencyKey: uuid() };
  await assert.rejects(
    new GiftSubmission(failed, access).submit(next, cash),
    /synthetic outbox failure/,
  );
  await checkCounts(2);
  await service.submit(next, cash);
  await checkCounts(3);
  const other = await service.submit({ ...context, eventId: uuid() }, cash);
  assert.notEqual(other.id, first.id);

  const category = await db.giftCategory.create({
    data: { eventId, type: "PHYSICAL", name: "Items" },
  });
  const item = {
    type: "PHYSICAL",
    categoryId: category.id,
    description: "Item",
    guestId: cash.guestId,
    sessionId: cash.sessionId,
    collectedAt: cash.collectedAt,
    estimateAmount: "1000",
    estimateCurrency: "KHR",
  };
  const itemContext = { ...context, idempotencyKey: uuid() };
  await assert.rejects(service.submit({ ...itemContext, eventId: uuid() }, item), status(422));
  const physical = await service.submit(itemContext, item);
  assert.equal(physical.amount, null);
  assert.equal(physical.estimateAmount, "1000");
  await checkCounts(4);
  console.log(
    "PASS WG-S5-03 concurrent retries, conflicts, lost response, authorization, scope and rollback",
  );
} finally {
  await db.$disconnect();
}
