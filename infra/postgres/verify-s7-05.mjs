import assert from "node:assert/strict";
import { randomUUID as uuid } from "node:crypto";
import { spawnSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { createRequire } from "node:module";
import { PrismaClient as Gift } from "../../apps/gift-service/generated/prisma/index.js";
import { PrismaClient as Audit } from "../../apps/audit-service/generated/prisma/index.js";
import { PrismaAuditStore } from "../../apps/audit-service/dist/infrastructure/persistence/prisma-audit.store.js";
import { normalizeIncomingAuditEnvelope } from "../../apps/audit-service/dist/domain/audit/audit-entry.entity.js";
import {
  createPrismaOutboxRelayAdapter,
  RabbitMqDomainPublisher,
  RabbitMqDomainConsumer,
  OutboxRelayRunner,
  buildOutboxWireEnvelope,
} from "../../packages/observability/dist/index.js";

function runtime(name) {
  const url = new URL(process.env["WGMS_TEST_" + name.toUpperCase() + "_URL"]);
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.username, name + "_app");
  assert.equal(url.pathname, "/wgms_" + name + "_db");
  assert.ok(!url.search || url.search === "?connection_limit=5");
  return url.href;
}
const broker = new URL(process.env.WGMS_TEST_BROKER_URL);
assert.equal(broker.protocol, "amqp:");
assert.equal(broker.hostname, "127.0.0.1");
assert.equal(broker.username, "wgms_local");
const gift = new Gift({ datasourceUrl: runtime("gift") });
const audit = new Audit({ datasourceUrl: runtime("audit") });
const store = new PrismaAuditStore({ getClient: () => audit });
const adapter = createPrismaOutboxRelayAdapter(() => gift);
const queueName = "wgms.audit.test." + uuid();
const routing = "gift.verified";
const publisher = new RabbitMqDomainPublisher(broker.href);
const relay = new OutboxRelayRunner(adapter, publisher);
const attempts = new Map(),
  dead = [],
  outcomes = [];
const poison = uuid(),
  transient = uuid();
