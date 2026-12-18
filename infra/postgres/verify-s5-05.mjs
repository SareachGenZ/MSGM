import { verifyReviews } from "./verify-s6-02.mjs";
import { verifySessions } from "./verify-s6-01.mjs";
import { verifyResubmission } from "./verify-s6-04.mjs";
import { verifyGiftHistory } from "./verify-s7-03.mjs";
import assert from "node:assert/strict";
import { generateKeyPairSync, randomUUID as uuid, sign } from "node:crypto";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { AppModule } from "../../apps/gateway/dist/app.module.js";
import { configureGateway } from "../../apps/gateway/dist/gateway.js";
import { parseServiceEnv } from "../../apps/gateway/dist/config/env.js";

// Runs within the disposable service fixture in verify-s5-04. Only Auth is simulated.
export async function verifyGiftApi({ db, context, draft, token }) {
  const { eventId, actorId } = context;
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const kid = uuid();
  const jwk = { ...publicKey.export({ format: "jwk" }), kid, alg: "EdDSA", use: "sig" };
  const sessions = new Set();
  const auth = createServer((req, res) => {
    res.setHeader("content-type", "application/json");
    if (req.url === "/.well-known/jwks.json") return res.end(JSON.stringify({ keys: [jwk] }));
    if (
      req.url === "/internal/sessions/verify" &&
      req.headers.authorization === "Bearer " + token &&
      sessions.has(req.headers["x-access-token"])
    )
      return res.end(JSON.stringify({ data: { valid: true } }));
    res.writeHead(401).end();
  });
  await new Promise((resolve) => auth.listen(0, "127.0.0.1", resolve));
  let gateway;
  try {
    const issuer = "http://127.0.0.1:" + auth.address().port;
    Object.assign(process.env, {
      AUTH_SERVICE_ORIGIN: issuer,
      JWKS_URL: issuer + "/.well-known/jwks.json",
      JWT_ISSUER: issuer,
      JWT_AUDIENCE: "wgms-api",
    });
    const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
    const now = Math.floor(Date.now() / 1000);
    async function signIn(userId) {
      const { authzVersion } = await db.user.user.findUniqueOrThrow({ where: { id: userId } });
      const unsigned =
        encode({ alg: "EdDSA", typ: "JWT", kid }) +
        "." +
        encode({
          sub: userId,
          iss: issuer,
          aud: "wgms-api",
          iat: now - 1,
          exp: now + 300,
          jti: uuid(),
          sid: uuid(),
          authzVersion,
        });
      const accessToken =
        unsigned + "." + sign(null, Buffer.from(unsigned), privateKey).toString("base64url");
      sessions.add(accessToken);
      return accessToken;
    }
    const accessToken = await signIn(actorId);
    const require = createRequire(new URL("../../apps/gateway/package.json", import.meta.url));
    gateway = await require("@nestjs/core").NestFactory.create(AppModule, {
      logger: false,
      abortOnError: false,
    });
    configureGateway(gateway, parseServiceEnv());
    await gateway.listen(0, "127.0.0.1");
    const path = "/events/" + eventId + "/gifts";
    const url = (await gateway.getUrl()) + "/api/v1" + path;
    const headers = {
      "content-type": "application/json",
      "x-actor-id": uuid(),
      authorization: "Bearer " + accessToken,
    };
    const post = async (body, status, key = uuid(), endpoint = url) => {
      const correlationId = uuid();
      const response = await fetch(endpoint, {
        method: "POST",
        body: JSON.stringify(body),
        headers: {
          ...headers,
          "x-correlation-id": correlationId,
          ...(key ? { "idempotency-key": key } : {}),
        },
      });
      const json = await response.json();
      assert.equal(response.status, status, json.error?.code);
      assert.equal(json.correlationId, correlationId);
      if (status === 201) {
        assert.match(response.headers.get("cache-control"), /no-store/);
        assert.equal(json.data.status, "PENDING");
        assert.equal(json.data.version, 1);
        assert.equal(json.data.eventId, eventId);
        return json.data;
      }
      assert.equal(json.data, undefined);
      assert.ok(json.error.code);
      return json.error;
    };
    await post(draft, 401, uuid(), process.env.GIFT_SERVICE_ORIGIN + path);
    await post(draft, 403, uuid(), url.replace(eventId, uuid()));
    await post(draft, 400, null);
    await post(draft, 400, "invalid");
    await post(draft, 400, uuid(), url + "?status=VERIFIED");
    await post({ ...draft, collectorId: uuid() }, 422);
    await post({ ...draft, status: "VERIFIED" }, 422);
    await post({ ...draft, amount: "0.001" }, 422);
    const foreignGuest = await db.guest.guest.create({
      data: { eventId: uuid(), name: "Other", normalizedName: "other" },
    });
    await post({ ...draft, guestId: foreignGuest.id }, 403);
    const category = async (eventId) =>
      db.gift.giftCategory.create({ data: { eventId, type: "PHYSICAL", name: "Items" } });
    const { id: categoryId } = await category(eventId);
    await post({ ...draft, categoryId }, 422);
    const key = uuid();
    const cash = await post(draft, 201, key);
    assert.equal(cash.amount, "5.00");
    assert.deepEqual(await post({ ...draft, amount: "5.00" }, 201, key), cash);
    assert.equal((await post({ ...draft, amount: "6" }, 409, key)).code, "IDEMPOTENCY_CONFLICT");
    const item = {
      type: "PHYSICAL",
      guestId: draft.guestId,
      sessionId: draft.sessionId,
      collectedAt: draft.collectedAt,
      categoryId,
      description: "Teapot",
    };
    await post({ ...item, categoryId: (await category(uuid())).id }, 422);
    await post({ ...item, description: " " }, 422);
    await post({ ...item, estimateAmount: "10" }, 422);
    await post({ ...item, estimateCurrency: "KHR" }, 422);
    await post({ ...item, amount: "5", currency: "USD" }, 422);
    const unknown = await post(item, 201);
    assert.equal(unknown.estimateAmount, null);
    assert.equal(unknown.amount, null);
    const estimated = await post(
      { ...item, estimateAmount: "50000", estimateCurrency: "KHR" },
      201,
    );
    assert.equal(estimated.estimateAmount, "50000");
    assert.equal(estimated.estimateCurrency, "KHR");
    const saved = await db.gift.gift.findUniqueOrThrow({
      where: { id: estimated.id },
      include: { revisions: true },
    });
    assert.equal(saved.collectorId, actorId);
    assert.equal(saved.effectiveRevisionId, null);
    assert.equal(saved.revisions[0].categoryId, categoryId);
    assert.equal(saved.revisions[0].estimateAmount.toString(), "50000");
    const get = async (suffix, status = 200) => {
      const response = await fetch(url + suffix, { headers });
      assert.equal(response.status, status, suffix);
      return response.json();
    };
    const { data: options } = await get("/options");
    assert.deepEqual(
      options.sessions.map((row) => row.id),
      [draft.sessionId],
    );
    assert.deepEqual(
      options.categories.map((row) => row.id),
      [categoryId],
    );
    const page = await get("?limit=2");
    assert.equal(page.data.length, 2);
    const next = await get("?limit=2&cursor=" + page.meta.nextCursor);
    assert.equal(new Set([...page.data, ...next.data].map((row) => row.id)).size, 4);
    assert.equal((await get("?q=" + cash.reference)).data[0].amount, "5.00");
    assert.equal((await get("/" + estimated.id)).data.estimateAmount, "50000");
    await get("/" + uuid(), 404);
    await get("?cursor=" + uuid(), 400);
    await verifySessions({
      db,
      context,
      headers,
      base: url.slice(0, -"/gifts".length) + "/collection-sessions",
      token,
    });
    await verifyReviews({
      db,
      headers,
      base: url.slice(0, -"/gifts".length),
      actorId,
      foreignId: cash.id,
      token,
    });
    await verifyResubmission({
      db,
      headers,
      context,
      url,
      token,
      get,
      cash,
      item: unknown,
      signIn,
    });
    await verifyGiftHistory({ db, context, url, headers, token, cash, item: unknown, signIn });
    console.log("PASS WG-S5-06 scoped gift list, pagination, details and assigned options");
    console.log(
      "PASS WG-S5-05 Gateway gift API, identity, cash, estimates, categories and retries",
    );
  } finally {
    await gateway?.close();
    await new Promise((resolve) => auth.close(resolve));
  }
}
