import assert from "node:assert/strict";
import { randomUUID as uuid } from "node:crypto";
import { GiftCorrections } from "../../apps/gift-service/dist/corrections.js";
import { parseServiceEnv } from "../../apps/gift-service/dist/config/env.js";

// Run before the S6 summary check so the approved USD 7.25 must still reconcile.
export async function verifyCorrection({
  review,
  gift,
  context,
  headers,
  url,
  get,
  verified,
  item,
  role,
  admin,
  staff,
  credential,
}) {
  const { eventId, actorId } = context;
  const giftId = verified.id;
  const reason = "Private recount";
  const body = {
    expectedVersion: verified.version,
    amount: "8.10",
    reason,
  };
  const send = async (input, key = uuid(), id = giftId) => {
    const response = await fetch(url + "/" + id + "/corrections", {
      method: "POST",
      headers: { ...headers, "idempotency-key": key },
      body: JSON.stringify(input),
    });
    const json = await response.json();
    assert.ok(!JSON.stringify(json).includes(reason));
    return { status: response.status, data: json.data };
  };
  assert.equal((await send(body)).status, 403);
  const direct =
    process.env.GIFT_SERVICE_ORIGIN + "/events/" + eventId + "/gifts/" + giftId + "/corrections";
  assert.equal(
    (
      await fetch(direct, {
        method: "POST",
        headers: credential(actorId),
        body: JSON.stringify(body),
      })
    ).status,
    403,
  );
  const keys = [uuid(), uuid()];
  let winner;
  await role(admin.id);
  try {
    for (const invalid of [
      { reason: " " },
      { amount: undefined },
      { type: "CASH" },
      { expectedVersion: undefined },
      { amount: "8.111" },
      { requestedBy: uuid() },
      { categoryId: uuid() },
      { fileIds: [] },
    ]) {
      assert.equal((await send({ ...body, ...invalid })).status, 422);
    }
    assert.equal((await send({ ...body, expectedVersion: 1 })).status, 409);
    assert.equal((await send(body, uuid(), uuid())).status, 404);
    assert.equal(
      (await send({ description: "Plate", reason, expectedVersion: 3 }, uuid(), item.id)).status,
      409,
    );
    const failing = gift.$extends({
      query: {
        outboxEvent: {
          create() {
            throw new Error("forced correction rollback");
          },
        },
      },
    });
    await assert.rejects(
      new GiftCorrections(failing, parseServiceEnv()).request(
        { ...context, giftId, idempotencyKey: keys[0] },
        body,
      ),
      /forced correction rollback/,
    );
    assert.equal(await gift.giftCorrection.count({ where: { eventId, giftId } }), 0);
    assert.equal(await gift.giftRevision.count({ where: { eventId, giftId } }), 2);
    const results = await Promise.all(keys.map((key) => send(body, key)));
    assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
    const index = results.findIndex((r) => r.status === 201);
    winner = keys[index];
    const saved = results[index];
    assert.deepEqual(await send({ ...body, amount: "8.1" }, winner), saved);
    assert.equal((await send({ ...body, reason: "Different" }, winner)).status, 409);
    assert.equal((await send({ ...body, expectedVersion: saved.data.version })).status, 409);
    const correction = await gift.giftCorrection.findUniqueOrThrow({
      where: { id: saved.data.correctionId },
      include: { proposed: true, base: true },
    });
    assert.equal(correction.status, "PENDING");
    assert.equal(correction.baseVersion, verified.version);
    assert.equal(correction.baseRevisionId, verified.effectiveRevisionId);
    assert.equal(correction.base.amount.toFixed(2), "7.25");
    assert.equal(correction.proposed.amount.toFixed(2), "8.10");
    assert.equal(correction.proposed.authorId, actorId);
    assert.equal(correction.proposedRevisionId, saved.data.proposedRevisionId);
    assert.equal(correction.requestedBy, actorId);
    assert.equal(correction.reason, reason);
    assert.deepEqual(await gift.gift.findUniqueOrThrow({ where: { id: giftId } }), {
      ...verified,
      version: verified.version + 1,
    });
    const events = await gift.outboxEvent.findMany({
      where: { aggregateId: giftId, eventType: "gift.correction_proposed" },
    });
    assert.equal(events.length, 1);
    assert.equal(events[0].payloadJson.safeChangeJson.correctionId, correction.id);
    assert.ok(!JSON.stringify(events).includes(reason));
    assert.equal((await get("/" + giftId)).data.amount, "7.25");
    await review(item.id, 3, "VERIFY");
    const itemKey = uuid();
    const proposeEstimate = () =>
      send(
        {
          expectedVersion: 4,
          reason,
          estimateAmount: "10000",
          estimateCurrency: "KHR",
        },
        itemKey,
        item.id,
      );
    const [first, replay] = await Promise.all([proposeEstimate(), proposeEstimate()]);
    assert.equal(first.status, 201);
    assert.deepEqual(replay, first);
    const proposed = await gift.giftRevision.findUniqueOrThrow({
      where: { id: first.data.proposedRevisionId },
    });
    assert.equal(proposed.description, "Updated teapot");
    assert.equal(proposed.estimateAmount.toFixed(), "10000");
    assert.equal(proposed.estimateCurrency, "KHR");
    assert.equal(proposed.amount, null);
    assert.equal((await get("/" + item.id)).data.estimateAmount, null);
  } finally {
    await role(staff.roleId);
  }
  assert.equal((await send(body, winner)).status, 403);
  console.log(
    "PASS WG-S7-01 correction access, validation, rollback, concurrent proposals, replay and effective value",
  );
}
