import assert from "node:assert/strict";

// Exercise first-delivery races and late retries against the real Audit endpoint.
export async function verifyAuditReplay(audit, messages, ingest) {
  const decisions = messages.filter((row) =>
    ["gift.correction_approved", "gift.correction_rejected"].includes(row.eventType),
  );
  assert.deepEqual(decisions.map((row) => row.eventType).sort(), [
    "gift.correction_approved",
    "gift.correction_rejected",
  ]);
  // Deliver decisions before their proposals, then replay the complete stream.
  for (const row of decisions) {
    await Promise.all([ingest(row), ingest(row), ingest(row)]);
  }
  for (const row of messages) await ingest(row);

  for (const row of decisions) {
    const where = { sourceEventId: row.eventId };
    const entries = await audit.auditEntry.findMany({ where });
    assert.equal(entries.length, 1);
    const [entry] = entries;
    assert.equal(entry.eventId, row.eventIdScope);
    assert.equal(entry.resourceId, row.aggregateId);
    assert.equal(entry.action, row.eventType);
    assert.equal(entry.correlationId, row.correlationId);
    assert.equal(entry.safeChangeJson.decisionId, row.payloadJson.safeChangeJson.decisionId);
    assert.equal(
      await audit.inboxEvent.count({ where: { consumer: "audit-service", eventId: row.eventId } }),
      1,
    );
    await ingest(row);
    assert.deepEqual(await audit.auditEntry.findMany({ where }), entries);
  }
  const [grants] = await audit.$queryRaw`
    SELECT has_any_column_privilege(current_user, '"AuditEntry"', 'UPDATE') AS editable,
           has_table_privilege(current_user, '"AuditEntry"', 'DELETE') AS removable
  `;
  assert.deepEqual(grants, { editable: false, removable: false });
  console.log("PASS WG-S7-07 concurrent and delayed correction replay, append-only audit");
}
