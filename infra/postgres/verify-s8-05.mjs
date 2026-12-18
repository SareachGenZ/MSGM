import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { DashboardController } from "../../apps/reporting-service/dist/dashboard.controller.js";

export async function verifyDashboard({ db, dashboard, query, owner, admin, collector, eventId }) {
  const { data } = await query(dashboard, owner);
  await query(dashboard, admin);
  await query(dashboard, collector, 403);
  await query(dashboard.replace(eventId, randomUUID()), owner, 403);
  await query(dashboard + "?eventId=" + randomUUID(), owner, 403);
  await query(dashboard + "?from=2026-02-29", owner, 400);
  await query(dashboard + "?from=2026-02-02&to=2026-02-01", owner, 400);
  await query(dashboard + "?actorId=" + randomUUID(), owner, 400);
  assert.equal(data.eventId, eventId);
  const profiles = await db.guest.guest.findMany({ where: { eventId, archivedAt: null } });
  assert.ok(profiles.length);
  assert.deepEqual(data.guests, {
    eventId,
    registered: profiles.length,
    confirmed: profiles.filter((g) => g.expectedAttendanceStatus === "ACCEPTED").length,
    pendingRsvps: profiles.filter((g) => g.expectedAttendanceStatus === "PENDING").length,
  });
  const { gifts } = data;
  const projected = await db.reporting.giftProjection.findMany({ where: { eventId } });
  assert.equal(gifts.records, projected.length);
  assert.equal(gifts.physical, projected.filter((g) => g.type === "PHYSICAL").length);
  assert.equal(gifts.awaitingVerification, projected.filter((g) => g.status === "PENDING").length);
  assert.ok(gifts.awaitingVerification);
  assert.deepEqual(gifts.verifiedCash, { USD: "8.10", KHR: "0" });
  assert.equal(
    gifts.trend.reduce((n, row) => n + row.records, 0),
    gifts.records,
  );
  assert.equal(gifts.recentCollections.length, Math.min(5, gifts.records));
  assert.ok(gifts.recentActivity.length);
  assert.equal(gifts.freshness.lastGiftAppliedAt, gifts.recentActivity[0].appliedAt);
  assert.doesNotMatch(JSON.stringify(data), /guestId|collectorId|estimateAmount|effectiveAmount/);
  const empty = (await query(dashboard + "?to=1900-01-01", owner)).data;
  assert.deepEqual(empty.guests, data.guests);
  assert.equal(empty.gifts.records, 0);
  assert.deepEqual(empty.gifts.trend, []);
  assert.deepEqual(empty.gifts.verifiedCash, { USD: "0.00", KHR: "0" });

  // Exercise narrower grants than today's seeded roles against the same projection.
  const permissions = ["dashboard.read", "gifts.read"];
  const reader = {
    authorize: async () => ({
      eventId,
      permissions,
      read: async (_, path) => {
        assert.equal(path, "/gift-state");
        return { timezone: data.timezone, status: data.status };
      },
    }),
  };
  const controller = new DashboardController(reader, { get: () => db.reporting }, {});
  const restricted = (await controller.dashboard(eventId, {}, {})).data;
  assert.equal(restricted.gifts.records, gifts.records);
  assert.doesNotMatch(JSON.stringify(restricted), /verifiedCash|USD|KHR|guests/);
  permissions.pop();
  const minimal = (await controller.dashboard(eventId, {}, {})).data;
  assert.deepEqual(Object.keys(minimal).sort(), ["checkedAt", "eventId", "filters", "timezone"]);
  console.log("PASS WG-S8-05 dashboard scope, counts, trends, field omission and empty dates");
}
