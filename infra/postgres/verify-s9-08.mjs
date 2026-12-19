import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { PrismaClient as Gift } from "../../apps/gift-service/generated/prisma/index.js";
import { PrismaClient as Reporting } from "../../apps/reporting-service/generated/prisma/index.js";
import { applyProjection } from "../../apps/reporting-service/dist/projections.js";
import { Inbox } from "../../apps/notification-service/dist/inbox.js";
import { DeliveryWorker } from "../../apps/notification-service/dist/delivery.js";
import { NotificationConsumer } from "../../apps/notification-service/dist/notification-consumer.js";
import {
  RabbitMqDomainPublisher,
  RabbitMqDomainConsumer,
} from "../../packages/observability/dist/index.js";

// Called only by the disposable, loopback-validated signed-in fixture.
export async function verifyGiftOutage({
  broker,
  userOrigin,
  internalToken,
  webOrigin,
  webOwnerA,
  webCollector,
  eventId,
  guestId,
  collectorId,
  giftUrl,
  reportingUrl,
  notificationUrl,
}) {
  async function request(path, user, body, status = 200) {
    const res = await fetch(webOrigin + "/api/bff/" + path, {
      method: body ? "POST" : "GET",
      redirect: "error",
      headers: {
        cookie: user.cookie,
        "x-wgms-partition": user.partition,
        origin: webOrigin,
        "content-type": "application/json",
        "idempotency-key": randomUUID(),
      },
      body: JSON.stringify(body),
    });
    assert.equal(res.status, status, path);
    return (await res.json()).data;
  }
  const desks = await request("collection/" + eventId + "/list", webOwnerA);
  const desk = desks.find((d) => d.name === "Welcome desk" && d.status === "OPEN");
  assert.ok(desk, "Expected the open synthetic welcome desk");
  const amount = "31.75";
  const gift = await request(
    "gifts/" + eventId + "/list",
    webCollector,
    {
      sessionId: desk.id,
      guestId,
      type: "CASH",
      currency: "USD",
      amount,
      collectedAt: new Date().toISOString(),
    },
    201,
  );
  await request("verification/" + eventId + "/gifts/" + gift.id + "/decisions", webOwnerA, {
    expectedVersion: gift.version,
    decision: "VERIFY",
    reason: null,
  });

  const ledger = new Gift({ datasourceUrl: giftUrl });
  const reporting = new Reporting({ datasourceUrl: reportingUrl });
  const env = {
    DATABASE_URL: notificationUrl,
    BROKER_URL: broker,
    USER_SERVICE_ORIGIN: userOrigin,
    INTERNAL_SERVICE_TOKEN: internalToken,
    NOTIFICATION_EMAIL_ENABLED: "true",
    EMAIL_FROM: "sender@example.test",
    RESEND_API_KEY: "re_fixture",
  };
  const inbox = new Inbox(env),
    { db } = inbox;
  // Never start the poll timer. Every dispatch below uses an injected fake provider.
  const worker = new DeliveryWorker(env, inbox);
  const publisher = new RabbitMqDomainPublisher(broker);
  const outcomes = [];
  let deliveries = 0;
  class ObservedConsumer extends NotificationConsumer {
    async consume(message) {
      await super.consume(message);
      if (message.aggregateId === gift.id) deliveries++;
    }
  }
  const notifications = new ObservedConsumer(env, inbox, worker);
  // Observe both completed callbacks, including the duplicate, before asserting effects.
  const reports = new RabbitMqDomainConsumer({
    brokerUrl: broker,
    queueName: "wgms.test.s908.reporting",
    routingKeys: ["gift.verified"],
    onMessage: async (message) => {
      if (message.aggregateId === gift.id) outcomes.push(await applyProjection(reporting, message));
    },
  });
  try {
    const readGift = () =>
      ledger.gift.findUniqueOrThrow({
        where: { id: gift.id },
        include: { effectiveRevision: true },
      });
    const committed = await readGift();
    assert.equal(committed.status, "VERIFIED");
    assert.equal(committed.collectorId, collectorId);
    assert.equal(committed.effectiveRevision.amount.toFixed(2), amount);
    const event = await ledger.outboxEvent.findFirstOrThrow({
      where: {
        aggregateId: gift.id,
        eventIdScope: eventId,
        eventType: "gift.verified",
        aggregateVersion: committed.version,
      },
    });
    const key = { userId: collectorId, kind: "GIFT_VERIFIED", channel: "EMAIL" };
    await db.notificationPreference.create({ data: { ...key, enabled: true } });
    await reports.start();
    // Deliver while Notification is still offline. WG-S9-06 established its durable binding.
    await publisher.publish(event);
    await publisher.publish(event);
    await notifications.onModuleInit();
    async function waitForCopies(n) {
      for (let i = 0; i < 200 && (outcomes.length < n || deliveries < n); i++) await delay(50);
      assert.equal(deliveries, n, "Notification deliveries");
      assert.equal(outcomes.length, n, "Reporting deliveries");
    }
    await waitForCopies(2);
    assert.deepEqual(outcomes.slice().sort(), ["applied", "duplicate"]);
    const where = { dedupeKey: "domain/" + event.eventId };
    const rows = await db.notification.findMany({ where });
    assert.equal(rows.length, 1);
    const notice = rows[0];
    assert.equal(notice.userId, collectorId);
    assert.equal(notice.eventId, eventId);
    assert.equal(notice.template, "GIFT_VERIFIED");
    assert.deepEqual(notice.safePayload, {});
    const attempts = () =>
      db.deliveryAttempt.findMany({
        where: { notificationId: notice.id },
        orderBy: { attemptNo: "asc" },
      });
    assert.equal((await attempts()).length, 1);
    const calls = [];
    const offline = async (_, options) => {
      calls.push(options);
      return new Response(null, { status: 503 });
    };
    const start = Date.now();
    await worker.runOne(offline);
    const [failure, retry] = await attempts();
    assert.equal(failure.failureCode, "HTTP_503");
    assert.equal(failure.status, "RETRY_SCHEDULED");
    assert.equal(retry.status, "QUEUED");
    assert.ok(retry.nextAttemptAt.getTime() >= start + 60000);
    assert.equal(retry.attemptNo, 2);
    assert.deepEqual(await readGift(), committed);
    await worker.runOne(offline);
    assert.equal(calls.length, 1, "Retry must wait for its scheduled time");
    // Advance only the synthetic attempt. Recovery reuses the original message and key.
    await db.deliveryAttempt.update({
      where: { id: retry.id },
      data: { nextAttemptAt: new Date(0) },
    });
    const providerId = randomUUID();
    const recovered = async (_, options) => {
      calls.push(options);
      return Response.json({ id: providerId });
    };
    await worker.runOne(recovered);
    await publisher.publish(event);
    await waitForCopies(3);
    await worker.runOne(recovered);
    assert.equal(calls.length, 2);
    assert.equal(calls[0].headers["Idempotency-Key"], "notification/" + notice.id);
    assert.equal(calls[1].headers["Idempotency-Key"], calls[0].headers["Idempotency-Key"]);
    assert.ok(calls[0].body === calls[1].body && !calls[0].body.includes(amount));
    assert.equal(outcomes[2], "duplicate");
    assert.equal(await db.notification.count({ where }), 1);
    assert.equal(await db.notificationReceipt.count({ where: { eventId: event.eventId } }), 1);
    const final = await attempts();
    assert.deepEqual(
      final.map((a) => a.status),
      ["RETRY_SCHEDULED", "ACCEPTED"],
    );
    assert.equal(final[1].providerId, providerId);
    assert.equal(await reporting.inboxEvent.count({ where: { eventId: event.eventId } }), 1);
    const projection = await reporting.giftProjection.findUniqueOrThrow({
      where: { giftId: gift.id },
    });
    assert.equal(projection.aggregateVersion, committed.version);
    assert.equal(projection.status, "VERIFIED");
    assert.equal(projection.effectiveAmount.toFixed(2), amount);
    assert.deepEqual(await readGift(), committed);
    console.log(
      "PASS WG-S9-08 AT-08 verified gift survived notification downtime, HTTP 503, scheduled retry and recovery",
    );
    console.log(
      "PASS WG-S9-08 AT-09 three broker deliveries, one projection, one notification and one provider acceptance",
    );
  } finally {
    await Promise.all([notifications.onModuleDestroy(), reports.stop(), publisher.close()]);
    await Promise.all([ledger.$disconnect(), reporting.$disconnect(), db.$disconnect()]);
  }
}
