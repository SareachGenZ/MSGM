import assert from "node:assert/strict";
import { randomUUID as uuid } from "node:crypto";
import { Inbox } from "../../apps/notification-service/dist/inbox.js";

export async function verifyInbox({ api, ids, tok, evA, evB, origin, url, userPrisma }) {
  const inbox = new Inbox({ DATABASE_URL: url });
  const { db } = inbox;
  const base = "/notifications",
    prefs = "/me/notification-preferences";
  async function request(user, path, status = 200, body, key = uuid()) {
    const method = body === undefined ? "GET" : path === prefs ? "PATCH" : "POST";
    const res = await api(user, method, path, body, {
      "idempotency-key": key,
      "x-actor-id": ids.ownerB,
    });
    assert.equal(res.status, status, method + " " + path + " got " + res.status);
    if (status === 200) assert.match(res.headers.get("cache-control"), /no-store/);
    return res.json;
  }
  const list = (user, query = "") => request(user, base + query);
  const mark = (user, id, status = 200, key) =>
    request(user, base + "/" + id + "/read", status, {}, key);
  const all = (user, key) => request(user, base + "/read-all", 200, {}, key);
  try {
    assert.equal((await fetch(origin + base)).status, 401);
    await request(null, base, 401);
    await request(tok.ownerA, base + "?userId=" + ids.ownerB, 400);
    await request(tok.ownerA, base + "/read-all", 400, { userId: ids.ownerB });
    const same = uuid();
    const notify = () => inbox.enqueue(ids.ownerA, evA, "GIFT_VERIFIED", same);
    assert.deepEqual((await Promise.all([notify(), notify()])).sort(), [false, true]);
    assert.ok(await inbox.enqueue(ids.ownerB, evB, "GIFT_VERIFIED", same));
    assert.ok(await inbox.enqueue(ids.ownerA, null, "SECURITY_ALERT", uuid()));
    // Deliberately seed stale or unauthorized rows to test filtering before pagination.
    for (const [user, event, kind] of [
      [ids.ownerA, evB, "GIFT_SUBMITTED"],
      [ids.viewer, evA, "RSVP_SUBMITTED"],
      [ids.platformAdminOnly, evA, "EVENT_CREATED"],
      [ids.viewer, evA, "GIFT_VERIFIED"],
    ]) {
      await inbox.enqueue(user, event, kind, uuid());
    }
    const first = await list(tok.ownerA, "?limit=1");
    assert.equal(first.meta.unreadCount, 2);
    assert.equal(first.data.length, 1);
    assert.ok(first.meta.nextCursor);
    const last = await list(tok.ownerA, "?limit=1&after=" + first.meta.nextCursor);
    assert.equal(last.meta.nextCursor, null);
    assert.notEqual(last.data[0].id, first.data[0].id);
    assert.ok(!JSON.stringify([first, last]).includes(evB));
    assert.deepEqual(Object.keys(first.data[0]).sort(), [
      "createdAt",
      "eventId",
      "id",
      "message",
      "readAt",
      "template",
    ]);
    const other = (await list(tok.ownerB)).data[0];
    await mark(tok.ownerA, other.id, 404);
    await request(tok.ownerA, base + "?after=" + other.id, 400);
    assert.deepEqual((await list(tok.platformAdminOnly)).data, []);
    const viewer = await list(tok.viewer);
    assert.equal(viewer.meta.unreadCount, 1);
    assert.equal(viewer.data[0].template, "GIFT_VERIFIED");
    const grant = await userPrisma.eventAssignment.findFirstOrThrow({
      where: { eventId: evA, userId: ids.viewer, status: "ACTIVE" },
    });
    try {
      await userPrisma.eventAssignment.update({
        where: { id: grant.id },
        data: { status: "REVOKED", revokedAt: new Date() },
      });
      assert.equal((await list(tok.viewer)).meta.unreadCount, 0);
      await mark(tok.viewer, viewer.data[0].id, 404);
      await all(tok.viewer);
    } finally {
      await userPrisma.eventAssignment.update({
        where: { id: grant.id },
        data: { status: grant.status, revokedAt: grant.revokedAt },
      });
    }
    assert.equal((await list(tok.viewer)).meta.unreadCount, 1);
    const readKey = uuid();
    await mark(tok.ownerA, first.data[0].id, 200, readKey);
    await mark(tok.ownerA, last.data[0].id, 409, readKey);
    const read = (await list(tok.ownerA, "?unread=false")).data[0];
    assert.ok(read.readAt);
    await mark(tok.ownerA, read.id);
    assert.equal((await list(tok.ownerA, "?unread=false")).data[0].readAt, read.readAt);
    const allKey = uuid();
    await all(tok.ownerA, allKey);
    assert.equal((await list(tok.ownerA)).meta.unreadCount, 0);
    assert.equal((await list(tok.ownerB)).meta.unreadCount, 1);
    assert.equal(
      await db.notification.count({ where: { userId: ids.ownerA, eventId: evB, readAt: null } }),
      1,
    );
    await inbox.enqueue(ids.ownerA, evA, "GIFT_SUBMITTED", uuid());
    await all(tok.ownerA, allKey);
    assert.equal((await list(tok.ownerA, "?unread=true")).data.length, 1);
    const patch = { kind: "GIFT_SUBMITTED", channel: "IN_APP", enabled: false, expectedVersion: 0 };
    const prefKey = uuid();
    const change = () => request(tok.ownerA, prefs, 200, patch, prefKey);
    const [a, b] = await Promise.all([change(), change()]);
    assert.deepEqual(a.data, { version: 1 });
    assert.deepEqual(a.data, b.data);
    await request(tok.ownerA, prefs, 409, patch);
    await request(tok.ownerA, prefs, 422, { ...patch, userId: ids.ownerB });
    const enabled = async (user) =>
      (await request(user, prefs)).data.find(
        (p) => p.kind === patch.kind && p.channel === patch.channel,
      ).enabled;
    assert.equal(await enabled(tok.ownerA), false);
    assert.equal(await enabled(tok.ownerB), true);
    assert.equal(await inbox.enqueue(ids.ownerA, evA, patch.kind, uuid()), false);
    assert.equal((await list(tok.ownerA)).meta.unreadCount, 1);
    await request(tok.ownerA, prefs, 200, { ...patch, expectedVersion: 1, enabled: true });
    assert.ok(await inbox.enqueue(ids.ownerA, evA, patch.kind, uuid()));
    console.log(
      "PASS WG-S9-04 recipient isolation, revocation, deduplication, paging, read state and preferences",
    );
  } finally {
    await inbox.onModuleDestroy();
  }
}
