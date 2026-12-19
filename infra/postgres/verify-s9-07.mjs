import assert from "node:assert/strict";
import { randomUUID as uuid } from "node:crypto";
import { Invitations } from "../../apps/invitation-service/dist/invitations.js";

export async function verifyCommunicationWeb({
  webOrigin,
  webOwnerA,
  webOwnerB,
  webCollector,
  evA,
  guestId,
  actorId,
  url,
}) {
  const base = webOrigin + "/api/bff/communications/";
  async function request(
    path,
    status = 200,
    body,
    method = body ? "POST" : "GET",
    user = webOwnerA,
    key = uuid(),
    origin = webOrigin,
  ) {
    const res = await fetch(base + path, {
      method,
      redirect: "manual",
      headers: {
        cookie: user.cookie,
        "x-wgms-partition": user.partition,
        origin,
        "content-type": "application/json",
        "idempotency-key": key,
      },
      body: JSON.stringify(body),
    });
    assert.equal(res.status, status, method + " " + path + " returned " + res.status);
    assert.match(res.headers.get("cache-control"), /no-store/);
    return res.json();
  }
  for (const path of ["/notifications", "/events/" + evA + "/invitations"]) {
    const res = await fetch(webOrigin + path, {
      headers: { cookie: webOwnerA.cookie },
      redirect: "manual",
    });
    assert.equal(res.status, 200);
    await res.text();
  }
  assert.equal((await request(evA + "/access")).data.manage, true);
  await request(evA, 403, undefined, "GET", webOwnerB);
  await request(evA, 403, undefined, "GET", webCollector);
  await request(evA, 403, { guestId }, "POST", webOwnerA, uuid(), "https://other.test");
  await request(evA, 409, undefined, "GET", { ...webOwnerA, partition: uuid() });
  await request(evA, 422, { guestId, actorId });
  const key = uuid();
  const created = (await request(evA, 201, { guestId }, "POST", webOwnerA, key)).data;
  assert.equal(created.qrRows.length, 29);
  assert.equal(
    (await request(evA, 201, { guestId }, "POST", webOwnerA, key)).data.reference,
    undefined,
  );
  const path = evA + "/" + created.id;
  await request(path + "/send", 200, { expectedVersion: 1, channel: "EMAIL" });
  const service = new Invitations({ DATABASE_URL: url });
  try {
    const item = await service.one(evA, created.id);
    await service.recordDelivery(
      { eventId: evA, actorId, correlationId: uuid() },
      item.id,
      item.deliveries[0].id,
      "FAILED",
    );
  } finally {
    await service.db.$disconnect();
  }
  await request(path + "/resend", 200, { expectedVersion: 3, channel: "EMAIL" });
  const rsvp = path + "/rsvp";
  assert.equal((await request(rsvp)).data.version, 0);
  const answer = { response: "ATTENDING", expectedVersion: 0, companionCount: 2, notes: "Fixture" };
  await request(rsvp, 200, answer, "PUT");
  await request(rsvp, 409, answer, "PUT");
  assert.equal((await request(rsvp + "/history")).data[0].attendeeCount, 3);
  const rows = await request(evA + "?rsvp=ATTENDING");
  assert.ok(rows.data.some((r) => r.id === created.id && r.rsvp.label === "Accepted"));
  assert.ok(!JSON.stringify(rows).includes(created.reference));
  await request(path + "/cancel", 200, { expectedVersion: 4 });
  await request("notifications?userId=" + actorId, 400);
  const list = await request("notifications");
  assert.ok(list.data.length);
  await request("notifications/" + list.data[0].id + "/read", 200, {});
  await request("notifications/read-all", 200, {});
  const pref = (await request("preferences")).data.find(
    (p) => p.kind === "SECURITY_ALERT" && p.channel === "IN_APP",
  );
  await request(
    "preferences",
    200,
    {
      kind: pref.kind,
      channel: pref.channel,
      enabled: !pref.enabled,
      expectedVersion: pref.version,
    },
    "PATCH",
  );
  console.log(
    "PASS WG-S9-07 protected pages, permissions, origin, partition, replay, send/resend/cancel, RSVP and inbox",
  );
}
