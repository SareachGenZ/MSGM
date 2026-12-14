import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { verifyOwners } from "./verify-s3-07.mjs";

// Uses the live two-service fixture in verify-s3-03.
export async function verifyDirectory(origin, users, actorId, token, event, other, db) {
  const headers = {
    authorization: "Bearer " + token,
    "x-actor-id": actorId,
    "content-type": "application/json",
    "idempotency-key": randomUUID(),
  };
  async function request(path, status, body, options = {}) {
    const r = await fetch(origin + "/events" + path, {
      headers: { ...headers, ...options.headers },
      method: options.method ?? (body ? "POST" : "GET"),
      body: JSON.stringify(body),
    });
    const json = await r.json();
    assert.equal(r.status, status, path + " " + (json.error?.message ?? ""));
    return json;
  }
  const draft = {
    title: "Directory test",
    coupleNames: ["A", "B"],
    startsAt: "2031-05-05T01:00:00Z",
    timezone: "Asia/Tokyo",
    venue: "Hall",
  };
  assert.deepEqual(
    (await request("", 200)).data.map((w) => w.id),
    [event.id],
  );
  await request("", 403, draft);
  const role = await users.role.findFirstOrThrow({
    where: { scope: "PLATFORM", name: "PLATFORM_ADMIN" },
  });
  await users.platformRole.create({ data: { userId: actorId, roleId: role.id } });
  await request("", 400, { ...draft, ownerId: randomUUID() });
  const {
    data: { eventId },
  } = await request("", 201, draft);
  assert.equal((await request("", 201, draft)).data.eventId, eventId);
  await request("", 409, { ...draft, title: "Conflicting" });
  const list = await request("?q=directory&status=DRAFT", 200);
  assert.deepEqual(
    list.data.map((row) => row.id),
    [eventId],
  );
  assert.equal(list.data[0].timezone, draft.timezone);
  assert.equal(list.data[0].venue, draft.venue);
  assert.equal((await request("/" + eventId, 200)).meta.canEdit, true);
  await verifyOwners({ db, users, request, draft, eventId, roleId: role.id });
  await request("/" + other.id + "/transitions", 403, { toStatus: "UPCOMING", expectedVersion: 1 });
  for (const [i, toStatus] of ["UPCOMING", "ACTIVE", "COMPLETED", "ARCHIVED"].entries()) {
    await request("/" + eventId + "/transitions", i === 3 ? 409 : 200, {
      toStatus,
      expectedVersion: i + 1,
    });
  }
  assert.equal((await request("/" + eventId, 200)).data.status, "COMPLETED");
  await users.eventAssignment.updateMany({
    where: { eventId, userId: actorId },
    data: { status: "REVOKED", revokedAt: new Date() },
  });
  assert.deepEqual(
    (await request("", 200)).data.map((row) => row.id),
    [event.id],
  );
  console.log("PASS WG-S3-05 directory privacy, create retries, lifecycle and closure guard");
}
