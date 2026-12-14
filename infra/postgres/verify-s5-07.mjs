import assert from "node:assert/strict";
import { randomUUID as uuid } from "node:crypto";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { setTimeout as sleep } from "node:timers/promises";
import { PrismaClient } from "../../apps/gift-service/generated/prisma/index.js";
import { GiftSubmission } from "../../apps/gift-service/dist/submission.js";
import { parseServiceEnv } from "../../apps/gift-service/dist/config/env.js";
import { fileReferences } from "../../apps/gift-service/dist/file-references.js";
import { GiftRelay } from "../../apps/gift-service/dist/gift-relay.js";
import {
  OutboxRelayRunner,
  RabbitMqDomainPublisher,
  createPrismaOutboxRelayAdapter,
} from "../../packages/observability/dist/index.js";

const url = new URL(process.env.WGMS_TEST_GIFT_URL);
assert.equal(url.hostname, "127.0.0.1");
assert.equal(url.username, "gift_app");
assert.equal(url.pathname, "/wgms_gift_db");
assert.ok(!url.search || url.search === "?connection_limit=5");
const db = new PrismaClient({ datasourceUrl: url.href });
const eventId = uuid(),
  actorId = uuid(),
  token = uuid();
const context = { eventId, actorId, idempotencyKey: uuid(), correlationId: uuid() };
const fileIds = [uuid(), uuid()].sort();
const draft = {
  guestId: uuid(),
  sessionId: uuid(),
  collectedAt: new Date().toISOString(),
  type: "PHYSICAL",
  description: "Private fixture",
  estimateAmount: "1.20",
  estimateCurrency: "USD",
  fileIds,
};
const access = async (scope) => ({ ...scope, canAttach: true, allowedCurrencies: ["USD"] });
const valid = fileIds.map((fileId) => ({
  fileId,
  eventId,
  actorId,
  submissionKey: context.idempotencyKey,
  ownerType: "GIFT",
  status: "READY",
  mimeType: "image/png",
  sizeBytes: 100,
  expiresAt: new Date(Date.now() + 60000).toISOString(),
}));
let data = [],
  calls = 0;
const server = createServer(async (req, res) => {
  calls++;
  assert.equal(req.method, "POST");
  assert.equal(req.url, "/internal/events/" + eventId + "/gift-files/validate");
  assert.equal(req.headers.authorization, "Bearer " + token);
  assert.equal(req.headers["x-correlation-id"], context.correlationId);
  let raw = "";
  for await (const chunk of req) raw += chunk;
  assert.deepEqual(JSON.parse(raw), { actorId, submissionKey: context.idempotencyKey, fileIds });
  res.end(JSON.stringify({ data }));
});
const status = (code) => (err) => err.getStatus?.() === code;
async function counts(n) {
  for (const table of [db.gift, db.giftRevision, db.idempotencyRecord])
    assert.equal(await table.count({ where: { eventId } }), n);
  assert.equal(await db.giftAttachment.count({ where: { eventId } }), 2 * n);
  assert.equal(await db.outboxEvent.count({ where: { eventIdScope: eventId } }), n);
}
try {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const check = fileReferences(
    parseServiceEnv({
      FILE_SERVICE_ORIGIN: "http://127.0.0.1:" + server.address().port,
      INTERNAL_SERVICE_TOKEN: token,
    }),
  );
  const service = new GiftSubmission(db, access, check);
  await assert.rejects(
    new GiftSubmission(
      db,
      async (scope) => ({ ...(await access(scope)), canAttach: false }),
      check,
    ).submit(context, draft),
    status(403),
  );
  await assert.rejects(
    service.submit(context, { ...draft, fileIds: [fileIds[0], fileIds[0]] }),
    status(422),
  );
  assert.equal(calls, 0);
  for (data of [
    [],
    [valid[0]],
    [valid[0], valid[0]],
    [{ ...valid[0], eventId: uuid() }, valid[1]],
  ]) {
    await assert.rejects(service.submit(context, draft), status(422));
  }
  data = valid;
  const failing = db.$extends({
    query: {
      outboxEvent: {
        create() {
          throw new Error("forced outbox failure");
        },
      },
    },
  });
  await assert.rejects(
    new GiftSubmission(failing, access, check).submit(context, draft),
    /forced outbox failure/,
  );
  await counts(0);
  const receipt = await service.submit(context, draft);
  const priorCalls = calls;
  data = [];
  assert.deepEqual(
    await service.submit(context, { ...draft, fileIds: [...fileIds].reverse() }),
    receipt,
  );
  await assert.rejects(service.submit(context, { ...draft, fileIds: [uuid()] }), status(409));
  assert.equal(calls, priorCalls);
  await counts(1);
  const links = await db.giftAttachment.findMany({ where: { eventId, giftId: receipt.id } });
  assert.deepEqual(links.map((link) => link.fileId).sort(), fileIds);
  await assert.rejects(
    db.giftAttachment.create({ data: { eventId: uuid(), giftId: receipt.id, fileId: uuid() } }),
    { code: "P2003" },
  );
  const message = await db.outboxEvent.findFirstOrThrow({ where: { aggregateId: receipt.id } });
  assert.equal(message.eventType, "gift.submitted");
  assert.equal(message.payloadJson.attachmentCount, 2);
  for (const secret of [...fileIds, draft.description, context.idempotencyKey])
    assert.ok(!JSON.stringify(message).includes(secret));
  console.log("Gift attachment validation, rollback, replay and outbox passed");
  if (process.env.WGMS_TEST_BROKER_URL) await verifyDelivery(message);
} finally {
  server.close();
  await db.$disconnect();
}

