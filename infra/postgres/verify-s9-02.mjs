import assert from "node:assert/strict";
import { randomUUID as uuid } from "node:crypto";

export async function verifyRsvp({
  api,
  tok,
  base,
  other,
  guestId,
  ctx,
  write,
  service,
  cancelled,
}) {
  const { eventId, actorId } = ctx;
  const { id, reference } = await write("", { guestId }, 201);
  const sibling = await write("", { guestId }, 201);
  const path = base + "/" + id + "/rsvp";
  const put = (body, key = uuid(), user = tok.ownerA, url = path) =>
    api(user, "PUT", url, body, { "idempotency-key": key });
  const read = async (url = path) => {
    const res = await api(tok.ownerA, "GET", url);
    assert.equal(res.status, 200, url);
    assert.match(res.headers.get("cache-control"), /no-store/);
    return res.json;
  };
  const draft = {
    expectedVersion: 0,
    response: "ATTENDING",
    companionCount: 2,
    notes: "Private seating note",
  };
  for (const user of [tok.collector, tok.viewer, tok.platformAdminOnly, tok.ownerB]) {
    assert.equal((await api(user, "GET", path)).status, 403);
    assert.equal((await api(user, "GET", path + "/history")).status, 403);
    assert.equal((await put(draft, uuid(), user)).status, 403);
  }
  assert.equal((await put(draft, uuid(), tok.ownerB, path.replace(eventId, other))).status, 404);
  assert.equal(
    (await put(draft, uuid(), tok.ownerA, base + "/" + cancelled + "/rsvp")).status,
    409,
  );
  assert.equal((await read()).data.response, "PENDING");
  assert.equal((await read(path + "/history")).data.length, 0);
  for (const invalid of [
    { companionCount: -1 },
    { response: "NOT_ATTENDING" },
    { response: "PENDING" },
    { actorId },
  ]) {
    assert.equal((await put({ ...draft, ...invalid })).status, 422);
  }
  const key = uuid();
  const [first, replay] = await Promise.all([put(draft, key), put(draft, key)]);
  assert.equal(first.status, 200);
  assert.equal(replay.status, 200);
  assert.deepEqual(first.json.data, replay.json.data);
  assert.equal((await put({ ...draft, companionCount: 1 }, key)).status, 409);
  assert.equal((await put(draft, key, tok.ownerA, base + "/" + sibling.id + "/rsvp")).status, 409);
  const accepted = (await read()).data;
  assert.equal(accepted.attendeeCount, 3);
  assert.equal(accepted.label, "Accepted");
  assert.equal(accepted.notes, draft.notes);

  // D11: the QR payload identifies an invitation but confers no staff access.
  async function assertNoGuestAccess(token, expectedVersion) {
    const attempts = [
      await api(token, "GET", path),
      await api(token, "GET", path + "/history"),
      await put({ expectedVersion, response: "NOT_ATTENDING", companionCount: 0 }, uuid(), token),
    ];
    for (const result of attempts) {
      assert.equal(result.status, 401);
      assert.equal(result.json.error.code, "UNAUTHENTICATED");
      assert.equal(result.json.data, undefined);
      for (const privateValue of [draft.notes, reference, guestId, sibling.id]) {
        assert.ok(!result.text.includes(privateValue), "Private invitation data in denial");
      }
    }
  }
  await assertNoGuestAccess(null, accepted.version);
  await assertNoGuestAccess(reference, accepted.version);
  assert.deepEqual((await read()).data, accepted);
  assert.equal((await read(base + "/" + sibling.id + "/rsvp")).data.version, 0);
  assert.deepEqual(
    (await read(base + "?rsvp=PENDING")).data.map((i) => i.id),
    [sibling.id],
  );
  const report = (await read(base + "?rsvp=ATTENDING")).data;
  assert.equal(report.length, 1);
  assert.equal(report[0].rsvp.attendeeCount, 3);
  assert.ok(!JSON.stringify(report).includes(draft.notes));
  assert.ok(!(await read(base)).data.some((i) => "rsvp" in i));
  await write("/" + id + "/send", { expectedVersion: 1, channel: "EMAIL" }, 200);
  const delivery = (await service.one(eventId, id)).deliveries[0];
  await service.recordDelivery(ctx, id, delivery.id, "FAILED");
  assert.deepEqual((await read()).data, accepted);
  const maybe = { expectedVersion: 1, response: "MAYBE", companionCount: 1 };
  const race = await Promise.all([put(maybe), put({ ...maybe, companionCount: 2 })]);
  assert.deepEqual(race.map((r) => r.status).sort(), [200, 409]);
  assert.equal((await read()).data.attendeeCount, 0);
  const decline = { expectedVersion: 2, response: "NOT_ATTENDING", companionCount: 0 };
  assert.equal((await put(decline)).status, 200);
  assert.deepEqual((await put(draft, key)).json.data, first.json.data);
  const latest = (await read()).data;
  assert.equal(latest.label, "Declined");
  assert.equal(latest.version, 3);
  assert.equal(latest.notes, null);
  assert.equal((await service.one(eventId, id)).deliverySummaryStatus, "FAILED");
  const history = (await read(path + "/history")).data;
  assert.deepEqual(
    history.map((h) => h.response),
    ["NOT_ATTENDING", "MAYBE", "ATTENDING"],
  );
  assert.ok(
    history.every((h) => h.actorType === "STAFF" && h.actorId === actorId && !("key" in h)),
  );
  assert.deepEqual((await read(path + "/history?after=" + history[0].id)).data, history.slice(1));
  const db = service.db;
  const row = await db.rsvp.findUniqueOrThrow({ where: { invitationId: id } });
  const events = await db.outboxEvent.findMany({
    where: { aggregateId: row.id },
    orderBy: { aggregateVersion: "asc" },
  });
  assert.deepEqual(
    events.map((e) => e.aggregateVersion),
    [1, 2, 3],
  );
  assert.ok(
    events.every(
      (e) =>
        e.eventType === "rsvp.submitted" &&
        e.eventIdScope === eventId &&
        e.payloadJson.actorId === actorId,
    ),
  );
  assert.ok(!JSON.stringify(events).includes(draft.notes));
  if (process.env.WGMS_TEST_BROKER_URL) {
    const auditPath = "/events/" + eventId + "/audit-logs?resourceType=RSVP&resourceId=" + row.id;
    let entries = [];
    for (let n = 0; n < 40; n++) {
      entries = (await read(auditPath)).data;
      if (entries.length >= 3) break;
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    assert.equal(entries.length, 3);
    assert.ok(entries.every((e) => e.action === "rsvp.submitted" && e.actorId === actorId));
    assert.deepEqual(entries.map((e) => e.safeChangeJson.version).sort(), [1, 2, 3]);
    assert.ok(!JSON.stringify(entries).includes(draft.notes));
    console.log("PASS WG-S9-02 RabbitMQ to event-scoped Audit, one entry per response");
  }
  const [rights] =
    await db.$queryRaw`SELECT has_table_privilege('"RsvpHistory"', 'UPDATE') AS editable, has_table_privilege('"RsvpHistory"', 'DELETE') AS removable`;
  assert.deepEqual(rights, { editable: false, removable: false });
  await write("/" + id + "/cancel", { expectedVersion: 3 }, 200);
  await assertNoGuestAccess(reference, latest.version);
  console.log(
    "PASS WG-S9-03 staff routes deny anonymous requests and both active and cancelled QR references",
  );
  assert.equal((await put({ ...draft, expectedVersion: 3 })).status, 409);
  assert.deepEqual((await read(path + "/history")).data, history);
  console.log(
    "PASS WG-S9-02 staff RSVP, scope, counts, pending, concurrency, immutable history, audit and delivery independence",
  );
}