let repaired = false;
let disconnected = false;
const consumer = new RabbitMqDomainConsumer({
  onDisconnect: () => {
    disconnected = true;
  },
  brokerUrl: broker.href,
  queueName,
  routingKeys: [routing],
  onMessage: async (body) => {
    const id = body.eventId;
    attempts.set(id, (attempts.get(id) ?? 0) + 1);
    if ((id === poison && !repaired) || (id === transient && attempts.get(id) < 3))
      throw new Error("simulated outage");
    const result = await store.recordAuditEntryIdempotently(normalizeIncomingAuditEnvelope(body));
    outcomes.push({ id, ...result });
  },
  onDeadLetter: (reason, id) => dead.push({ reason, id }),
});
async function waitFor(test) {
  for (let i = 0; i < 200; i++) {
    if (await test()) return;
    await delay(50);
  }
  assert.fail("Timed out waiting for broker delivery");
}
function replay(id) {
  return spawnSync(process.execPath, ["apps/audit-service/dist/replay.js", id], {
    env: {
      ...process.env,
      NODE_ENV: "test",
      BROKER_URL: broker.href,
      AUDIT_SERVICE_QUEUE: queueName,
    },
    timeout: 10000,
    windowsHide: true,
  }).status;
}
const require = createRequire(
  new URL("../../packages/observability/package.json", import.meta.url),
);
const { connect } = require("amqplib");
let observer;
try {
  assert.equal(await gift.outboxEvent.count(), 0, "Use fresh disposable databases");
  assert.equal(await audit.inboxEvent.count(), 0, "Use fresh disposable databases");
  const row = await gift.outboxEvent.create({
    data: {
      eventId: uuid(),
      eventIdScope: uuid(),
      aggregateId: uuid(),
      aggregateVersion: 2,
      eventType: routing,
      schemaVersion: 1,
      correlationId: uuid(),
      occurredAt: new Date(),
      payloadJson: { actorId: uuid(), safeChangeJson: { status: "VERIFIED", version: 2 } },
    },
  });
  const read = () => gift.outboxEvent.findUniqueOrThrow({ where: { id: row.id } });
  // No subscriber yet. A broker confirm on an unrouted message must not retire the row.
  assert.equal(await relay.flushOnce(new Date(Date.now() + 5000)), 0);
  const failed = await read();
  assert.equal(failed.publishedAt, null);
  assert.equal(failed.attemptCount, 1);
  await consumer.start();
  const start = new Date(failed.nextAttemptAt.getTime() + 1);
  const expiry = new Date(start.getTime() + 1000);
  const [one, two] = await Promise.all([
    adapter.leasePendingBatch(1, expiry, start),
    adapter.leasePendingBatch(1, expiry, start),
  ]);
  assert.equal(one.length + two.length, 1);
  await publisher.publish([...one, ...two][0]);
  // Simulate process death before markPublished. Reclaim with a fresh lease.
  const next = new Date(expiry.getTime() + 5000);
  const [again] = await adapter.leasePendingBatch(1, next, new Date(expiry.getTime() + 1));
  assert.equal(again.eventId, row.eventId);
  await adapter.markRetryFailed(row.id, 99, next, expiry);
  assert.equal(await adapter.markPublished(row.id, new Date(), expiry), false);
  assert.equal((await read()).attemptCount, 1);
  await publisher.publish(again);
  assert.equal(await adapter.markPublished(row.id, new Date(), next), true);
  await waitFor(() => outcomes.length === 2);
  assert.equal(outcomes.filter((o) => o.duplicate).length, 1);
  assert.equal(await audit.auditEntry.count({ where: { sourceEventId: row.eventId } }), 1);
  assert.equal(await audit.inboxEvent.count({ where: { eventId: row.eventId } }), 1);
  assert.equal(await relay.flushOnce(), 0);

  // An unrelated unique violation must roll back the inbox and surface to the consumer.
  const input = normalizeIncomingAuditEnvelope(
    buildOutboxWireEnvelope({ ...row, eventId: uuid() }),
  );
  const broken = new PrismaAuditStore({
    getClient: () =>
      audit.$extends({
        query: {
          auditEntry: {
            create() {
              throw Object.assign(new Error("unrelated constraint"), { code: "P2002" });
            },
          },
        },
      }),
  });
  await assert.rejects(broken.recordAuditEntryIdempotently(input), { code: "P2002" });
  assert.equal(await audit.inboxEvent.count({ where: { eventId: input.sourceEventId } }), 0);

  observer = await connect(broker.href);
  const channel = await observer.createConfirmChannel();
  const copy = await channel.assertQueue("", { exclusive: true });
  await channel.bindQueue(copy.queue, "wgms.domain.events", routing);
  await publisher.publish({ ...row, eventId: transient });
  await publisher.publish({ ...row, eventId: poison });
  await waitFor(() => dead.length === 1 && outcomes.some((o) => o.id === transient));
  assert.deepEqual(dead, [{ reason: "MAX_RETRIES_EXCEEDED", id: poison }]);
  assert.equal(attempts.get(transient), 3);
  assert.equal(attempts.get(poison), 3);
  assert.equal((await channel.checkQueue(copy.queue)).messageCount, 2);
  assert.equal(replay(uuid()), 1);
  assert.equal((await channel.checkQueue(queueName + ".dlq")).messageCount, 1);
  repaired = true;
  assert.equal(replay(poison), 0);
  await waitFor(() => outcomes.some((o) => o.id === poison));
  assert.equal(await audit.auditEntry.count({ where: { sourceEventId: poison } }), 1);
  assert.equal((await channel.checkQueue(copy.queue)).messageCount, 2);
  assert.equal((await channel.checkQueue(queueName + ".dlq")).messageCount, 0);
  // The first mandatory DLQ publish is unroutable. The subscriber must leave
  // the original unacked and restore the binding on reconnect.
  await channel.unbindQueue(queueName + ".dlq", "wgms.domain.dlx", queueName + ".dlq");
  channel.sendToQueue(queueName, Buffer.from("{"), { messageId: uuid() });
  await channel.waitForConfirms();
  await waitFor(() => dead.length === 2);
  assert.equal(disconnected, true);
  assert.equal(dead[1].reason, "MALFORMED_JSON");
  assert.equal((await channel.checkQueue(queueName + ".dlq")).messageCount, 1);
  console.log(
    "PASS WG-S7-05 unrouted publish, lease recovery, duplicate, rollback, bounded retries, DLQ and scoped replay",
  );
} finally {
  await Promise.all([
    consumer.stop(),
    relay.stop(),
    observer?.close(),
    gift.$disconnect(),
    audit.$disconnect(),
  ]);
}