async function waitFor(get) {
  for (let i = 0; i < 100; i++) {
    const result = await get();
    if (result) return result;
    await sleep(100);
  }
  assert.fail("Timed out waiting for delivery");
}

async function verifyDelivery(message) {
  const broker = new URL(process.env.WGMS_TEST_BROKER_URL);
  const audit = new URL(process.env.WGMS_TEST_AUDIT_URL);
  assert.equal(broker.hostname, "127.0.0.1");
  assert.equal(broker.username, "wgms_test");
  assert.equal(audit.hostname, "127.0.0.1");
  assert.equal(audit.username, "audit_app");
  assert.equal(audit.pathname, "/wgms_audit_db");
  assert.equal(audit.search, "");
  assert.equal(
    await db.outboxEvent.count(),
    1,
    "Use a fresh, isolated Gift database for relay tests",
  );
  const read = () => db.outboxEvent.findUniqueOrThrow({ where: { id: message.id } });
  const offline = new OutboxRelayRunner(
    createPrismaOutboxRelayAdapter(() => db),
    {
      async publish() {
        throw new Error("offline");
      },
      async close() {},
    },
  );
  assert.equal(await offline.flushOnce(), 0);
  await offline.stop();
  const failed = await read();
  assert.equal(failed.publishedAt, null);
  assert.equal(failed.attemptCount, 1);
  const settings = {
    NODE_ENV: "test",
    AUDIT_SERVICE_QUEUE: "wgms.audit." + uuid(),
    BROKER_URL: broker.href,
  };
  const relay = new GiftRelay(
    db,
    parseServiceEnv({ ...settings, DATABASE_URL: url.href, OUTBOX_RELAY_INTERVAL_MS: "100" }),
  );
  relay.onModuleInit();
  try {
    await waitFor(async () => (await read()).publishedAt);
  } finally {
    await relay.onModuleDestroy();
  }
  // Both deliveries must survive the consumer starting late.
  const publisher = new RabbitMqDomainPublisher(broker.href);
  try {
    await publisher.publish(message);
  } finally {
    await publisher.close();
  }
  Object.assign(process.env, settings, { DATABASE_URL: audit.href });
  const require = createRequire(new URL("../../apps/audit-service/package.json", import.meta.url));
  const { NestFactory } = require("@nestjs/core");
  const { AppModule } = await import("../../apps/audit-service/dist/app.module.js");
  const { AuditPrismaService } =
    await import("../../apps/audit-service/dist/infrastructure/persistence/prisma.service.js");
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: false,
    abortOnError: false,
  });
  try {
    const client = app.get(AuditPrismaService).getClient();
    const where = { sourceEventId: message.eventId };
    const entry = await waitFor(() => client.auditEntry.findUnique({ where }));
    assert.equal(entry.action, "gift.submitted");
    assert.equal(entry.actorId, actorId);
    assert.equal(entry.resourceId, message.aggregateId);
    assert.equal(entry.eventId, eventId);
    assert.deepEqual(entry.safeChangeJson, {
      type: "PHYSICAL",
      status: "PENDING",
      attachmentCount: 2,
    });
    assert.equal(await client.inboxEvent.count({ where: { eventId: message.eventId } }), 1);
    assert.equal(await client.auditEntry.count({ where }), 1);
    console.log("Gift retry, RabbitMQ delivery and redacted Audit entry passed");
  } finally {
    await app.close();
  }
}
