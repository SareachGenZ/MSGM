import { verifyDirectory } from "./verify-s3-05.mjs";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PrismaClient as Users } from "../../apps/user-service/generated/prisma/index.js";
import { AppModule as UserModule } from "../../apps/user-service/dist/app.module.js";
import { createRequire } from "node:module";
import { PrismaClient } from "../../apps/event-service/generated/prisma/index.js";
import { AppModule } from "../../apps/event-service/dist/app.module.js";
import { transitionEvent } from "../../apps/event-service/dist/lifecycle.js";
import { EventDetails } from "../../apps/event-service/dist/event-details.js";

const url = new URL(process.env.WGMS_TEST_EVENT_URL);
assert.equal(url.hostname, "127.0.0.1");
assert.equal(url.username, "event_app");
assert.equal(url.pathname, "/wgms_event_db");
const db = new PrismaClient({ datasourceUrl: url.href });
const require = createRequire(new URL("../../apps/event-service/package.json", import.meta.url));
const { NestFactory } = require("@nestjs/core");
const actorId = randomUUID(),
  token = randomUUID();
const create = () =>
  db.weddingEvent.create({
    data: { ownerId: actorId, title: "Synthetic", coupleNames: ["A", "B"], startsAt: new Date() },
  });
const event = await create(),
  other = await create();
const userUrl = new URL(process.env.WGMS_TEST_USER_URL);
assert.equal(userUrl.hostname, "127.0.0.1");
assert.equal(userUrl.username, "user_app");
assert.equal(userUrl.pathname, "/wgms_user_db");
const users = new Users({ datasourceUrl: userUrl.href });
const role = (name) => users.role.findFirstOrThrow({ where: { name, scope: "EVENT" } });
await users.user.create({
  data: { id: actorId, emailNormalized: actorId + "@example.test", displayName: "Synthetic" },
});
const assignment = await users.eventAssignment.create({
  data: { eventId: event.id, userId: actorId, roleId: (await role("OWNER")).id },
});
Object.assign(process.env, {
  NODE_ENV: "test",
  DATABASE_URL: userUrl.href,
  INTERNAL_SERVICE_TOKEN: token,
  BROKER_URL: "",
});
const user = await NestFactory.create(UserModule, { logger: false, abortOnError: false });
await user.listen(0, "127.0.0.1");
Object.assign(process.env, { DATABASE_URL: url.href, USER_SERVICE_ORIGIN: await user.getUrl() });
const app = await NestFactory.create(AppModule, { logger: false, abortOnError: false });
try {
  await app.listen(0, "127.0.0.1");
  const origin = await app.getUrl();
  async function request(status, body, path = "", id = event.id, bearer = token) {
    const response = await fetch(origin + "/events/" + id + path, {
      method: body ? "PATCH" : "GET",
      headers: {
        authorization: "Bearer " + bearer,
        "x-actor-id": actorId,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
    });
    const result = await response.json();
    if (status) assert.equal(response.status, status, JSON.stringify(result.error));
    return { status: response.status, data: result.data };
  }
  await request(401, undefined, "", event.id, randomUUID());
  await verifyDirectory(origin, users, actorId, token, event, other, db);
  for (const path of ["", "/settings"]) {
    await request(403, undefined, path, other.id);
    await request(403, { expectedVersion: 1 }, path, other.id);
  }
  assert.equal((await request(200)).data.timezone, "Asia/Phnom_Penh");
  assert.deepEqual((await request(200, undefined, "/settings")).data.allowedCurrencies, [
    "KHR",
    "USD",
  ]);
  for (const invalid of [
    { title: " " },
    { timezone: "+07:00" },
    { timezone: "Fake/Place" },
    { startsAt: "2026-02-30T08:00:00Z" },
    { startsAt: "2027-01-01T03:00" },
    { eventId: other.id },
    { ownerId: actorId },
    { status: "ACTIVE" },
    {},
  ]) {
    await request(422, { expectedVersion: 1, ...invalid });
  }
  await request(422, { expectedVersion: 1, allowedCurrencies: ["EUR"] }, "/settings");
  await request(400, undefined, "?eventId=" + other.id);
  const input = {
    expectedVersion: 1,
    title: "Private title",
    timezone: "Asia/Tokyo",
    startsAt: "2027-04-01T09:30:00+09:00",
    contact: "Private contact",
  };
  await request(200, input);
  const read = (await request(200)).data;
  assert.equal(read.startsAt, "2027-04-01T00:30:00.000Z");
  assert.equal(read.timezone, input.timezone);
  assert.equal(read.title, input.title);
  assert.equal(read.settings, undefined);
  await request(409, input);
  const update = { expectedVersion: 2, allowedCurrencies: ["USD"] };
  await request(200, update, "/settings");
  assert.deepEqual((await request(200, undefined, "/settings")).data.allowedCurrencies, ["USD"]);
  const race = await Promise.all([
    request(null, { expectedVersion: 3, description: "A" }),
    request(null, { ...update, allowedCurrencies: ["KHR"], expectedVersion: 3 }, "/settings"),
  ]);
  assert.deepEqual(race.map((x) => x.status).sort(), [200, 409]);
  const outbox = await db.outboxEvent.findMany({ where: { aggregateId: event.id } });
  assert.equal(outbox.length, 3);
  assert(!JSON.stringify(outbox).includes("Private"));
  // Inject a failure after the update, at the outbox insert.
  const failing = db.$extends({
    query: {
      outboxEvent: {
        create() {
          throw new Error("synthetic audit failure");
        },
      },
    },
  });
  await assert.rejects(
    new EventDetails(failing).update(
      event.id,
      "metadata",
      { expectedVersion: 4, title: "Rollback" },
      actorId,
      randomUUID(),
    ),
    /synthetic audit failure/,
  );
  assert.equal((await request(200)).data.title, input.title);
  for (const [index, toStatus] of ["UPCOMING", "ACTIVE", "COMPLETED", "ARCHIVED"].entries()) {
    await transitionEvent(
      db,
      {
        correlationId: randomUUID(),
        currentAccess: async (eventId) => ({
          eventId,
          actorId,
          active: true,
          permissions: ["events.transition"],
          role: "OWNER",
        }),
        archiveReady: async () => true,
      },
      { eventId: event.id, toStatus, expectedVersion: 4 + index },
    );
  }
  await request(409, { ...input, expectedVersion: 8 });
  await request(409, { ...update, expectedVersion: 8 }, "/settings");
  await users.eventAssignment.update({
    where: { id: assignment.id },
    data: { roleId: (await role("VIEWER")).id },
  });
  await request(200);
  await request(403, input);
  await request(403, undefined, "/settings");
  await request(403, update, "/settings");
  await users.eventAssignment.update({
    where: { id: assignment.id },
    data: { status: "REVOKED", revokedAt: new Date() },
  });
  await request(403);
  await user.close();
  await request(503);
  console.log("WG-S3-03 Event HTTP and PostgreSQL verification passed");
} finally {
  await app.close();
  if (user.getHttpServer().listening) await user.close();
  await users.$disconnect();
  await db.$disconnect();
}
