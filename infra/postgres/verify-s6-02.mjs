import { verifyDecisions } from "./verify-s6-03.mjs";
import assert from "node:assert/strict";
import { randomUUID as uuid } from "node:crypto";
import { GiftSubmission } from "../../apps/gift-service/dist/submission.js";

// Isolate review fixtures from the S5 event. Auth is simulated by verify-s5-05.
export async function verifyReviews({ db, headers, base, actorId, foreignId, token }) {
  const eventId = uuid();
  const url = base.slice(0, base.lastIndexOf("/") + 1) + eventId;
  const queue = async (status, suffix = "") => {
    const response = await fetch(url + "/review-queue" + suffix, { headers });
    assert.equal(response.status, status, "review queue");
    return response.json();
  };
  const send = async (id, body, key = uuid(), status = 200) => {
    const response = await fetch(url + "/gifts/" + id + "/decisions", {
      method: "POST",
      headers: { ...headers, "idempotency-key": key },
      body: JSON.stringify(body),
    });
    const result = await response.json();
    assert.equal(response.status, status, JSON.stringify(result.error));
    return result.data;
  };
  await queue(403);
  assert.equal((await fetch(base + "/review-queue", { headers })).status, 403);
  const admin = await db.user.role.findFirstOrThrow({
    where: { name: "EVENT_ADMIN", scope: "EVENT" },
  });
  await db.event.weddingEvent.create({
    data: {
      id: eventId,
      ownerId: uuid(),
      title: "Review fixture",
      coupleNames: ["X", "Y"],
      startsAt: new Date(),
    },
  });
  const staff = await db.user.eventAssignment.create({
    data: { eventId, userId: actorId, roleId: admin.id },
  });
  const service = new GiftSubmission(db.gift, async (scope) => ({
    ...scope,
    allowedCurrencies: ["USD"],
  }));
  const submit = (collector, values = { type: "CASH", currency: "USD", amount: "9.10" }) =>
    service.submit(
      { eventId, actorId: collector, correlationId: uuid(), idempotencyKey: uuid() },
      {
        sessionId: uuid(),
        guestId: uuid(),
        ...values,
        collectedAt: new Date().toISOString(),
        notes: "private fixture",
      },
    );
  const own = await submit(actorId);
  const first = await submit(uuid()),
    second = await submit(uuid()),
    done = await submit(uuid());
  const revision = await db.gift.giftRevision.findFirstOrThrow({ where: { giftId: done.id } });
  await db.gift.$transaction([
    db.gift.giftDecision.create({
      data: {
        eventId,
        giftId: done.id,
        revisionId: revision.id,
        reviewerId: uuid(),
        decision: "VERIFY",
      },
    }),
    db.gift.gift.update({
      where: { id: done.id },
      data: { status: "VERIFIED", version: 2, effectiveRevisionId: revision.id },
    }),
  ]);
  const page = await queue(200, "?limit=1");
  assert.equal(page.data.length, 1);
  const next = await queue(200, "?limit=1&cursor=" + page.meta.nextCursor);
  assert.deepEqual(
    [...page.data, ...next.data].map((row) => row.id).sort(),
    [first.id, second.id].sort(),
  );
  assert.equal(page.data[0].amount, "9.10");
  assert.ok(!JSON.stringify(page).includes("private fixture"));
  await queue(400, "?cursor=" + foreignId);
  await queue(400, "?cursor=" + own.id);
  const verify = { decision: "VERIFY", reason: null, expectedVersion: 1 };
  await send(own.id, verify, uuid(), 403);
  await send(foreignId, verify, uuid(), 404);
  await send(done.id, verify, uuid(), 409);
  await send(first.id, { ...verify, expectedVersion: 2 }, uuid(), 409);
  for (const invalid of [
    { decision: "REJECT", reason: " " },
    { decision: "REQUEST_CORRECTION" },
    { decision: "APPROVE" },
    { reviewerId: uuid() },
  ]) {
    await send(first.id, { ...verify, ...invalid }, uuid(), 422);
  }
  assert.equal(await db.collection.reviewRequest.count({ where: { eventId } }), 0);
  const key = uuid(),
    reason = "Private review note";
  // An unrelated wedding has already used this client key.
  await db.collection.reviewRequest.create({
    data: {
      commandId: uuid(),
      idempotencyKey: key,
      eventId: uuid(),
      giftId: uuid(),
      requestedBy: uuid(),
      targetVersion: 1,
      decision: "VERIFY",
    },
  });
  const request = { ...verify, decision: "REQUEST_CORRECTION", reason };
  const results = await Promise.all([send(first.id, request, key), send(first.id, request, key)]);
  assert.deepEqual(results[0], results[1]);
  assert.equal(results[0].status, "REQUIRES_CORRECTION");
  assert.notEqual(results[0].commandId, key);
  await send(first.id, verify, key, 409);
  await send(second.id, request, key, 409);
  const saved = await db.collection.reviewRequest.findUniqueOrThrow({
    where: { commandId: results[0].commandId },
  });
  assert.equal(saved.requestedBy, actorId);
  assert.equal(saved.reason, reason);
  const messages = await db.collection.outboxEvent.findMany({ where: { eventIdScope: eventId } });
  assert.equal(messages.length, 1);
  assert.equal(messages[0].eventType, "collection.review_requested");
  assert.ok(!JSON.stringify(messages).includes(reason));
  assert.ok(!JSON.stringify(messages).includes(key));
  assert.equal(messages[0].aggregateId, saved.commandId);
  assert.equal(
    (await db.gift.gift.findUniqueOrThrow({ where: { id: first.id } })).status,
    "REQUIRES_CORRECTION",
  );
  assert.equal(await db.gift.giftDecision.count({ where: { giftId: first.id } }), 1);
  const accepted = await send(second.id, verify);
  assert.equal(accepted.status, "VERIFIED");
  assert.equal(
    (await db.gift.gift.findUniqueOrThrow({ where: { id: second.id } })).status,
    "VERIFIED",
  );
  await verifyDecisions({
    db,
    eventId,
    actorId,
    roleId: admin.id,
    token,
    submit,
    own,
    first,
    second,
    foreignId,
    send,
    queue,
  });
  await db.user.eventAssignment.update({
    where: { id: staff.id },
    data: { status: "REVOKED", revokedAt: new Date(), revocationReason: "Fixture revoked" },
  });
  await queue(403);
  await send(first.id, request, key, 403);
  const internal = { authorization: "Bearer " + token, "x-actor-id": actorId };
  assert.equal(
    (
      await fetch(process.env.GIFT_SERVICE_ORIGIN + "/events/" + eventId + "/review-queue", {
        headers: internal,
      })
    ).status,
    403,
  );
  console.log(
    "PASS WG-S6-02 pending queue, scope, reviewer identity, status, reasons, concurrent retries and revocation",
  );
}
