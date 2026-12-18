import assert from "node:assert/strict";
import { randomUUID as uuid } from "node:crypto";
import { applyProjection, routingKeys } from "../../apps/reporting-service/dist/projections.js";
import { buildOutboxWireEnvelope } from "../../packages/observability/dist/index.js";

export async function verifySummary({
  db,
  eventId,
  summary,
  query,
  owner,
  collector,
  cash,
  admin,
  assignment,
}) {
  const read = async (suffix = "") => (await query(summary + suffix, owner)).data;
  await query(summary, collector, 403);
  await query(summary.replace(eventId, uuid()), owner, 403);
  await query(summary + "?from=2026-02-30", owner, 400);
  await query(summary + "?from=2026-02-02&to=2026-02-01", owner, 400);
  await query(summary + "?actorId=" + uuid(), owner, 400);
  assert.equal((await read()).freshness.status, "STALE");
  const events = await db.gift.outboxEvent.findMany({
    where: { eventIdScope: eventId, eventType: { in: routingKeys } },
    orderBy: { aggregateVersion: "desc" },
  });
  for (const row of events) await applyProjection(db.reporting, buildOutboxWireEnvelope(row));
  const dashboard = summary.replace("/reports/summary", "/dashboard");
  const { verifyDashboard } = await import("./verify-s8-05.mjs");
  await verifyDashboard({ db, dashboard, query, owner, admin, collector, eventId });
  const result = await read();
  assert.equal(result.freshness.status, "UNCONFIRMED");
  assert.ok(result.freshness.lastGiftAppliedAt);
  assert.equal(result.reconciliation.totals.length, 2);
  assert.ok(result.reconciliation.totals.every((t) => t.matches));
  assert.equal(result.rows.find((r) => r.verifiedAmount !== null).verifiedAmount, "8.10");
  assert.ok(
    result.rows.some(
      (r) => r.estimateAmount === "50000" && r.currency === "KHR" && r.verifiedAmount === null,
    ),
  );
  assert.ok(result.rows.some((r) => r.unknownEstimates === 1));
  assert.ok(result.rows.some((r) => r.status === "PENDING" && r.verifiedAmount === null));
  const gift = await db.reporting.giftProjection.findUniqueOrThrow({ where: { giftId: cash.id } });
  const category = await db.guest.guestCategory.create({
    data: { eventId, name: "Family", normalizedName: "family" },
  });
  await db.guest.guest.update({ where: { id: gift.guestId }, data: { categoryId: category.id } });
  const grouped = await read(
    "?groupBy=guestCategory&guestCategoryId=" + category.id + "&collectorId=" + gift.collectorId,
  );
  assert.ok(grouped.rows.some((r) => r.dimension === category.id && r.verifiedAmount === "8.10"));
  const { rows } = await read("?groupBy=date&type=CASH&status=VERIFIED");
  assert.equal(rows.length, 1);
  const date = rows[0].dimension;
  assert.equal((await read("?from=" + date + "&to=" + date + "&currency=USD")).verifiedCount, 1);
  const empty = await read("?collectorId=" + uuid());
  assert.deepEqual(empty.rows, []);
  assert.deepEqual(empty.verifiedCash, { USD: "0.00", KHR: "0" });
  assert.ok(empty.reconciliation.totals.every((t) => t.matches));
  const item = await db.reporting.giftProjection.findFirstOrThrow({
    where: { eventId, categoryId: { not: null } },
  });
  assert.ok((await read("?categoryId=" + item.categoryId)).rows.length);
  const page = await read("?limit=1");
  assert.equal(page.nextOffset, 1);
  assert.deepEqual((await read("?limit=1&offset=1")).rows, [result.rows[1]]);
  assert.equal((await read("?offset=999")).verifiedCount, result.verifiedCount);
  const { verifyExports } = await import("./verify-s8-03.mjs");
  await verifyExports({ db, eventId, summary, owner, collector, admin, assignment });
  // Isolate the midnight boundary in the disposable projection. A foreign
  // wedding with the same collector and date must never affect either total.
  const collectorId = uuid();
  const boundary = { ...gift, collectorId, currency: "KHR", effectiveAmount: "4201" };
  await db.reporting.giftProjection.createMany({
    data: [
      { ...boundary, giftId: uuid(), collectedAt: new Date("2026-01-01T16:59:59Z") },
      { ...boundary, giftId: uuid(), collectedAt: new Date("2026-01-01T17:00:00Z") },
      {
        ...boundary,
        giftId: uuid(),
        eventId: uuid(),
        collectedAt: new Date("2026-01-01T17:00:00Z"),
      },
    ],
  });
  await query(dashboard, admin, 403);
  const scoped = (await query(dashboard + "?from=2026-01-02&to=2026-01-02", owner)).data.gifts;
  assert.equal(scoped.records, 1);
  assert.deepEqual(scoped.verifiedCash, { USD: "0.00", KHR: "4201" });
  assert.deepEqual(scoped.trend[0].verifiedCash, scoped.verifiedCash);
  const midnight = await read(
    "?groupBy=date&from=2026-01-02&to=2026-01-02&collectorId=" + collectorId,
  );
  assert.equal(midnight.timezone, "Asia/Phnom_Penh");
  assert.equal(midnight.rows.length, 1);
  assert.equal(midnight.rows[0].dimension, "2026-01-02");
  assert.equal(midnight.rows[0].verifiedAmount, "4201");
  assert.deepEqual(midnight.verifiedCash, { USD: "0.00", KHR: "4201" });
  assert.equal(midnight.freshness.status, "STALE");
  assert.equal(
    midnight.reconciliation.totals.find((t) => t.currency === "KHR").projectedTotal,
    "8402",
  );
  console.log(
    "PASS WG-S8-02 authorized summary, stale detection, correction, estimates, filters and pagination",
  );
}
