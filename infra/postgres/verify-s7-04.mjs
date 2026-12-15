import assert from "node:assert/strict";
import { randomUUID as uuid } from "node:crypto";

// The live fixture has an unverified USD gift and two physical gifts in addition
// to one verified cash gift. Run the same read on each side of correction review.
export async function verifyReconciliation({ eventId, actorId, reviewer, credential }) {
  const path =
    process.env.GIFT_SERVICE_ORIGIN + "/internal/events/" + eventId + "/gifts/reconciliation";
  const authorized = credential(reviewer);
  for (const [url, headers, status] of [
    [path, {}, 401],
    [path, { authorization: authorized.authorization }, 401],
    [path, credential(actorId), 403],
    [path.replace(eventId, uuid()), authorized, 403],
    [path + "?eventId=" + uuid(), authorized, 400],
  ]) {
    const res = await fetch(url, { headers });
    assert.equal(res.status, status);
    assert.equal((await res.json()).data, undefined);
  }
  return async (expected) => {
    const correlationId = uuid();
    const response = await fetch(path, {
      headers: { ...authorized, "x-correlation-id": correlationId },
    });
    assert.equal(response.status, 200);
    assert.match(response.headers.get("cache-control"), /no-store/);
    const result = await response.json();
    assert.equal(result.correlationId, correlationId);
    assert.ok(Number.isFinite(Date.parse(result.data.snapshotAt)));
    assert.deepEqual(result.data, {
      eventId,
      snapshotAt: result.data.snapshotAt,
      totals: [
        { currency: "KHR", verifiedCount: 0, verifiedTotal: "0" },
        { currency: "USD", verifiedCount: 1, verifiedTotal: expected },
      ],
    });
  };
}
