import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

export async function verifyCorrections({
  webOrigin,
  evA,
  webOwnerA,
  webReviewer,
  webViewer,
  webCollector,
  webOwnerB,
  gift,
}) {
  const base = webOrigin + "/api/bff/corrections/" + evA + "/" + gift.giftId;
  async function call(user, status = 200, body, path = "", extra = {}) {
    const res = await fetch(base + path, {
      method: body ? "POST" : "GET",
      headers: {
        cookie: user.cookie,
        "x-wgms-partition": user.partition,
        origin: webOrigin,
        "content-type": "application/json",
        "idempotency-key": randomUUID(),
        ...extra,
      },
      body: JSON.stringify(body),
    });
    assert.equal(res.status, status, "Correction " + path + " got " + res.status);
    assert.match(res.headers.get("cache-control"), /no-store/);
    const json = await res.json();
    if (status !== 200) assert.deepEqual(Object.keys(json), ["error"]);
    return json;
  }
  const draft = {
    expectedVersion: gift.version,
    reason: "Private recount",
    amount: "14.50",
    currency: "USD",
  };
  for (const denied of [webViewer, webCollector, webOwnerB]) {
    await call(denied, 403);
    await call(denied, 403, draft);
  }
  await call(webOwnerA, 403, draft, "", { origin: "https://example.invalid" });
  await call(webOwnerA, 403, draft, "", { "x-wgms-partition": "stale" });
  await call(webOwnerA, 400, draft, "", { "idempotency-key": "invalid" });
  await call(webOwnerA, 400, undefined, "?actorId=" + randomUUID());
  await call(webOwnerA, 422, { ...draft, amount: "1.001" });
  await call(webOwnerA, 422, { ...draft, requestedBy: randomUUID() });
  const before = await call(webOwnerA);
  assert.equal(before.meta.canRequest, true);
  const key = { "idempotency-key": randomUUID() };
  const proposal = await call(webOwnerA, 200, draft, "", key);
  assert.deepEqual(await call(webOwnerA, 200, draft, "", key), proposal);
  await call(webOwnerA, 409, draft);
  const pending = await call(webOwnerA);
  async function pendingIds(user) {
    const response = await fetch(webOrigin + "/api/bff/gifts/" + evA + "/list", {
      headers: { cookie: user.cookie, "x-wgms-partition": user.partition },
    });
    assert.equal(response.status, 200);
    return (await response.json()).meta.pendingCorrectionGiftIds;
  }
  assert.deepEqual(await pendingIds(webReviewer), [gift.giftId]);
  assert.equal(await pendingIds(webViewer), undefined);
  assert.equal(pending.meta.canReview, false);
  assert.equal(pending.meta.canRequest, false);
  assert.equal(pending.data.effectiveRevisionId, before.data.effectiveRevisionId);
  assert.equal(pending.data.revisions[0].amount, draft.amount);
  assert.equal(pending.data.revisions[0].correction.reason, draft.reason);
  assert.equal((await call(webReviewer)).meta.canReview, true);
  const path = "/" + proposal.data.correctionId + "/decision";
  const decision = {
    expectedVersion: proposal.data.version,
    decision: "REJECT",
    reason: "Private review",
  };
  await call(webOwnerA, 403, decision, path);
  await call(webReviewer, 422, { ...decision, reason: " " }, path);
  await call(webReviewer, 409, { ...decision, expectedVersion: gift.version }, path);
  const replay = { "idempotency-key": randomUUID() };
  const rejected = await call(webReviewer, 200, decision, path, replay);
  assert.deepEqual(await call(webReviewer, 200, decision, path, replay), rejected);
  const after = await call(webOwnerA);
  assert.deepEqual(await pendingIds(webOwnerA), []);
  assert.equal(after.data.effectiveRevisionId, before.data.effectiveRevisionId);
  assert.equal(after.data.revisions[0].decisions[0].reason, decision.reason);
  assert.equal(after.meta.canRequest, true);
  assert.equal(
    (await call(webReviewer, 200, undefined, "?cursor=" + after.data.revisions[0].id)).data
      .revisions[0].id,
    before.data.effectiveRevisionId,
  );
  console.log(
    "PASS WG-S7-06 private history, permissions, independent rejection, conflict, cursor and idempotency",
  );
}
