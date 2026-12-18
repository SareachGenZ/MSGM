import assert from "node:assert/strict";
import { randomUUID as uuid } from "node:crypto";
import { GiftCorrections } from "../../apps/gift-service/dist/corrections.js";
import { parseServiceEnv } from "../../apps/gift-service/dist/config/env.js";

export async function verifyCorrectionDecisions({
  gift,
  context,
  cash,
  item,
  reviewer,
  headers,
  url,
  get,
  role,
  admin,
  staff,
  reviewerToken,
  summary,
}) {
  const { eventId } = context;
  const pending = (giftId) =>
    gift.giftCorrection.findFirstOrThrow({ where: { eventId, giftId, status: "PENDING" } });
  const money = await pending(cash.id);
  const physical = await pending(item.id);
  const reason = "Private decision note";
  const approve = { decision: "APPROVE", expectedVersion: money.baseVersion + 1 };
  const reject = { decision: "REJECT", expectedVersion: physical.baseVersion + 1, reason };
  const send = async (request, body, key = uuid(), authorization = "Bearer " + reviewerToken) => {
    const response = await fetch(
      url + "/" + request.giftId + "/corrections/" + request.id + "/decision",
      {
        method: "POST",
        headers: { ...headers, authorization, "idempotency-key": key },
        body: JSON.stringify(body),
      },
    );
    const json = await response.json();
    assert.ok(!JSON.stringify(json).includes(reason));
    return { status: response.status, data: json.data };
  };
  assert.equal((await send(money, approve, uuid(), headers.authorization)).status, 403);
  await role(admin.id);
  try {
    assert.equal((await send(money, approve, uuid(), headers.authorization)).status, 403);
    assert.equal((await send(physical, reject, uuid(), headers.authorization)).status, 403);
  } finally {
    await role(staff.roleId);
  }
  assert.equal((await send({ ...money, giftId: item.id }, approve)).status, 404);
  assert.equal((await send(money, { ...approve, reviewerId: uuid() })).status, 422);
  assert.equal((await send(physical, { ...reject, reason: " " })).status, 422);
  assert.equal((await send(money, { ...approve, expectedVersion: money.baseVersion })).status, 409);
  const key = uuid();
  const failing = gift.$extends({
    query: {
      outboxEvent: {
        create() {
          throw new Error("rollback decision");
        },
      },
    },
  });
  await assert.rejects(
    new GiftCorrections(failing, parseServiceEnv()).decide(
      {
        ...context,
        actorId: reviewer,
        giftId: cash.id,
        correctionId: money.id,
        idempotencyKey: key,
      },
      approve,
    ),
    /rollback decision/,
  );
  assert.equal((await pending(cash.id)).decisionId, null);
  assert.equal((await get("/" + cash.id)).data.amount, "7.25");
  assert.equal(
    await gift.giftDecision.count({ where: { revisionId: money.proposedRevisionId } }),
    0,
  );

  const [saved, replay] = await Promise.all([send(money, approve, key), send(money, approve, key)]);
  assert.equal(saved.status, 201);
  assert.equal(saved.data.status, "APPROVED");
  assert.deepEqual(replay, saved);
  assert.equal((await send(money, { ...approve, decision: "REJECT", reason }, key)).status, 409);
  assert.equal((await send(money, approve)).status, 409);
  const race = await Promise.all([send(physical, reject), send(physical, reject)]);
  assert.deepEqual(race.map((r) => r.status).sort(), [201, 409]);
  const rejected = race.find((r) => r.status === 201);
  assert.equal(rejected.data.status, "REJECTED");
  for (const [request, result, effectiveId, type] of [
    [money, saved, money.proposedRevisionId, "gift.correction_approved"],
    [physical, rejected, physical.baseRevisionId, "gift.correction_rejected"],
  ]) {
    const record = await gift.giftCorrection.findUniqueOrThrow({
      where: { id: request.id },
      include: { decision: true },
    });
    assert.equal(record.status, result.data.status);
    assert.equal(record.decisionId, result.data.decisionId);
    assert.equal(record.decision.reviewerId, reviewer);
    assert.equal(record.decision.revisionId, request.proposedRevisionId);
    assert.equal(record.decision.reason, request === money ? null : reason);
    const row = await gift.gift.findUniqueOrThrow({ where: { id: request.giftId } });
    assert.equal(row.version, request.baseVersion + 2);
    assert.equal(row.status, "VERIFIED");
    assert.equal(row.effectiveRevisionId, effectiveId);
    const events = await gift.outboxEvent.findMany({
      where: { aggregateId: request.giftId, eventType: type },
    });
    assert.equal(events.length, 1);
    assert.ok(!JSON.stringify(events).includes(reason));
    assert.equal(events[0].payloadJson.effectiveAmount, request === money ? "8.10" : null);
    assert.equal(events[0].payloadJson.estimateAmount, null);
    assert.equal(events[0].payloadJson.safeChangeJson.effectiveRevisionId, effectiveId);
    await assert.rejects(
      gift.giftCorrection.update({
        where: { id: request.id },
        data: { status: "PENDING", decisionId: null },
      }),
      /Invalid correction decision/,
    );
  }
  assert.equal((await get("/" + cash.id)).data.amount, "8.10");
  assert.equal((await get("/" + item.id)).data.estimateAmount, null);
  const original = await gift.giftRevision.findUniqueOrThrow({
    where: { id: money.baseRevisionId },
  });
  assert.equal(original.amount.toFixed(2), "7.25");
  const {
    data: { rows },
  } = await (await summary()).json();
  assert.deepEqual(
    rows.filter((r) => r.status === "VERIFIED" && r.currency === "USD"),
    [{ status: "VERIFIED", type: "CASH", currency: "USD", count: 1, amount: "8.10" }],
  );
  console.log(
    "PASS WG-S7-02 approval, rejection, replay, concurrency, independence, rollback and exact summary",
  );
}
