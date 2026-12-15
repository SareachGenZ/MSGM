import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

export async function verifyVerificationWeb({
  webReviewer,
  webOrigin,
  webOwnerA,
  webOwnerB,
  webViewer,
  webCollector,
  evA,
}) {
  const unauth = await fetch(webOrigin + "/events/" + evA + "/verification", {
    redirect: "manual",
  });
  assert.ok([303, 307, 308].includes(unauth.status));

  const headers = (user) => ({
    cookie: user.cookie,
    "x-wgms-partition": user.partition,
    origin: webOrigin,
    "content-type": "application/json",
  });
  const base = webOrigin + "/api/bff/verification/" + evA + "/";

  async function readQueue(query = "", status = 200, user = webOwnerA, extra = {}) {
    const res = await fetch(base + "queue" + query, {
      headers: { ...headers(user), ...extra },
    });
    assert.equal(res.status, status, "GET queue" + query + " got " + res.status);
    assert.match(res.headers.get("cache-control"), /no-store/);
    return res.json();
  }

  async function decide(
    giftId,
    body,
    status = 200,
    user = webOwnerA,
    key = randomUUID(),
    extra = {},
  ) {
    const reqHeaders = { ...headers(user), ...extra };
    if (key !== null) reqHeaders["idempotency-key"] = key;
    const res = await fetch(base + "gifts/" + giftId + "/decisions", {
      method: "POST",
      headers: reqHeaders,
      body: JSON.stringify(body),
    });
    assert.equal(res.status, status, "POST decisions got " + res.status);
    assert.match(res.headers.get("cache-control"), /no-store/);
    return res.json();
  }

  await readQueue("", 403, webOwnerB);
  await readQueue("", 403, webViewer);
  await readQueue("", 403, webCollector);
  await readQueue("", 409, webOwnerA, { "x-wgms-partition": "stale" });
  await readQueue("?cursor=not-a-uuid", 400, webOwnerA);

  const initial = await readQueue();
  assert.ok(initial.data.length >= 3);
  const cashUsd = initial.data.find((g) => g.type === "CASH" && g.currency === "USD");
  const cashKhr = initial.data.find((g) => g.type === "CASH" && g.currency === "KHR");
  const physical = initial.data.find((g) => g.type === "PHYSICAL");
  assert.ok(cashUsd && cashKhr && physical);

  const verifyBody = { expectedVersion: cashUsd.version, decision: "VERIFY", reason: null };
  await decide(cashUsd.id, verifyBody, 403, webOwnerA, randomUUID(), {
    origin: "https://example.invalid",
  });
  await decide(cashUsd.id, verifyBody, 403, webOwnerA, randomUUID(), {
    "x-wgms-partition": "stale",
  });
  await decide(cashUsd.id, verifyBody, 400, webOwnerA, null);
  await decide(
    cashUsd.id,
    { expectedVersion: cashUsd.version, decision: "REJECT", reason: " " },
    422,
  );
  await decide(cashUsd.id, verifyBody, 403, webViewer);
  await decide(cashUsd.id, verifyBody, 403, webCollector);

  const retryKey = randomUUID();
  const verified = await decide(cashUsd.id, verifyBody, 200, webOwnerA, retryKey);
  assert.equal(verified.data.status, "VERIFIED");
  assert.equal(verified.data.version, cashUsd.version + 1);
  assert.deepEqual(await decide(cashUsd.id, verifyBody, 200, webOwnerA, retryKey), verified);
  await decide(cashUsd.id, verifyBody, 409, webOwnerA, randomUUID());

  const correction = await decide(cashKhr.id, {
    expectedVersion: cashKhr.version,
    decision: "REQUEST_CORRECTION",
    reason: "Confirm denomination with guest",
  });
  assert.equal(correction.data.status, "REQUIRES_CORRECTION");
  assert.equal(correction.data.version, cashKhr.version + 1);

  const after = await readQueue();
  assert.equal(
    after.data.some((g) => g.id === cashUsd.id || g.id === cashKhr.id),
    false,
  );
  assert.equal(
    after.data.some((g) => g.id === physical.id),
    true,
  );

  const { verifyCorrections } = await import("./verify-s7-06.mjs");
  await verifyCorrections({
    webOrigin,
    evA,
    webOwnerA,
    webReviewer,
    webViewer,
    webCollector,
    webOwnerB,
    gift: verified.data,
  });
  if (process.env.WGMS_TEST_CHROME) {
    const { checkVerificationPage } = await import("./verify-s6-06-browser.mjs");
    await checkVerificationPage(
      webOrigin,
      evA,
      webOwnerA.cookie,
      physical.reference,
      cashUsd.id,
      webReviewer.cookie,
    );
  }

  console.log(
    "PASS WG-S6-06 verification UI API, permissions, idempotent retry, 409 conflict and queue update",
  );
}
