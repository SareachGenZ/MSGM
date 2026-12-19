import assert from "node:assert/strict";
import { randomUUID as uuid } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

export async function verifyExports({ db, eventId, summary, owner, collector, admin, assignment }) {
  const base = summary.replace(/summary$/, "exports");
  const post = (
    format,
    key = uuid(),
    authorization = owner,
    filters = { status: "VERIFIED", type: "CASH" },
  ) =>
    fetch(base, {
      method: "POST",
      headers: { authorization, "content-type": "application/json", "idempotency-key": key },
      body: JSON.stringify({ format, reportType: "SUMMARY", timezone: "Asia/Phnom_Penh", filters }),
    });
  const get = (id, authorization = owner) => fetch(base + "/" + id, { headers: { authorization } });
  const download = (id, authorization = owner, path = base) =>
    fetch(path + "/" + id + "/download", { method: "POST", headers: { authorization } });
  const wait = async (id, auth = owner) => {
    for (let i = 0; i < 100; i++) {
      const res = await get(id, auth);
      assert.equal(res.status, 200);
      const { data } = await res.json();
      if (!["QUEUED", "RUNNING"].includes(data.status)) return data;
      await delay(150);
    }
    assert.fail("Export job timed out");
  };
  assert.equal((await post("CSV", uuid(), collector)).status, 403);
  assert.equal((await post("CSV", uuid(), owner, { limit: "1" })).status, 422);
  const key = uuid();
  const [a, b] = await Promise.all([post("CSV", key), post("CSV", key)]);
  assert.equal(a.status, 202);
  assert.equal(b.status, 202);
  const id = (await a.json()).data.jobId;
  assert.equal((await b.json()).data.jobId, id);
  assert.equal((await post("PDF", key)).status, 409);
  assert.equal((await get(id, admin)).status, 404);
  assert.equal((await download(id, owner, base.replace(eventId, uuid()))).status, 403);
  for (const format of ["CSV", "PDF", "XLSX"]) {
    const jobId = format === "CSV" ? id : (await (await post(format)).json()).data.jobId;
    const info = await wait(jobId);
    assert.equal(info.status, "SUCCEEDED", info.errorCode ?? format);
    assert.equal(Date.parse(info.expiresAt) - Date.parse(info.snapshotAt), 7 * 86400000);
    const response = await download(jobId);
    assert.equal(response.status, 200);
    assert.match(response.headers.get("cache-control"), /no-store/);
    const bytes = Buffer.from(await response.arrayBuffer());
    assert.ok(bytes.toString().includes("8.10"));
    assert.ok(!bytes.toString().includes("50000"));
    if (format === "PDF") assert.ok(bytes.toString().startsWith("%PDF-"));
    if (format === "XLSX") assert.equal(bytes.readUInt32LE(), 0x04034b50);
    const snapshot = await db.reporting.reportSnapshot.findUniqueOrThrow({ where: { jobId } });
    assert.equal(snapshot.totalsJson.rows.length, 1);
    assert.equal(snapshot.totalsJson.rows[0].verifiedAmount, "8.10");
    assert.equal(await db.reporting.outboxEvent.count({ where: { aggregateId: jobId } }), 2);
  }
  const delegated = (await (await post("CSV", uuid(), admin)).json()).data.jobId;
  assert.equal((await wait(delegated, admin)).status, "SUCCEEDED");
  await db.user.eventAssignment.update({
    where: { id: assignment.id },
    data: { status: "REVOKED", revokedAt: new Date() },
  });
  assert.equal((await download(delegated, admin)).status, 403);
  const [rights] = await db.reporting.$queryRaw`
    SELECT has_any_column_privilege(current_user, '"ReportSnapshot"', 'UPDATE') AS editable,
           has_table_privilege(current_user, '"ReportSnapshot"', 'DELETE') AS removable
  `;
  assert.deepEqual(rights, { editable: false, removable: false });
  // Simulate two interrupted workers after their leases expire. Authorization
  // must be checked again even though the requests were originally valid.
  const interrupted = async (originalId) => {
    const original = await db.reporting.reportJob.findUniqueOrThrow({ where: { id: originalId } });
    return db.reporting.reportJob.create({
      data: {
        eventId,
        requestedBy: original.requestedBy,
        format: original.format,
        timezone: original.timezone,
        key: uuid(),
        requestHash: original.requestHash,
        filtersJson: original.filtersJson,
        correlationId: uuid(),
        status: "RUNNING",
        leaseId: uuid(),
        leaseUntil: new Date(0),
      },
    });
  };
  const revoked = await interrupted(delegated);
  for (let i = 0; i < 100; i++) {
    const job = await db.reporting.reportJob.findUniqueOrThrow({ where: { id: revoked.id } });
    if (job.status === "FAILED") break;
    await delay(150);
  }
  const recovered = await interrupted(id);
  assert.equal((await wait(recovered.id)).status, "SUCCEEDED");
  const denied = await db.reporting.reportJob.findUniqueOrThrow({
    where: { id: revoked.id },
    include: { artifact: true },
  });
  assert.equal(denied.errorCode, "ACCESS_REVOKED");
  assert.equal(denied.artifact, null);
  await db.reporting.reportJob.update({ where: { id }, data: { expiresAt: new Date(0) } });
  assert.equal((await download(id)).status, 404);
  assert.equal((await wait(id)).status, "EXPIRED");
  // Break only a noncash version. Verified cash still matches the authority.
  const physical = await db.reporting.giftProjection.findFirstOrThrow({
    where: { eventId, type: "PHYSICAL" },
  });
  const where = { giftId: physical.giftId };
  await db.reporting.giftProjection.update({ where, data: { aggregateVersion: { increment: 1 } } });
  const failed = await wait((await (await post("CSV")).json()).data.jobId);
  assert.equal(failed.errorCode, "STALE_REPORT");
  assert.equal((await download(failed.jobId)).status, 404);
  assert.equal(await db.reporting.exportArtifact.count({ where: { jobId: id } }), 0);
  await db.reporting.giftProjection.update({
    where,
    data: { aggregateVersion: physical.aggregateVersion },
  });
  console.log(
    "PASS WG-S8-03 authorized CSV/PDF/XLSX jobs, immutable snapshots, scope, expiry, AT-13 and stale rejection",
  );
}
