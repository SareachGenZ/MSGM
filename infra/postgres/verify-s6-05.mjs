import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
export async function verifyCollectionWeb({
  webOrigin,
  webOwnerA,
  webOwnerB,
  webViewer,
  webCollector,
  evA,
  ids,
  g1,
}) {
  const headers = (user) => ({
    cookie: user.cookie,
    "x-wgms-partition": user.partition,
    origin: webOrigin,
    "content-type": "application/json",
  });
  const base = webOrigin + "/api/bff/collection/" + evA + "/";
  async function call(
    path,
    body,
    status = 200,
    user = webOwnerA,
    extra = {},
    method = body ? "POST" : "GET",
  ) {
    const res = await fetch(base + path, {
      method,
      headers: { ...headers(user), ...extra },
      body: JSON.stringify(body),
    });
    assert.equal(
      res.status,
      status,
      method + " " + path + " got " + res.status + " expected " + status,
    );
    assert.match(res.headers.get("cache-control"), /no-store/);
    return (await res.json()).data;
  }
  await call("list", undefined, 403, webOwnerB);
  await call("staff", undefined, 403, webViewer);
  await call("list", undefined, 409, webOwnerA, { "x-wgms-partition": "stale" });
  await call("list", { name: "Invalid" }, 403, webOwnerA, { origin: "https://example.invalid" });
  await call("list", { name: "Invalid", eventId: evA }, 422);
  const [first] = await call("list");
  assert.equal(first.name, "Welcome desk");
  await call(first.id + "/summary", undefined, 403, webViewer);
  assert.equal((await call(first.id + "/summary")).rows[0].amount, "12.50");
  const person = (await call("staff")).staff.find((s) => s.id === ids.collector);
  assert.deepEqual(Object.keys(person).sort(), ["displayName", "id"]);
  let desk = await call("list", { name: "Garden desk" });
  assert.equal(desk.status, "DRAFT");
  const path = desk.id + "/";
  const version = () => ({ expectedVersion: desk.version });
  desk = await call(path + "assignments", { ...version(), userId: ids.collector });
  const [assignment] = await call(path + "assignments");
  assert.equal(assignment.userId, ids.collector);
  const old = version();
  desk = await call(path + "open", old);
  assert.equal(desk.status, "OPEN");
  await call(path + "close", old, 409);
  const submit = async (gift) =>
    (
      await fetch(webOrigin + "/api/bff/gifts/" + evA + "/list", {
        method: "POST",
        headers: { ...headers(webCollector), "idempotency-key": randomUUID() },
        body: JSON.stringify({
          ...gift,
          guestId: g1.id,
          sessionId: desk.id,
          collectedAt: new Date().toISOString(),
        }),
      })
    ).status;
  const cash = { type: "CASH", currency: "KHR", amount: "50000" };
  assert.equal(await submit(cash), 201);
  assert.equal(
    await submit({
      type: "PHYSICAL",
      description: "Vase",
      estimateAmount: "100",
      estimateCurrency: "USD",
    }),
    201,
  );
  const { rows } = await call(path + "summary");
  assert.equal(rows.length, 2);
  assert.deepEqual(
    rows.find((r) => r.type === "CASH"),
    { type: "CASH", status: "PENDING", count: 1, currency: "KHR", amount: "50000" },
  );
  assert.deepEqual(
    rows.find((r) => r.type === "PHYSICAL"),
    { type: "PHYSICAL", status: "PENDING", count: 1, currency: null, amount: null },
  );
  desk = await call(path + "close", version());
  assert.equal(desk.status, "CLOSED");
  assert.equal(await submit(cash), 403);
  await call(path + "reopen", { ...version(), reason: " " }, 422);
  desk = await call(path + "reopen", { ...version(), reason: "Late arrivals" });
  assert.equal(desk.status, "OPEN");
  await call(path + "assignments/" + assignment.id, version(), 200, webOwnerA, {}, "DELETE");
  assert.deepEqual(await call(path + "assignments"), []);
  if (process.env.WGMS_TEST_CHROME) {
    const { checkCollectionPage } = await import("./verify-s6-05-browser.mjs");
    await checkCollectionPage(webOrigin, evA, webOwnerA.cookie);
  }
  console.log(
    "PASS WG-S6-05 session UI API, permissions, lifecycle, staff, currency and item totals",
  );
}
