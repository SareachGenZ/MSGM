import assert from "node:assert/strict";
import { randomUUID as uuid } from "node:crypto";
import { GiftDecisions } from "../../apps/gift-service/dist/decisions.js";
import { parseServiceEnv } from "../../apps/gift-service/dist/config/env.js";

// Called from verify-s6-02 against the five-service PostgreSQL fixture.
export async function verifyDecisions({
  db,
  eventId,
  actorId,
  roleId,
  token,
  submit,
  own,
  first,
  second,
  foreignId,
  send,
  queue,
}) {
  const verify = { decision: "VERIFY", reason: null, expectedVersion: 1 };
  const reject = { ...verify, decision: "REJECT", reason: "Private rejection note" };
  const gift = db.gift;
  const state = (id) => gift.gift.findUniqueOrThrow({ where: { id } });
  const history = (giftId) => gift.giftDecision.findMany({ where: { eventId, giftId } });
  const events = (aggregateId) =>
    gift.outboxEvent.findMany({
      where: { eventIdScope: eventId, aggregateId, aggregateVersion: 2 },
    });
  async function check(giftId, status, eventType, amount) {
    const row = await state(giftId);
    const decisions = await history(giftId);
    const messages = await events(giftId);
    assert.equal(row.version, 2);
    assert.equal(row.status, status);
    assert.equal(decisions.length, 1);
    assert.equal(messages.length, 1);
    const [decision] = decisions,
      [message] = messages;
    assert.equal(row.effectiveRevisionId, status === "VERIFIED" ? decision.revisionId : null);
    assert.equal(message.eventType, eventType);
    assert.equal(message.payloadJson.status, status);
    assert.equal(message.payloadJson.effectiveAmount, amount);
    assert.equal(message.payloadJson.actorId, decision.reviewerId);
    assert.equal(message.payloadJson.safeChangeJson.decisionId, decision.id);
    if (decision.reason) assert.ok(!JSON.stringify(message).includes(decision.reason));
    return decision;
  }
  assert.equal(
    (await check(first.id, "REQUIRES_CORRECTION", "gift.correction_requested", null)).reason,
    "Private review note",
  );
  await check(second.id, "VERIFIED", "gift.verified", "9.10");
  assert.deepEqual((await queue(200)).data, []);
  const rejected = await submit(uuid());
  const key = uuid();
  const result = await send(rejected.id, reject, key);
  assert.equal(result.status, "REJECTED");
  assert.deepEqual(await send(rejected.id, reject, key), result);
  assert.equal((await check(rejected.id, "REJECTED", "gift.rejected", null)).reason, reject.reason);
  await send(rejected.id, verify, uuid(), 409);

  const other = uuid();
  await db.user.user.create({
    data: { id: other, emailNormalized: other + "@example.test", displayName: "Second reviewer" },
  });
  await db.user.eventAssignment.create({ data: { eventId, userId: other, roleId } });
  const post = async (giftId, reviewer, body, commandId = uuid(), credential = token) => {
    const response = await fetch(
      process.env.GIFT_SERVICE_ORIGIN +
        "/internal/events/" +
        eventId +
        "/gifts/" +
        giftId +
        "/decisions",
      {
        method: "POST",
        headers: {
          authorization: "Bearer " + credential,
          "x-actor-id": reviewer,
          "idempotency-key": commandId,
          "content-type": "application/json",
        },
        body: JSON.stringify(body),
      },
    );
    return { status: response.status, data: (await response.json()).data };
  };
  const raced = await submit(uuid());
  assert.equal((await post(raced.id, actorId, verify, uuid(), uuid())).status, 401);
  assert.equal((await post(own.id, actorId, verify)).status, 403);
  assert.equal((await post(foreignId, actorId, verify)).status, 404);
  for (const decision of ["REQUEST_CORRECTION", "REJECT"]) {
    assert.equal((await post(raced.id, actorId, { ...verify, decision, reason: " " })).status, 422);
  }
  assert.equal((await post(raced.id, actorId, { ...verify, expectedVersion: 2 })).status, 409);
  const competitors = [
    [actorId, verify, uuid()],
    [other, reject, uuid()],
  ];
  const responses = await Promise.all(competitors.map((args) => post(raced.id, ...args)));
  assert.deepEqual(responses.map((r) => r.status).sort(), [200, 409]);
  const index = responses.findIndex((r) => r.status === 200);
  const [reviewer, body, commandId] = competitors[index];
  const winner = await check(
    raced.id,
    index ? "REJECTED" : "VERIFIED",
    index ? "gift.rejected" : "gift.verified",
    index ? null : "9.10",
  );
  assert.equal(winner.reviewerId, reviewer);
  assert.equal(winner.id, commandId);
  assert.deepEqual(await post(raced.id, reviewer, body, commandId), responses[index]);
  assert.equal((await post(raced.id, reviewer, index ? verify : reject, commandId)).status, 409);
  assert.equal(
    await gift.idempotencyRecord.count({
      where: { eventId, operation: "gift.decision", resultRef: raced.id },
    }),
    1,
  );

  const retry = await submit(uuid());
  const context = { eventId, giftId: retry.id, actorId, correlationId: uuid(), commandId: uuid() };
  const failing = gift.$extends({
    query: {
      outboxEvent: {
        create() {
          throw new Error("forced decision failure");
        },
      },
    },
  });
  await assert.rejects(
    new GiftDecisions(failing, parseServiceEnv()).decide(context, verify),
    /forced decision failure/,
  );
  assert.equal((await state(retry.id)).status, "PENDING");
  assert.equal((await history(retry.id)).length, 0);
  assert.equal((await events(retry.id)).length, 0);
  assert.equal(
    await gift.idempotencyRecord.count({ where: { eventId, key: context.commandId } }),
    0,
  );
  assert.equal((await post(retry.id, actorId, verify, context.commandId)).status, 200);
  await check(retry.id, "VERIFIED", "gift.verified", "9.10");
  const physical = await submit(uuid(), {
    type: "PHYSICAL",
    description: "Fixture",
    estimateCurrency: "USD",
    estimateAmount: "25",
  });
  await send(physical.id, verify);
  await check(physical.id, "VERIFIED", "gift.verified", null);
  console.log(
    "PASS WG-S6-03 authoritative decisions, two reviewers, exact amounts, independent review, retry and rollback",
  );
}
