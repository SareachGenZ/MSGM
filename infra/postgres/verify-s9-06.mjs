import assert from "node:assert/strict";
import { randomUUID as uuid } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { RabbitMqDomainPublisher } from "../../packages/observability/dist/index.js";
import { Inbox } from "../../apps/notification-service/dist/inbox.js";
import { DeliveryWorker } from "../../apps/notification-service/dist/delivery.js";
import { NotificationConsumer } from "../../apps/notification-service/dist/notification-consumer.js";

export async function verifyNotifications({
  broker,
  userOrigin,
  internalToken,
  ids,
  evA,
  evB,
  url,
}) {
  const inbox = new Inbox({ DATABASE_URL: url }),
    { db } = inbox;
  const publisher = new RabbitMqDomainPublisher(broker);
  const userId = ids.ownerA;
  function event(eventType, scope = evA) {
    const aggregateId = uuid();
    return {
      eventType,
      eventId: uuid(),
      aggregateId,
      aggregateVersion: 1,
      eventIdScope: scope,
      occurredAt: new Date().toISOString(),
      correlationId: uuid(),
      schemaVersion: 1,
      payload: {
        actorId: eventType.startsWith("gift.") ? ids.ownerB : userId,
        collectorId: userId,
        invitationId: aggregateId,
        giftId: aggregateId,
        eventIdScope: scope,
        version: 1,
        guestName: "private fixture",
        effectiveAmount: "101.20",
        email: "ignored@example.test",
      },
    };
  }
  const where = (row) => ({ dedupeKey: "domain/" + row.eventId });
  const get = (row) => db.notification.findMany({ where: where(row), include: { attempts: true } });
  try {
    const rows = [
      event("auth.password_reset_requested", null),
      event("invitation.delivered"),
      event("rsvp.submitted"),
      event("gift.verified"),
      event("gift.rejected", evB),
    ];
    for (const row of [...rows, ...rows]) {
      const { payload, ...rest } = row;
      await publisher.publish({
        ...rest,
        occurredAt: new Date(row.occurredAt),
        payloadJson: payload,
      });
    }
    const filter = { where: { eventId: { in: rows.map((row) => row.eventId) } } };
    for (let i = 0; i < 200 && (await db.notificationReceipt.count(filter)) < rows.length; i++)
      await delay(50);
    assert.equal(await db.notificationReceipt.count(filter), rows.length);
    for (const [i, template] of [
      "PASSWORD_RESET",
      "INVITATION_DELIVERY",
      "RSVP_SUBMITTED",
      "GIFT_VERIFIED",
    ].entries()) {
      const results = await get(rows[i]);
      assert.equal(results.length, 1, template);
      assert.equal(results[0].template, template);
      assert.equal(results[0].userId, userId);
      assert.deepEqual(results[0].safePayload, {});
      assert.equal(results[0].attempts.length, 0);
    }
    assert.equal((await get(rows[4])).length, 0);
    // Call the handler with an unscheduled worker. Only the injected transport can run here.
    const env = {
      USER_SERVICE_ORIGIN: userOrigin,
      INTERNAL_SERVICE_TOKEN: internalToken,
      NOTIFICATION_EMAIL_ENABLED: "true",
      EMAIL_FROM: "sender@example.test",
      RESEND_API_KEY: "re_fixture",
    };
    const worker = new DeliveryWorker(env, inbox),
      consumer = new NotificationConsumer(env, inbox, worker);
    const row = event("gift.verified");
    const kind = "GIFT_VERIFIED";
    await db.notificationPreference.upsert({
      where: { userId_channel_kind: { userId, channel: "IN_APP", kind } },
      create: { userId, kind, channel: "IN_APP", enabled: false },
      update: { enabled: false },
    });
    // WG-S9-05 enabled email for this recipient and template.
    const failing = new NotificationConsumer(env, inbox, {
      schedule: async () => {
        throw new Error("fixture rollback");
      },
    });
    await assert.rejects(failing.consume(row), /fixture rollback/);
    assert.equal(await db.notificationReceipt.count({ where: { eventId: row.eventId } }), 0);
    assert.equal((await get(row)).length, 0);
    await Promise.all([consumer.consume(row), consumer.consume(row)]);
    const [saved] = await get(row);
    assert.equal(saved.inApp, false);
    assert.equal(saved.attempts.length, 1);
    assert.equal(
      (await inbox.list(userId, async () => ["gifts.read"], { limit: 100 })).data.some(
        (item) => item.id === saved.id,
      ),
      false,
    );
    await db.notificationPreference.update({
      where: { userId_channel_kind: { userId, channel: "IN_APP", kind } },
      data: { enabled: true },
    });
    await consumer.consume(row);
    assert.equal((await get(row))[0].inApp, false);
    const calls = [];
    await worker.runOne(async (_, options) => {
      calls.push(JSON.parse(options.body));
      return Response.json({ id: uuid() });
    });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].text, "Gift verified. Sign in to WGMS to review your notifications.");
    assert.ok(!JSON.stringify(calls).includes("ignored@example.test"));
    await consumer.consume(row);
    assert.equal((await get(row))[0].attempts.length, 1);
    console.log(
      "PASS WG-S9-06 RabbitMQ replay, isolation, atomic scheduling, email-only privacy and fixed text",
    );
  } finally {
    await publisher.close();
    await db.$disconnect();
  }
}
