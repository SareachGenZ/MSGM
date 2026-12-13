import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { PrismaClient as Events } from "../../apps/event-service/generated/prisma/index.js";
import { PrismaClient as Users } from "../../apps/user-service/generated/prisma/index.js";
import { OwnerProvisioner } from "../../apps/event-service/dist/provisioning.js";
import { UserOwnerClient } from "../../apps/event-service/dist/owner-client.js";
import { AppModule } from "../../apps/user-service/dist/app.module.js";

// Run only on the disposable migration-test cluster. The two clients below are
// for synthetic setup and independent assertions, never service communication.
function runtime(service) {
  const url = new URL(process.env["WGMS_TEST_" + service.toUpperCase() + "_URL"]);
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.username, service + "_app");
  assert.equal(url.pathname, "/wgms_" + service + "_db");
  return url.href;
}
const events = new Events({ datasourceUrl: runtime("event") });
const users = new Users({ datasourceUrl: runtime("user") });
const token = randomBytes(32).toString("hex");
Object.assign(process.env, {
  NODE_ENV: "test",
  DATABASE_URL: runtime("user"),
  INTERNAL_SERVICE_TOKEN: token,
  BROKER_URL: "",
});
const requireUser = createRequire(new URL("../../apps/user-service/package.json", import.meta.url));
const { NestFactory } = requireUser("@nestjs/core");
const app = await NestFactory.create(AppModule, { logger: false, abortOnError: false });
try {
  await app.listen(0, "127.0.0.1");
  const client = new UserOwnerClient(await app.getUrl(), token);
  const service = new OwnerProvisioner(events, client);
  const ownerId = randomUUID();
  const context = { actorId: ownerId, correlationId: randomUUID(), idempotencyKey: randomUUID() };
  const draft = {
    title: "Synthetic wedding",
    coupleNames: ["A", "B"],
    startsAt: "2030-01-01T08:00:00Z",
  };
  await users.user.create({
    data: { id: ownerId, emailNormalized: ownerId + "@example.test", displayName: "Synthetic" },
  });
  await assert.rejects(service.create(context, draft), /denied/);
  assert.equal(await events.ownerProvisioning.count({ where: { ownerId } }), 0);
  const role = await users.role.findFirstOrThrow({
    where: { name: "PLATFORM_ADMIN", scope: "PLATFORM" },
  });
  await users.platformRole.create({ data: { userId: ownerId, roleId: role.id } });
  await assert.rejects(service.create(context, { ...draft, ownerId: randomUUID() }), /Invalid/);

  // User commits, but the caller loses the acknowledgement before event publication.
  const interrupted = new OwnerProvisioner(events, {
    authorize: client.authorize.bind(client),
    async assign(...args) {
      await client.assign(...args);
      throw new Error("connection lost");
    },
  });
  await assert.rejects(interrupted.create(context, draft), /connection lost/);
  const { eventId } = await events.ownerProvisioning.findFirstOrThrow({ where: { ownerId } });
  const invisible = async (id) => {
    assert.equal(await events.weddingEvent.count({ where: { id } }), 0);
    assert.equal(await events.outboxEvent.count({ where: { aggregateId: id } }), 0);
  };
  await invisible(eventId);
  const otherId = randomUUID();
  await users.user.create({
    data: { id: otherId, emailNormalized: otherId + "@example.test", displayName: "Other user" },
  });
  await assert.rejects(client.assign(eventId, otherId, randomUUID()), /unavailable/);
  const before = await users.user.findUniqueOrThrow({ where: { id: ownerId } });
  await users.user.update({ where: { id: ownerId }, data: { status: "DISABLED" } });
  assert.equal((await service.reconcile()).failed, 1);
  await invisible(eventId);
  await users.user.update({ where: { id: ownerId }, data: { status: "ACTIVE" } });
  await Promise.all([service.reconcile(), service.create(context, draft)]);
  assert.deepEqual(await service.create(context, draft), { eventId });
  await assert.rejects(service.create(context, { ...draft, title: "Changed" }), /Idempotency/);
  assert.equal(
    (await users.user.findUniqueOrThrow({ where: { id: ownerId } })).authzVersion,
    before.authzVersion,
  );
  assert.equal(await users.eventAssignment.count({ where: { eventId } }), 1);
  assert.equal(await users.outboxEvent.count({ where: { eventIdScope: eventId } }), 1);
  assert.equal(
    (await events.weddingEvent.findUniqueOrThrow({ where: { id: eventId } })).ownerId,
    ownerId,
  );
  assert.equal(
    (await events.ownerProvisioning.findUniqueOrThrow({ where: { eventId } })).draft,
    null,
  );
  const messages = await events.outboxEvent.findMany({ where: { aggregateId: eventId } });
  assert.equal(messages.length, 1);
  assert.equal(messages[0].eventType, "event.created");
  assert.equal(messages[0].correlationId, context.correlationId);
  assert.ok(!JSON.stringify(messages).includes(draft.title));
  const unavailable = new OwnerProvisioner(events, {
    authorize: client.authorize.bind(client),
    async assign() {
      throw new Error("offline");
    },
  });
  await assert.rejects(
    unavailable.create({ ...context, idempotencyKey: randomUUID() }, draft),
    /offline/,
  );
  const staged = await events.ownerProvisioning.findFirstOrThrow({
    where: { ownerId, assignmentId: null },
  });
  await invisible(staged.eventId);
  assert.equal(await users.eventAssignment.count({ where: { eventId: staged.eventId } }), 0);
  assert.deepEqual(await service.reconcile(), { scanned: 1, failed: 0 });
  assert.equal(await events.weddingEvent.count({ where: { id: staged.eventId } }), 1);
  const concurrent = { ...context, idempotencyKey: randomUUID() };
  const [a, b] = await Promise.all([
    service.create(concurrent, draft),
    service.create(concurrent, draft),
  ]);
  assert.deepEqual(a, b);
  assert.equal(await events.outboxEvent.count({ where: { aggregateId: a.eventId } }), 1);

  await assert.rejects(
    interrupted.create({ ...context, idempotencyKey: randomUUID() }, draft),
    /connection lost/,
  );
  const pending = await events.ownerProvisioning.findFirstOrThrow({
    where: { ownerId, assignmentId: null },
  });
  await users.eventAssignment.updateMany({
    where: { eventId: pending.eventId },
    data: { status: "REVOKED", revokedAt: new Date() },
  });
  assert.equal((await service.reconcile()).failed, 1);
  await invisible(pending.eventId);
  assert.equal(
    await users.eventAssignment.count({ where: { eventId: pending.eventId, status: "ACTIVE" } }),
    0,
  );
  console.log(
    "PASS WG-S3-02 authorization, lost response, retry, concurrency, outbox and revocation",
  );
} finally {
  await app.close();
  await Promise.all([users.$disconnect(), events.$disconnect()]);
}
