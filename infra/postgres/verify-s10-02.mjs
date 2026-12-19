import assert from "node:assert/strict";
import { randomUUID as uuid } from "node:crypto";
import { issue } from "../../apps/file-service/dist/lifecycle.js";

export async function verifyLifecycle({
  api,
  tok,
  ids,
  evA,
  evB,
  gatewayOrigin,
  userPrisma,
  base,
  create,
  complete,
  objects,
  bytes,
  db,
  heldId,
  secret,
  lifecycle,
}) {
  const find = (id) => db.fileObject.findUniqueOrThrow({ where: { id } });
  const make = async () => {
    const { fileId } = await create({ ownerType: "EVENT", ownerId: evA }, 201, uuid(), tok.ownerA);
    objects.set(fileId, {});
    return fileId;
  };
  const id = await make();
  async function link(expected, actor = tok.ownerA) {
    const r = await api(actor, "POST", base + id + "/download", {});
    assert.equal(r.status, expected, "Download link got " + r.status);
    return r.json?.data?.downloadUrl;
  }
  async function get(path, status, actor = tok.ownerA) {
    assert.ok(path.startsWith("/api/v1/events/"));
    const r = await fetch(gatewayOrigin + path, {
      redirect: "error",
      headers: { authorization: "Bearer " + actor },
    });
    assert.equal(r.status, status, "Content got " + r.status);
    if (status === 200) {
      assert.match(r.headers.get("cache-control"), /no-store/);
      assert.equal(r.headers.get("content-type"), "image/png");
      assert.equal(r.headers.get("x-content-type-options"), "nosniff");
      assert.match(r.headers.get("content-disposition"), /^attachment;/);
      assert.deepEqual(Buffer.from(await r.arrayBuffer()), bytes);
    }
  }
  const remove = async (fileId, status, key = uuid(), actor = tok.ownerA) => {
    const r = await api(actor, "DELETE", base + fileId, undefined, { "idempotency-key": key });
    assert.equal(r.status, status, "Delete got " + r.status);
    return r.json?.data;
  };
  await link(409);
  await complete(id, 200, uuid(), tok.ownerA);
  await link(403, tok.ownerB);
  await link(403, tok.viewer);
  await remove(id, 403, uuid(), tok.collector);
  const url = await link(200);
  await get(url, 200);
  await get(url.replace(evA, evB), 404, tok.ownerB);
  await get(url + "&extra=1", 403);
  const expired = issue(secret, ids.ownerA, await find(id), null, Date.now() - 61000);
  await get(expired.downloadUrl, 410);
  const grant = await userPrisma.eventAssignment.findFirstOrThrow({
    where: { eventId: evA, userId: ids.ownerA, status: "ACTIVE" },
  });
  try {
    await userPrisma.eventAssignment.update({
      where: { id: grant.id },
      data: { status: "REVOKED", revokedAt: new Date() },
    });
    await get(url, 403);
    await link(403);
  } finally {
    await userPrisma.eventAssignment.update({
      where: { id: grant.id },
      data: { status: grant.status, revokedAt: grant.revokedAt },
    });
  }
  await get(await link(200), 200);
  const key = uuid();
  const pair = await Promise.all([remove(id, 200, key), remove(id, 200, key)]);
  assert.deepEqual(pair[0], { fileId: id, status: "DELETED" });
  assert.deepEqual(pair[0], pair[1]);
  await remove(id, 409);
  await get(url, 410);
  await link(410);
  await remove(heldId, 409);
  const abandoned = await make();
  await remove(abandoned, 409, key);
  await lifecycle.sweep();
  assert.ok(objects.has(id), "Wait until the upload window closes");
  objects.get(id).failDelete = true;
  const future = Date.now() + 2 * 3600000;
  await Promise.all([lifecycle.sweep(new Date(future)), lifecycle.sweep(new Date(future))]);
  assert.equal((await find(id)).purgedAt, null);
  assert.ok(objects.has(id));
  assert.equal((await find(abandoned)).status, "EXPIRED");
  assert.ok(!objects.has(abandoned));
  objects.get(id).failDelete = false;
  await lifecycle.sweep(new Date(future + 301000));
  assert.ok((await find(id)).purgedAt);
  assert.ok(!objects.has(id));
  assert.ok(objects.has(heldId));
  assert.equal((await find(heldId)).evidenceHold, true);
  console.log(
    "PASS WG-S10-02 signed binary, expiry, revocation, delete replay, orphan cleanup, retry and gift hold",
  );
}
