import assert from "node:assert/strict";
import { randomUUID as uuid } from "node:crypto";
import { GiftSubmission } from "../../apps/gift-service/dist/submission.js";
import { submissionAccess } from "../../apps/gift-service/dist/submission-access.js";
import { parseServiceEnv } from "../../apps/gift-service/dist/config/env.js";
import { verifyCorrection } from "./verify-s7-01.mjs";
import { verifyCorrectionDecisions } from "./verify-s7-02.mjs";
import { verifyReconciliation } from "./verify-s7-04.mjs";

// Use the live assigned collector, wedding, guest and open desk from verify-s5-04.
export async function verifyResubmission({
  db,
  headers,
  context,
  url,
  token,
  get,
  cash,
  item,
  signIn,
}) {
  const { eventId, actorId } = context;
  const reviewer = uuid();
  const admin = await db.user.role.findFirstOrThrow({
    where: { name: "EVENT_ADMIN", scope: "EVENT" },
  });
  await db.user.user.create({
    data: { id: reviewer, emailNormalized: reviewer + "@example.test", displayName: "Independent" },
  });
  await db.user.eventAssignment.create({ data: { userId: reviewer, eventId, roleId: admin.id } });
  const gift = db.gift;
  const internal = process.env.GIFT_SERVICE_ORIGIN;
  const credential = (user) => ({
    authorization: "Bearer " + token,
    "x-actor-id": user,
    "content-type": "application/json",
    "idempotency-key": uuid(),
  });
  const reason = "Private correction note";
  async function review(
    id,
    expectedVersion,
    decision = "REQUEST_CORRECTION",
    user = reviewer,
    status = 200,
  ) {
    const response = await fetch(
      internal + "/internal/events/" + eventId + "/gifts/" + id + "/decisions",
      {
        method: "POST",
        headers: credential(user),
        body: JSON.stringify({ expectedVersion, decision, reason }),
      },
    );
    assert.equal(response.status, status, decision);
  }
  async function send(id, body, key = uuid(), expected = 201) {
    const response = await fetch(url + "/" + id + "/resubmit", {
      method: "POST",
      headers: { ...headers, "idempotency-key": key },
      body: JSON.stringify(body),
    });
    if (expected) assert.equal(response.status, expected, "resubmit");
    return { status: response.status, data: (await response.json()).data };
  }
  const revisions = (giftId) =>
    gift.giftRevision.findMany({ where: { giftId, eventId }, orderBy: { revisionNo: "asc" } });
  const draft = { expectedVersion: 2, type: "CASH", currency: "USD", amount: "7.25" };
  await send(cash.id, draft, uuid(), 409);
  await review(cash.id, 1);
  const grant = { sessionId_userId: { sessionId: cash.sessionId, userId: actorId } };
  const setGrant = (status) =>
    db.collection.collectorAssignment.update({ where: grant, data: { status } });
  await setGrant("REVOKED");
  try {
    await send(cash.id, draft, uuid(), 403);
  } finally {
    await setGrant("ACTIVE");
  }
  const desk = await db.collection.collectionSession.findUniqueOrThrow({
    where: { id: cash.sessionId },
  });
  const setDesk = (status, closedAt) =>
    db.collection.collectionSession.update({ where: { id: desk.id }, data: { status, closedAt } });
  await setDesk("CLOSED", new Date());
  try {
    await send(cash.id, draft, uuid(), 403);
  } finally {
    await setDesk(desk.status, desk.closedAt);
  }
  await send(
    cash.id,
    { expectedVersion: 2, type: "PHYSICAL", description: "Changed type" },
    uuid(),
    422,
  );
  await send(cash.id, { expectedVersion: 2, currency: "USD", amount: "1" }, uuid(), 422);
  const [original] = await revisions(cash.id);
  const correction = await gift.giftDecision.findFirstOrThrow({
    where: { revisionId: original.id },
  });
  assert.equal(correction.reason, reason);
  await send(cash.id, { ...draft, expectedVersion: 1 }, uuid(), 409);
  for (const change of [
    { amount: "7.251" },
    { guestId: uuid() },
    { sessionId: uuid() },
    { collectorId: uuid() },
    { fileIds: [] },
    { categoryId: uuid() },
  ])
    await send(cash.id, { ...draft, ...change }, uuid(), 422);
  const action = "/events/" + eventId + "/gifts/" + cash.id + "/resubmit";
  assert.equal(
    (
      await fetch(internal + action, {
        method: "POST",
        headers: credential(reviewer),
        body: JSON.stringify(draft),
      })
    ).status,
    404,
  );

  const failing = gift.$extends({
    query: {
      outboxEvent: {
        create() {
          throw new Error("forced resubmission failure");
        },
      },
    },
  });
  const key = uuid();
  const service = new GiftSubmission(failing, submissionAccess(parseServiceEnv()));
  await assert.rejects(
    service.resubmit({ ...context, idempotencyKey: key }, cash.id, draft),
    /forced resubmission failure/,
  );
  assert.equal((await revisions(cash.id)).length, 1);
  assert.equal((await get("/" + cash.id)).data.status, "REQUIRES_CORRECTION");
  assert.equal(await gift.idempotencyRecord.count({ where: { eventId, key } }), 0);

  const [saved, replay] = await Promise.all([send(cash.id, draft, key), send(cash.id, draft, key)]);
  assert.deepEqual(saved, replay);
  await setGrant("REVOKED");
  try {
    await send(cash.id, draft, key, 403);
  } finally {
    await setGrant("ACTIVE");
  }
  assert.equal(saved.data.id, cash.id);
  assert.equal(saved.data.reference, cash.reference);
  assert.equal(saved.data.status, "PENDING");
  assert.equal(saved.data.version, 3);
  await send(cash.id, { ...draft, amount: "7.26" }, key, 409);
  const history = await revisions(cash.id);
  assert.equal(history.length, 2);
  assert.deepEqual(history[0], original);
  assert.equal(history[1].authorId, actorId);
  assert.equal(history[1].amount.toFixed(2), "7.25");
  assert.deepEqual(
    await gift.giftDecision.findUniqueOrThrow({ where: { id: correction.id } }),
    correction,
  );
  assert.equal((await get("/" + cash.id)).data.amount, "7.25");
  assert.equal((await get("?q=" + cash.reference)).data[0].amount, "7.25");
  const events = await gift.outboxEvent.findMany({
    where: { aggregateId: cash.id, aggregateVersion: 3 },
  });
  assert.equal(events.length, 1);
  assert.equal(events[0].eventType, "gift.resubmitted");
  assert.equal(events[0].payloadJson.effectiveAmount, null);
  assert.ok(!JSON.stringify(events).includes(reason));
  const staff = await db.user.eventAssignment.findFirstOrThrow({
    where: { eventId, userId: actorId },
  });
  const role = (roleId) =>
    db.user.eventAssignment.update({ where: { id: staff.id }, data: { roleId } });
  await role(admin.id);
  try {
    for (const decision of ["VERIFY", "REJECT", "REQUEST_CORRECTION"]) {
      await review(cash.id, 3, decision, actorId, 403);
      await assert.rejects(
        gift.giftDecision.create({
          data: {
            eventId,
            giftId: cash.id,
            revisionId: history[1].id,
            reviewerId: actorId,
            decision,
            reason,
          },
        }),
        /Independent verification/,
      );
    }
  } finally {
    await role(staff.roleId);
  }
  await review(cash.id, 3, "VERIFY");
  const verified = await gift.gift.findUniqueOrThrow({ where: { id: cash.id } });
  assert.equal(verified.effectiveRevisionId, history[1].id);
  assert.equal(verified.status, "VERIFIED");
  assert.deepEqual(await send(cash.id, draft, key), saved);
  await send(cash.id, { ...draft, expectedVersion: 4 }, uuid(), 409);
  const projection = await gift.outboxEvent.findFirstOrThrow({
    where: { aggregateId: cash.id, aggregateVersion: 4 },
  });
  assert.equal(projection.payloadJson.effectiveAmount, "7.25");

  await review(item.id, 1);
  const physical = { type: "PHYSICAL", expectedVersion: 2, description: "Updated teapot" };
  const race = await Promise.all([
    send(item.id, physical, uuid(), null),
    send(item.id, physical, uuid(), null),
  ]);
  assert.deepEqual(race.map((r) => r.status).sort(), [201, 409]);
  const updated = (await get("/" + item.id)).data;
  assert.equal(updated.description, physical.description);
  assert.equal(updated.categoryId, item.categoryId);
  assert.equal(updated.estimateAmount, null);
  assert.equal((await revisions(item.id)).length, 2);
  await verifyCorrection({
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
  });
  const path =
    internal + "/events/" + eventId + "/collection-sessions/" + cash.sessionId + "/summary";
  const result = await fetch(path, { headers: credential(reviewer) });
  assert.equal(result.status, 200);
  const {
    data: { rows },
  } = await result.json();
  assert.deepEqual(
    rows.find((r) => r.status === "VERIFIED" && r.currency === "USD"),
    { status: "VERIFIED", type: "CASH", count: 1, currency: "USD", amount: "7.25" },
  );
  assert.equal(rows.find((r) => r.status === "PENDING" && r.currency === "USD")?.amount, "5.00");
  assert.equal(
    rows.some((r) => r.currency === "KHR"),
    false,
  );
  assert.equal(
    rows.filter((r) => r.type === "PHYSICAL" && r.amount === null).reduce((n, r) => n + r.count, 0),
    2,
  );
  console.log("PASS WG-S6-05 effective revision and noncash summary");
  const reconcile = await verifyReconciliation({ eventId, actorId, reviewer, credential });
  await reconcile("7.25");
  await verifyCorrectionDecisions({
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
    reviewerToken: await signIn(reviewer),
    summary: () => fetch(path, { headers: credential(reviewer) }),
  });
  await reconcile("8.10");
  console.log(
    "PASS WG-S7-04 private reconciliation access and effective cash before and after decisions",
  );
  console.log(
    "PASS WG-S6-04 original collector, immutable revisions, independent decisions, rollback and races",
  );
}
