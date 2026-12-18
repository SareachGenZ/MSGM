import assert from "node:assert/strict";
import { randomUUID as uuid } from "node:crypto";
import { writeSession } from "../../apps/collection-service/dist/sessions.js";

// Exercise the live Gateway, User, Event and Collection services in the S5 fixture.
export async function verifySessions({ db, context, headers, base, token }) {
  const { eventId, actorId } = context;
  const request = async (method, path, body, expected) => {
    const response = await fetch(base + path, { headers, method, body: JSON.stringify(body) });
    const json = await response.json();
    if (expected !== undefined)
      assert.equal(response.status, expected, method + " " + path + " " + json.error?.code);
    return { status: response.status, ...json };
  };
  const post = (path, body, expected = 201) => request("POST", path, body, expected);
  const get = async (path) => (await request("GET", path, undefined, 200)).data;
  const payload = { name: "Synthetic collection desk" };
  await post("", payload, 403);
  const direct =
    process.env.COLLECTION_SERVICE_ORIGIN + "/events/" + eventId + "/collection-sessions";
  assert.equal((await fetch(direct, { headers })).status, 401);
  const internal = { authorization: "Bearer " + token, "x-actor-id": actorId };
  assert.equal((await fetch(direct, { headers: internal })).status, 403);
  const staff = await db.user.eventAssignment.findFirstOrThrow({
    where: { userId: actorId, eventId },
  });
  const admin = await db.user.role.findFirstOrThrow({
    where: { scope: "EVENT", name: "EVENT_ADMIN" },
  });
  const setRole = (roleId) =>
    db.user.eventAssignment.update({ where: { id: staff.id }, data: { roleId } });
  await setRole(admin.id);
  try {
    assert.equal((await fetch(base.replace(eventId, uuid()), { headers })).status, 403);
    const foreign = await db.collection.collectionSession.create({
      data: { eventId: uuid(), name: "Other wedding" },
    });
    await request("GET", "/" + foreign.id, undefined, 404);
    await post("/" + foreign.id + "/open", { expectedVersion: 1 }, 404);
    await post("", { ...payload, actorId }, 422);
    const { session } = (await post("", payload)).data;
    assert.equal(session.status, "DRAFT");
    const path = "/" + session.id,
      assignments = path + "/assignments";
    assert.ok((await get("")).some((s) => s.id === session.id));
    const admitted = async (status) => {
      const res = await fetch(
        process.env.COLLECTION_SERVICE_ORIGIN +
          "/internal/events/" +
          eventId +
          "/sessions/" +
          session.id +
          "/collectors/" +
          actorId,
        { headers: internal },
      );
      assert.equal(res.status, status);
    };
    await post(path + "/close", { expectedVersion: 1 }, 409);
    await post(assignments, { expectedVersion: 1, userId: uuid() }, 403);
    const assign = (expectedVersion) => ({ expectedVersion, userId: actorId });
    const { assignment } = (await post(assignments, assign(1))).data;
    await post(assignments, assign(2), 409);
    await admitted(404);
    const race = await Promise.all(
      [1, 2].map(() => request("POST", path + "/open", { expectedVersion: 2 })),
    );
    assert.deepEqual(race.map((r) => r.status).sort(), [201, 409]);
    await admitted(200);
    assert.equal((await get(assignments))[0].id, assignment.id);
    await post(path + "/close", { expectedVersion: 3 });
    await admitted(404);
    await post(path + "/open", { expectedVersion: 4 }, 409);
    await post(path + "/reopen", { expectedVersion: 4, reason: " " }, 422);
    const reason = "Synthetic private reason";
    await post(path + "/reopen", { expectedVersion: 4, reason });
    await admitted(200);
    await request("DELETE", assignments + "/" + uuid(), { expectedVersion: 5 }, 404);
    await request("DELETE", assignments + "/" + assignment.id, { expectedVersion: 5 }, 200);
    await admitted(404);
    assert.deepEqual(await get(assignments), []);
    assert.equal((await post(assignments, assign(6))).data.assignment.id, assignment.id);
    await admitted(200);
    const failing = db.collection.$extends({
      query: {
        outboxEvent: {
          create() {
            throw new Error("forced rollback");
          },
        },
      },
    });
    await assert.rejects(
      writeSession(failing, context, {
        action: "CLOSE",
        sessionId: session.id,
        expectedVersion: 7,
      }),
      /forced rollback/,
    );
    assert.equal((await get(path)).version, 7);
    await post(path + "/close", { expectedVersion: 7 });
    const changes = await db.collection.sessionChange.findMany({
      where: { sessionId: session.id },
      orderBy: { version: "asc" },
    });
    assert.deepEqual(
      changes.map((row) => row.action),
      ["CREATE", "ASSIGN", "OPEN", "CLOSE", "REOPEN", "REVOKE", "ASSIGN", "CLOSE"],
    );
    assert.equal(changes[4].reason, reason);
    assert.ok(changes.every((row) => row.actorId === actorId));
    const messages = await db.collection.outboxEvent.findMany({
      where: { aggregateId: session.id },
      orderBy: { aggregateVersion: "asc" },
    });
    assert.equal(messages.length, changes.length);
    assert.ok(!JSON.stringify(messages).includes(reason));
    for (const [i, msg] of messages.entries()) {
      assert.equal(msg.eventType, "collection.session_changed");
      assert.equal(msg.eventIdScope, eventId);
      assert.equal(msg.aggregateVersion, i + 1);
      assert.equal(msg.payloadJson.safeChangeJson.historyId, changes[i].id);
    }
    await assert.rejects(
      db.collection.sessionChange.delete({ where: { id: changes[0].id } }),
      /permission denied/,
    );
    console.log(
      "PASS WG-S6-01 lifecycle, authorization, assignments, concurrent versions, audit and rollback",
    );
  } finally {
    await setRole(staff.roleId);
  }
}
