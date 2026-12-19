import assert from "node:assert/strict";
import { randomUUID as uuid } from "node:crypto";
import { verifyAuditReplay } from "./verify-s7-07.mjs";

export async function verifyGiftHistory({ db, context, url, headers, token, cash, item, signIn }) {
  const { eventId, actorId } = context;
  const history = url + "/" + cash.id + "/history";
  const audit = url.slice(0, -"/gifts".length) + "/audit-logs";
  const query = async (path, authorization, status = 200) => {
    const response = await fetch(path, { headers: { authorization } });
    assert.equal(response.status, status, new URL(path).pathname);
    const body = await response.json();
    if (status === 200) assert.match(response.headers.get("cache-control"), /no-store/);
    else assert.equal(body.data, undefined);
    return body;
  };
  async function member(name) {
    const userId = uuid();
    const role = await db.user.role.findFirstOrThrow({ where: { scope: "EVENT", name } });
    await db.user.user.create({
      data: { id: userId, emailNormalized: userId + "@example.test", displayName: "Synthetic" },
    });
    const assignment = await db.user.eventAssignment.create({
      data: { eventId, userId, roleId: role.id },
    });
    return { auth: "Bearer " + (await signIn(userId)), assignment };
  }
  const { auth: owner } = await member("OWNER");
  const { auth: admin, assignment } = await member("EVENT_ADMIN");
  const { auth: viewer } = await member("VIEWER");
  for (const auth of [viewer, headers.authorization]) {
    await query(history, auth, 403);
    await query(audit, auth, 403);
  }
  const direct = await fetch(
    process.env.GIFT_SERVICE_ORIGIN + "/events/" + eventId + "/gifts/" + cash.id + "/history",
    { headers: { authorization: "Bearer " + token, "x-actor-id": actorId } },
  );
  assert.equal(direct.status, 403);
  await query(history.replace(eventId, uuid()), owner, 403);
  await query(history.replace(cash.id, uuid()), owner, 404);
  await query(history + "?guestId=" + uuid(), admin, 404);
  await query(history + "?limit=101", admin, 400);
  const { data } = await query(history, owner);
  assert.equal(data.giftId, cash.id);
  assert.deepEqual(
    data.revisions.map((r) => r.amount),
    ["8.10", "7.25", "5.00"],
  );
  const [proposal, base, original] = data.revisions;
  assert.equal(data.effectiveRevisionId, proposal.id);
  assert.equal(proposal.correction.baseRevisionId, base.id);
  assert.equal(proposal.correction.status, "APPROVED");
  assert.equal(proposal.correction.reason, "Private recount");
  assert.equal(proposal.correction.requestedBy, actorId);
  assert.equal(original.decisions[0].decision, "REQUEST_CORRECTION");
  assert.equal(original.decisions[0].reason, "Private correction note");
  assert.equal(base.decisions[0].decision, "VERIFY");
  assert.ok(Number.isFinite(Date.parse(proposal.decisions[0].decidedAt)));
  assert.ok(!JSON.stringify(data).includes('"notes"'));
  const first = await query(history + "?limit=1&guestId=" + data.guestId, admin);
  assert.equal(first.meta.nextCursor, proposal.id);
  const second = await query(history + "?cursor=" + first.meta.nextCursor, admin);
  assert.deepEqual(second.data.revisions, [base, original]);
  const other = (await query(url + "/" + item.id + "/history", admin)).data;
  assert.equal(other.revisions[0].correction.status, "REJECTED");
  assert.equal(other.revisions[0].decisions[0].reason, "Private decision note");
  assert.equal(other.effectiveRevisionId, other.revisions[1].id);
  await query(history + "?cursor=" + other.revisions[0].id, admin, 400);
  assert.deepEqual((await query(history + "?actorId=" + uuid(), admin)).data.revisions, []);
  const reviewer = proposal.decisions[0].reviewerId;
  const from = encodeURIComponent(proposal.decisions[0].decidedAt);
  const matches = await query(history + "?actorId=" + reviewer + "&from=" + from, admin);
  assert.equal(matches.data.revisions[0].id, proposal.id);
  assert.deepEqual((await query(history + "?to=" + original.createdAt, admin)).data.revisions, []);

  // Deliver the real persisted envelopes via Audit's private ingestion endpoint.
  const messages = await db.gift.outboxEvent.findMany({
    where: { eventIdScope: eventId, aggregateId: { in: [cash.id, item.id] } },
  });
  async function ingest(row) {
    const {
      eventId,
      eventType,
      schemaVersion,
      aggregateId,
      aggregateVersion,
      eventIdScope,
      occurredAt,
      correlationId,
      payloadJson,
    } = row;
    const res = await fetch(process.env.AUDIT_SERVICE_ORIGIN + "/internal/audit/events", {
      method: "POST",
      headers: { authorization: "Bearer " + token, "content-type": "application/json" },
      body: JSON.stringify({
        eventId,
        eventType,
        schemaVersion,
        aggregateId,
        aggregateVersion,
        eventIdScope,
        occurredAt,
        correlationId,
        payload: payloadJson,
      }),
    });
    assert.equal(res.status, 202);
  }
  await verifyAuditReplay(db.audit, messages, ingest);
  const approval = messages.find((r) => r.eventType === "gift.correction_approved");
  await ingest({ ...approval, eventId: uuid(), eventIdScope: uuid() });
  const scoped = audit + "?resourceType=Gift&resourceId=" + cash.id;
  const logs = await query(scoped, owner);
  assert.equal(logs.data.length, 6);
  assert.ok(logs.data.every((r) => r.eventId === eventId && r.resourceId === cash.id));
  assert.ok(!/Private|effectiveAmount|guestId/.test(JSON.stringify(logs)));
  const result = await query(
    scoped + "&action=gift.correction_approved&actorId=" + reviewer + "&from=" + from,
    admin,
  );
  assert.equal(result.data.length, 1);
  assert.equal(result.data[0].correlationId, approval.correlationId);
  assert.equal(result.data[0].safeChangeJson.decisionId, proposal.correction.decisionId);
  await query(scoped + "&from=" + from + "&to=" + from, owner, 400);
  // Gateway rejects conflicting event scope before Audit validates query fields.
  await query(audit + "?eventId=" + uuid(), owner, 403);
  await query(audit + "?eventId=" + eventId, owner, 400);
  const summary = url.slice(0, -"/gifts".length) + "/reports/summary";
  if (db.reporting) {
    const { verifySummary } = await import("./verify-s8-02.mjs");
    const exporter = await member("EVENT_ADMIN");
    await verifySummary({
      db,
      eventId,
      summary,
      admin: exporter.auth,
      assignment: exporter.assignment,
      query,
      owner,
      collector: headers.authorization,
      cash,
    });
  }
  await db.user.eventAssignment.update({
    where: { id: assignment.id },
    data: { status: "REVOKED", revokedAt: new Date() },
  });
  await query(history, admin, 403);
  await query(audit, admin, 403);
  if (db.reporting) await query(summary, admin, 403);
  console.log(
    "PASS WG-S7-03 private history, pagination, scoped audit, redaction, role access and revocation",
  );
}
