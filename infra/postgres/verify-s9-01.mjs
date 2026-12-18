import assert from "node:assert/strict";
import { randomUUID as uuid } from "node:crypto";
import { Invitations } from "../../apps/invitation-service/dist/invitations.js";

export async function verifyInvitations({
  api,
  tok,
  eventId,
  other,
  guestId,
  foreign,
  actorId,
  origin,
  url,
}) {
  const base = "/events/" + eventId + "/invitations";
  const service = new Invitations({ DATABASE_URL: url });
  const ctx = { eventId, actorId, correlationId: uuid() };
  const write = async (path, body, status, key = uuid(), method = "POST") => {
    const res = await api(tok.ownerA, method, base + path, body, { "idempotency-key": key });
    assert.equal(res.status, status, path + " " + res.status);
    return res.json.data;
  };
  try {
    assert.equal((await fetch(origin + base)).status, 401);
    for (const user of [tok.ownerB, tok.collector, tok.viewer, tok.platformAdminOnly])
      assert.equal((await api(user, "GET", base)).status, 403);
    await write("", { guestId: foreign }, 404);
    await write("", { guestId, status: "SENT" }, 400);
    await write("", { guestId, expiresAt: "2020-01-01T00:00:00.000Z" }, 422);
    const key = uuid();
    const pair = await Promise.all([
      write("", { guestId }, 201, key),
      write("", { guestId }, 201, key),
    ]);
    assert.equal(pair[0].id, pair[1].id);
    assert.equal(pair.filter((r) => r.replayed && !r.reference && !r.qrRows).length, 1);
    const { id, reference, qrRows } = pair.find((r) => r.reference);
    assert.equal(qrRows.length, 29);
    assert.equal((await service.resolve(eventId, reference)).id, id);
    assert.equal(await service.resolve(other, reference), null);
    await write("", { guestId: foreign }, 409, key);
    const path = "/" + id;
    const detail = async () => (await api(tok.ownerA, "GET", base + path)).json.data;
    assert.equal((await api(tok.ownerB, "GET", base.replace(eventId, other) + path)).status, 404);
    const list = await api(tok.ownerA, "GET", base + "?guestId=" + guestId);
    assert.equal(list.json.data.length, 1);
    assert.match(list.headers.get("cache-control"), /no-store/);
    assert.ok(!list.text.includes(reference) && !list.text.includes("referenceHash"));
    await write(
      path,
      { expectedVersion: 1, expiresAt: "2099-01-01T00:00:00.000Z" },
      200,
      uuid(),
      "PATCH",
    );
    await write(path + "/send", { expectedVersion: 1, channel: "EMAIL" }, 409);
    await write(path + "/send", { expectedVersion: 2, channel: "EMAIL" }, 200);
    const first = (await detail()).deliveries[0];
    assert.equal(first.status, "QUEUED");
    await service.recordDelivery(ctx, id, first.id, "FAILED");
    await service.recordDelivery(ctx, id, first.id, "FAILED");
    await write(path + "/resend", { expectedVersion: 4, channel: "EMAIL" }, 200);
    const second = (await detail()).deliveries[0];
    assert.equal(second.attempt, 2);
    await assert.rejects(service.recordDelivery(ctx, id, first.id, "SENT"), { status: 409 });
    for (const state of ["SENT", "DELIVERED", "VIEWED"])
      await service.recordDelivery(ctx, id, second.id, state);
    assert.equal((await detail()).deliverySummaryStatus, "VIEWED");
    const rotated = await write(path + "/rotate-reference", { expectedVersion: 8 }, 200);
    assert.equal(await service.resolve(eventId, reference), null);
    assert.equal((await service.resolve(eventId, rotated.reference)).id, id);
    await write(path + "/send", { expectedVersion: 9, channel: "EMAIL" }, 200);
    const third = (await detail()).deliveries[0];
    await write(path + "/cancel", { expectedVersion: 10 }, 200);
    assert.equal(await service.resolve(eventId, rotated.reference), null);
    assert.equal((await detail()).deliveries[0].status, "CANCELLED");
    await assert.rejects(service.recordDelivery(ctx, id, third.id, "SENT"), { status: 409 });
    await write(path + "/rotate-reference", { expectedVersion: 11 }, 409);
    // Advance the synthetic expiry without relying on wall-clock sleeps.
    const expired = await write("", { guestId }, 201);
    await service.db.invitation.update({
      where: { id: expired.id },
      data: { expiresAt: new Date(0) },
    });
    assert.equal(await service.resolve(eventId, expired.reference), null);
    await write("/" + expired.id + "/send", { expectedVersion: 1, channel: "EMAIL" }, 409);
    await write("/" + expired.id + "/cancel", { expectedVersion: 1 }, 200);
    const { verifyRsvp } = await import("./verify-s9-02.mjs");
    await verifyRsvp({ api, tok, base, other, guestId, ctx, write, service, cancelled: id });
    const outbox = await service.db.outboxEvent.findMany({ where: { aggregateId: id } });
    assert.equal(outbox.length, 11);
    for (const token of [reference, rotated.reference])
      assert.ok(!JSON.stringify(outbox).includes(token));
    assert.equal(
      await service.db.invitationDelivery.count({ where: { invitationId: id, status: "FAILED" } }),
      1,
    );
    console.log(
      "PASS WG-S9-01 permissions, guest isolation, retries, rotation, failure, resend, delivery and cancellation",
    );
  } finally {
    await service.onModuleDestroy();
  }
}
