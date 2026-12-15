import assert from "node:assert/strict";
import { randomUUID as uuid } from "node:crypto";
import { createServer } from "node:http";
import { PrismaClient } from "../../apps/gift-service/generated/prisma/index.js";
import { GiftSubmission } from "../../apps/gift-service/dist/submission.js";
import { verifiedCashSnapshot } from "../../apps/gift-service/dist/reconciliation.js";

const url = new URL(process.env.WGMS_TEST_GIFT_URL);
assert.equal(url.hostname, "127.0.0.1");
assert.equal(url.username, "gift_app");
assert.equal(url.pathname, "/wgms_gift_db");
assert.ok(!url.search || url.search === "?connection_limit=5");
const db = new PrismaClient({ datasourceUrl: url.href });
const eventId = uuid(),
  actorId = uuid(),
  reviewerId = uuid();
const context = () => ({ eventId, actorId, idempotencyKey: uuid(), correlationId: uuid() });
const base = { guestId: uuid(), sessionId: uuid(), collectedAt: new Date().toISOString() };
const cash = (currency, amount) => ({ ...base, type: "CASH", currency, amount });
const item = { ...base, type: "PHYSICAL", description: "Synthetic item" };
const service = new GiftSubmission(db, async (scope) => ({
  ...scope,
  allowedCurrencies: ["KHR", "USD"],
}));
const submit = (draft) => service.submit(context(), draft);
const status = (code) => (error) => error.getStatus?.() === code;

// Exercise a lost acknowledgement on a real socket after the submission commits.
async function interrupted() {
  const key = uuid();
  let original;
  const server = createServer(async (req, res) => {
    try {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      const receipt = await service.submit(
        { ...context(), idempotencyKey: req.headers["idempotency-key"] },
        JSON.parse(raw),
      );
      if (!original) {
        original = receipt;
        res.destroy();
        return;
      }
      res.writeHead(201).end(JSON.stringify(receipt));
    } catch (error) {
      res.writeHead(error.getStatus?.() ?? 500).end();
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const send = (amount) =>
      fetch("http://127.0.0.1:" + server.address().port, {
        method: "POST",
        headers: { "idempotency-key": key, "content-type": "application/json" },
        body: JSON.stringify(cash("USD", amount)),
        signal: AbortSignal.timeout(5000),
      });
    await assert.rejects(send("0.10"), TypeError);
    assert.equal(original?.status, "PENDING");
    const retry = await send("0.10");
    assert.equal(retry.status, 201);
    assert.deepEqual(await retry.json(), original);
    assert.equal((await send("0.11")).status, 409);
    for (const model of [db.gift, db.giftRevision, db.idempotencyRecord]) {
      assert.equal(await model.count({ where: { eventId } }), 1);
    }
    const message = await db.outboxEvent.findFirstOrThrow({ where: { eventIdScope: eventId } });
    assert.equal(message.aggregateId, original.id);
    assert.equal(message.payloadJson.effectiveAmount, null);
    assert.equal(await db.outboxEvent.count({ where: { eventIdScope: eventId } }), 1);
    return { key, original };
  } finally {
    server.close();
  }
}

// Use the existing database constraints to seed independent decisions until S6.
async function verify(gift) {
  const revision = await db.giftRevision.findFirstOrThrow({
    where: { giftId: gift.id, revisionNo: 1 },
  });
  await db.$transaction([
    db.giftDecision.create({
      data: {
        eventId: gift.eventId,
        giftId: gift.id,
        revisionId: revision.id,
        reviewerId,
        decision: "VERIFY",
      },
    }),
    db.gift.update({
      where: { id: gift.id },
      data: { effectiveRevisionId: revision.id, status: "VERIFIED", version: 2 },
    }),
  ]);
}

// Test oracle for the authoritative ledger. S8 must also check its reporting projection.
async function totals() {
  const rows = await db.giftRevision.groupBy({
    by: ["currency"],
    where: { eventId, type: "CASH", effectiveFor: { some: { eventId, status: "VERIFIED" } } },
    _sum: { amount: true },
    _count: { _all: true },
  });
  return Object.fromEntries(
    rows.map((row) => [row.currency, [row._sum.amount.toString(), row._count._all]]),
  );
}

try {
  const { key, original } = await interrupted();
  for (const invalid of [
    cash("USD", "0"),
    cash("USD", "1.001"),
    cash("KHR", "1.5"),
    cash("EUR", "1"),
    { ...item, description: "   " },
  ]) {
    await assert.rejects(submit(invalid), status(422));
  }
  assert.equal(await db.gift.count({ where: { eventId } }), 1);
  const pending = await submit(cash("USD", "500"));
  const unknown = await submit(item);
  assert.equal(unknown.estimateAmount, null);
  const estimated = await submit({ ...item, estimateAmount: "100000", estimateCurrency: "KHR" });
  await verify(unknown);
  await verify(estimated);
  await verify(await service.submit({ ...context(), eventId: uuid() }, cash("USD", "20")));
  assert.deepEqual(await totals(), {});
  assert.deepEqual((await verifiedCashSnapshot(db, eventId)).totals, [
    { currency: "KHR", verifiedCount: 0, verifiedTotal: "0" },
    { currency: "USD", verifiedCount: 0, verifiedTotal: "0.00" },
  ]);
  await verify(original);
  assert.deepEqual(
    await service.submit({ ...context(), idempotencyKey: key }, cash("USD", "0.10")),
    original,
  );
  assert.deepEqual(await totals(), { USD: ["0.1", 1] });
  await verify(await submit(cash("USD", "0.20")));
  await verify(await submit(cash("KHR", "4200")));
  await verify(await submit(cash("KHR", "1")));
  assert.deepEqual(await totals(), { USD: ["0.3", 2], KHR: ["4201", 2] });
  const expected = [
    { currency: "KHR", verifiedCount: 2, verifiedTotal: "4201" },
    { currency: "USD", verifiedCount: 2, verifiedTotal: "0.30" },
  ];
  assert.deepEqual((await verifiedCashSnapshot(db, eventId)).totals, expected);
  const excluded = await db.gift.findUniqueOrThrow({ where: { id: pending.id } });
  assert.equal(excluded.status, "PENDING");
  assert.equal(excluded.effectiveRevisionId, null);
  assert.equal(await db.gift.count({ where: { eventId } }), 7);
  for (const [decision, status] of [
    ["REJECT", "REJECTED"],
    ["REQUEST_CORRECTION", "REQUIRES_CORRECTION"],
  ]) {
    const { id: giftId } = await submit(cash("KHR", "100"));
    const revision = await db.giftRevision.findFirstOrThrow({ where: { eventId, giftId } });
    await db.$transaction([
      db.giftDecision.create({
        data: {
          eventId,
          giftId,
          revisionId: revision.id,
          reviewerId,
          decision,
          reason: "Synthetic review",
        },
      }),
      db.gift.update({ where: { id: giftId }, data: { status, version: 2 } }),
    ]);
  }
  assert.deepEqual((await verifiedCashSnapshot(db, eventId)).totals, expected);
  console.log(
    "PASS WG-S7-04 mixed verified cash, zeroes, exact scale, other events and excluded statuses",
  );
  console.log(
    "PASS WG-S5-08 AC-M10-12 AT-02/03/06/18 socket loss, replay, conflict and exact verified ledger totals",
  );
} finally {
  await db.$disconnect();
}
