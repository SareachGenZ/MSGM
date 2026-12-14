import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "../../apps/collection-service/generated/prisma/index.js";

export async function verifyGiftWeb({
  webOrigin,
  webCollector,
  webViewer,
  evA,
  evB,
  ids,
  g1,
  api,
  tok,
  collectionUrl,
}) {
  const route = "/events/" + evA + "/gifts";
  for (const path of [route, route + "/new", route + "/" + randomUUID()]) {
    const res = await fetch(webOrigin + path, { redirect: "manual" });
    assert.ok([303, 307, 308].includes(res.status));
  }
  const base = webOrigin + "/api/bff/gifts/" + evA + "/";
  const headers = { cookie: webCollector.cookie, "x-wgms-partition": webCollector.partition };
  const get = (resource, custom = headers) => fetch(base + resource, { headers: custom });
  assert.equal((await get("list")).status, 200);
  assert.equal((await get("list", { ...headers, "x-wgms-partition": "wrong" })).status, 409);
  assert.equal(
    (await get("options", { cookie: webViewer.cookie, "x-wgms-partition": webViewer.partition }))
      .status,
    403,
  );
  assert.equal((await get("list?eventId=" + evB)).status, 400);
  for (const [index, toStatus] of ["UPCOMING", "ACTIVE"].entries()) {
    const result = await api(tok.ownerA, "POST", "/events/" + evA + "/transitions", {
      expectedVersion: index + 1,
      toStatus,
    });
    assert.equal(result.status, 200);
  }
  const db = new PrismaClient({ datasourceUrl: collectionUrl });
  try {
    const session = await db.collectionSession.create({
      data: { eventId: evA, name: "Welcome desk", status: "OPEN", openedAt: new Date() },
    });
    await db.collectorAssignment.create({
      data: { sessionId: session.id, eventId: evA, userId: ids.collector, status: "ACTIVE" },
    });
    const options = await (await get("options")).json();
    assert.equal(options.data.sessions[0].id, session.id);
    const key = randomUUID();
    const draft = {
      guestId: g1.id,
      sessionId: session.id,
      type: "CASH",
      currency: "USD",
      amount: "12.5",
      collectedAt: new Date().toISOString(),
    };
    const post = (origin, body) =>
      fetch(base + "list", {
        method: "POST",
        headers: { ...headers, origin, "content-type": "application/json", "idempotency-key": key },
        body: JSON.stringify(body),
      });
    assert.equal((await post("https://example.invalid", draft)).status, 403);
    const saved = await post(webOrigin, draft);
    assert.equal(saved.status, 201);
    const { data } = await saved.json();
    assert.equal(data.amount, "12.50");
    assert.equal(data.status, "PENDING");
    assert.deepEqual((await (await post(webOrigin, draft)).json()).data, data);
    assert.equal((await post(webOrigin, { ...draft, amount: "13" })).status, 409);
    assert.equal((await (await get("list")).json()).data.length, 1);
    assert.equal((await (await get(data.id)).json()).data.id, data.id);
    console.log("PASS WG-S5-06 authenticated web routes, origin, permissions, retries and reads");
  } finally {
    await db.$disconnect();
  }
}
