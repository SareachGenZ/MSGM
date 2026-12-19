import assert from "node:assert/strict";
import { randomUUID as uuid } from "node:crypto";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { writeFile, unlink } from "node:fs/promises";
import { parseServiceEnv, SERVICE_ENV_TOKEN } from "../../apps/file-service/dist/config/env.js";
import { PrivateStorage, digest } from "../../apps/file-service/dist/storage.js";
import { UploadController } from "../../apps/file-service/dist/upload.controller.js";
import { Uploads } from "../../apps/file-service/dist/uploads.js";
import { FileLifecycle } from "../../apps/file-service/dist/lifecycle.js";
import { fileReferences } from "../../apps/gift-service/dist/file-references.js";

const require = createRequire(new URL("../../apps/file-service/package.json", import.meta.url));
const { Module } = require("@nestjs/common");
const { NestFactory } = require("@nestjs/core");
const bytes = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64",
);
const mimeType = "image/png",
  checksum = digest(bytes),
  generation = "12345678";
export async function startFiles({ url, userOrigin, eventOrigin, guestOrigin, internalToken }) {
  const tokenFile = join(tmpdir(), "wgms-files-" + uuid());
  const env = parseServiceEnv({
    NODE_ENV: "test",
    DATABASE_URL: url,
    INTERNAL_SERVICE_TOKEN: internalToken,
    USER_SERVICE_ORIGIN: userOrigin,
    EVENT_SERVICE_ORIGIN: eventOrigin,
    GUEST_SERVICE_ORIGIN: guestOrigin,
    GCS_BUCKET: "private-fixture",
    GCS_SIGNER_EMAIL: "upload@fixture.iam.gserviceaccount.com",
    GCS_TOKEN_FILE: tokenFile,
    FILE_DOWNLOAD_SECRET: uuid(),
  });
  const objects = new Map();
  let privateBucket = true;
  // No Google or scanner traffic. The fixture supplies only generation-specific objects.
  const storage = new PrivateStorage(env, async (raw, options) => {
    const u = new URL(raw);
    assert.equal(options.redirect, "error");
    if (u.hostname === "iamcredentials.googleapis.com") {
      assert.equal(options.method, "POST");
      const signing = Buffer.from(JSON.parse(options.body).payload, "base64").toString();
      assert.match(
        signing,
        /^GOOG4-RSA-SHA256\n\d{8}T\d{6}Z\n\d{8}\/auto\/storage\/goog4_request\n[a-f0-9]{64}$/,
      );
      return Response.json({ signedBlob: Buffer.alloc(256, 1).toString("base64") });
    }
    assert.equal(u.hostname, "storage.googleapis.com");
    if (u.searchParams.has("fields"))
      return Response.json({
        iamConfiguration: {
          publicAccessPrevention: privateBucket ? "enforced" : "inherited",
          uniformBucketLevelAccess: { enabled: true },
        },
      });
    const name = decodeURIComponent(u.pathname.split("/o/")[1]);
    const [prefix, id, ver] = name.split("/");
    const object = objects.get(id);
    if (!object) return new Response(null, { status: 404 });
    if (prefix === "verdicts") {
      assert.equal(ver, generation + ".json");
      if (object.pending) return new Response(null, { status: 404 });
      return Response.json({
        clean: true,
        mimeType,
        sha256: checksum,
        generation,
        ...object.verdict,
      });
    }
    assert.equal(name, "uploads/" + id);
    if (options.method === "DELETE") {
      assert.equal(u.searchParams.get("generation"), generation);
      assert.equal(u.searchParams.get("ifGenerationMatch"), generation);
      if (object.failDelete) return new Response(null, { status: 503 });
      objects.delete(id);
      return new Response(null, { status: 204 });
    }
    if (u.searchParams.has("alt")) {
      assert.equal(u.searchParams.get("generation"), generation);
      return new Response(bytes);
    }
    return Response.json({
      bucket: env.GCS_BUCKET,
      name,
      size: String(bytes.length),
      contentType: mimeType,
      generation,
      ...object.metadata,
    });
  });
  class Fixture {}
  Module({
    controllers: [UploadController],
    providers: [
      Uploads,
      FileLifecycle,
      { provide: SERVICE_ENV_TOKEN, useValue: env },
      { provide: PrivateStorage, useValue: storage },
    ],
  })(Fixture);
  const app = await NestFactory.create(Fixture, { logger: false, abortOnError: false });
  await app.listen(0, "127.0.0.1");
  const origin = await app.getUrl();
  await writeFile(tokenFile, uuid(), { flag: "wx", mode: 0o600 });
  const { db } = app.get(Uploads);
  return {
    origin,
    async close() {
      await app.close();
      await unlink(tokenFile);
    },
    async verify({ api, tok, ids, evA, evB, guestId, gatewayOrigin, userPrisma }) {
      const base = "/events/" + evA + "/files/";
      const submissionKey = uuid();
      const input = {
        ownerType: "GIFT",
        ownerId: submissionKey,
        mimeType,
        sizeBytes: bytes.length,
        checksum,
      };
      async function call(path, body, status, key = uuid(), actor = tok.collector) {
        const r = await api(actor, "POST", base + path, body, {
          "idempotency-key": key,
          "x-actor-id": ids.ownerA,
        });
        assert.equal(r.status, status, path + " got " + r.status);
        if (status < 300) assert.match(r.headers.get("cache-control"), /no-store/);
        return r.json?.data;
      }
      const create = (patch = {}, status = 201, key = uuid(), actor) =>
        call("upload-intents", { ...input, ...patch }, status, key, actor);
      const complete = (id, status, key, actor) => call(id + "/complete", {}, status, key, actor);
      await create({}, 403, uuid(), tok.ownerB);
      await create({}, 403, uuid(), tok.viewer);
      await create({ ownerType: "EVENT", ownerId: evB }, 404, uuid(), tok.ownerA);
      await create({ ownerType: "GUEST", ownerId: uuid() }, 404);
      await create({ ownerType: "GUEST", ownerId: guestId });
      for (const invalid of [
        { objectKey: "other" },
        { mimeType: "text/html" },
        { sizeBytes: 10485761 },
        { sizeBytes: 0 },
        { checksum: "bad" },
      ])
        await create(invalid, 422);
      privateBucket = false;
      await create({}, 503);
      privateBucket = true;
      const key = uuid();
      const [issued, replay] = await Promise.all([create({}, 201, key), create({}, 201, key)]);
      const id = issued.fileId;
      assert.equal(replay.fileId, id);
      const signed = new URL(issued.uploadUrl);
      assert.equal(signed.origin, "https://storage.googleapis.com");
      assert.equal(signed.pathname, "/private-fixture/uploads/" + id);
      assert.equal(signed.searchParams.get("X-Goog-Expires"), "300");
      assert.equal(
        signed.searchParams.get("X-Goog-SignedHeaders"),
        "content-length;content-type;host;x-goog-if-generation-match",
      );
      assert.equal(issued.headers["x-goog-if-generation-match"], "0");
      await create({ ownerId: uuid() }, 409, key);
      await complete(id, 404, uuid(), tok.ownerA);
      await complete(id, 409);
      objects.set(id, { pending: true });
      await complete(id, 409);
      const status = async (fileId) =>
        (await db.fileObject.findUniqueOrThrow({ where: { id: fileId } })).status;
      assert.equal(await status(id), "UPLOADED");
      const check = fileReferences({
        FILE_SERVICE_ORIGIN: origin,
        INTERNAL_SERVICE_TOKEN: internalToken,
      });
      const scope = {
        actorId: ids.collector,
        eventId: evA,
        idempotencyKey: submissionKey,
        correlationId: uuid(),
      };
      await assert.rejects(check(scope, [id]), { status: 422 });
      objects.set(id, {});
      const finish = uuid();
      const pair = await Promise.all([complete(id, 200, finish), complete(id, 200, finish)]);
      assert.deepEqual(pair, [
        { fileId: id, status: "READY" },
        { fileId: id, status: "READY" },
      ]);
      await complete(id, 409);
      await check(scope, [id]);
      for (const patch of [{ actorId: ids.ownerA }, { eventId: evB }, { idempotencyKey: uuid() }])
        await assert.rejects(check({ ...scope, ...patch }, [id]), { status: 422 });
      for (const [patch, object] of [
        [{ checksum: "0".repeat(64) }, {}],
        [{}, { metadata: { size: "1" } }],
        [{}, { verdict: { clean: false } }],
        [{}, { verdict: { generation: "999" } }],
      ]) {
        const bad = await create(patch);
        objects.set(bad.fileId, object);
        await complete(bad.fileId, 422);
        assert.equal(await status(bad.fileId), "QUARANTINED");
        await assert.rejects(check(scope, [bad.fileId]), { status: 422 });
      }
      await db.fileObject.update({ where: { id }, data: { expiresAt: new Date(0) } });
      await assert.rejects(check(scope, [id]), { status: 422 });
      console.log(
        "PASS WG-S10-01 private signed intent, permission and owner checks, replay, scan, quarantine, Gift contract and expiry",
      );
      const { verifyLifecycle } = await import("./verify-s10-02.mjs");
      await verifyLifecycle({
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
        heldId: id,
        secret: env.FILE_DOWNLOAD_SECRET,
        lifecycle: app.get(FileLifecycle),
      });
    },
  };
}
