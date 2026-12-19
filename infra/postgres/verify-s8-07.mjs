import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PrismaClient as Reporting } from "../../apps/reporting-service/generated/prisma/index.js";

// In the disposable signed-in fixture Chrome approves the USD correction and
// verifies the vase. Without Chrome the original USD amount remains effective.
export async function verifyMixedCash({
  webOrigin,
  evA,
  guestId,
  webOwnerA,
  webCollector,
  replay,
}) {
  async function request(path, user, body, status = 200) {
    const response = await fetch(webOrigin + "/api/bff/" + path, {
      method: body ? "POST" : "GET",
      headers: {
        cookie: user.cookie,
        "x-wgms-partition": user.partition,
        origin: webOrigin,
        "content-type": "application/json",
        "idempotency-key": randomUUID(),
      },
      body: JSON.stringify(body),
    });
    assert.equal(response.status, status, path);
    return (await response.json()).data;
  }
  const desks = await request("collection/" + evA + "/list", webOwnerA);
  const desk = desks.find((d) => d.name === "Welcome desk");
  assert.equal(desk.status, "OPEN");
  const submit = (currency, amount) =>
    request(
      "gifts/" + evA + "/list",
      webCollector,
      {
        sessionId: desk.id,
        guestId,
        type: "CASH",
        currency,
        amount,
        collectedAt: new Date().toISOString(),
      },
      201,
    );
  const cash = await submit("KHR", "41200");
  await submit("USD", "99.99");
  await request("verification/" + evA + "/gifts/" + cash.id + "/decisions", webOwnerA, {
    expectedVersion: cash.version,
    decision: "VERIFY",
    reason: null,
  });
  const summary = () => request("reports/" + evA + "/summary", webOwnerA);
  assert.equal((await summary()).freshness.status, "STALE");
  await replay(evA);
  await replay(evA);
  const report = await summary();
  const expected = { USD: process.env.WGMS_TEST_CHROME ? "23.50" : "12.50", KHR: "41200" };
  assert.equal(report.freshness.status, "UNCONFIRMED");
  assert.deepEqual(report.verifiedCash, expected);
  assert.ok(report.rows.some((r) => r.type === "PHYSICAL" && r.estimateAmount === "100.00"));
  assert.ok(
    report.rows.some(
      (r) => r.status === "PENDING" && r.type === "CASH" && r.verifiedAmount === null,
    ),
  );
  for (const [currency, amount] of Object.entries(expected)) {
    const filtered = await request(
      "reports/" + evA + "/summary?status=VERIFIED&type=CASH&currency=" + currency,
      webOwnerA,
    );
    assert.equal(filtered.rows.length, 1);
    assert.equal(filtered.rows[0].count, 1);
    assert.equal(filtered.rows[0].verifiedAmount, amount);
    assert.deepEqual(filtered.verifiedCash, { USD: "0.00", KHR: "0", [currency]: amount });
  }
  return expected;
}

export async function verifySnapshot(jobId, report) {
  const db = new Reporting({ datasourceUrl: process.env.WGMS_TEST_REPORTING_URL });
  try {
    const { totalsJson: snapshot } = await db.reportSnapshot.findUniqueOrThrow({
      where: { jobId },
    });
    assert.equal(snapshot.eventId, report.eventId);
    assert.equal(snapshot.freshness.status, "RECONCILED");
    assert.equal(snapshot.reconciliation.totals.length, 2);
    for (const total of snapshot.reconciliation.totals) {
      assert.ok(total.matches);
      assert.equal(total.verifiedCount, 1);
      assert.equal(total.verifiedTotal, report.verifiedCash[total.currency]);
    }
    assert.deepEqual(snapshot.rows, report.rows);
    assert.deepEqual(snapshot.verifiedCash, report.verifiedCash);
    console.log(
      "PASS WG-S8-07 mixed verified cash, delayed replay, authority and filtered export parity",
    );
  } finally {
    await db.$disconnect();
  }
}
