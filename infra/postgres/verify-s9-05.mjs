import assert from "node:assert/strict";
import { createHmac, randomUUID as uuid } from "node:crypto";
import { Inbox } from "../../apps/notification-service/dist/inbox.js";
import { DeliveryWorker } from "../../apps/notification-service/dist/delivery.js";

export async function verifyMail({
  webhookSecret,
  gatewayOrigin,
  userOrigin,
  internalToken,
  evA,
  evB,
  ids,
  url,
}) {
  const inbox = new Inbox({ DATABASE_URL: url });
  const { db } = inbox;
  const worker = new DeliveryWorker(
    {
      NOTIFICATION_EMAIL_ENABLED: "true",
      USER_SERVICE_ORIGIN: userOrigin,
      INTERNAL_SERVICE_TOKEN: internalToken,
      RESEND_API_KEY: "re_fixture",
      RESEND_VERIFIED_DOMAIN: "example.test",
      EMAIL_FROM: "sender@example.test",
    },
    inbox,
  );
  const userId = ids.ownerA,
    template = "GIFT_VERIFIED";
  async function queue(eventId = evA) {
    const { id } = await db.notification.create({
      data: { userId, eventId, template, dedupeKey: uuid() },
    });
    await Promise.all([worker.schedule(id), worker.schedule(id)]);
    return id;
  }
  const history = (notificationId) =>
    db.deliveryAttempt.findMany({ where: { notificationId }, orderBy: { attemptNo: "asc" } });
  const advance = (notificationId) =>
    db.deliveryAttempt.updateMany({
      where: { notificationId, status: "QUEUED" },
      data: { nextAttemptAt: new Date(0) },
    });
  const providerId = uuid(),
    calls = [];
  const offline = async (_, options) => {
    calls.push(options);
    throw new Error("offline");
  };
  async function callback(type, id = "msg_" + uuid(), age = 0, suffix = "") {
    const timestamp = String(Math.floor(Date.now() / 1000) - age);
    const body = JSON.stringify({ type, data: { email_id: providerId } }, null, 2);
    const mac = createHmac("sha256", Buffer.from(webhookSecret.slice(6), "base64"))
      .update(id + "." + timestamp + "." + body)
      .digest("base64");
    return (
      await fetch(gatewayOrigin + "/api/v1/webhooks/resend", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "svix-id": id,
          "svix-timestamp": timestamp,
          "svix-signature": "v1," + mac,
        },
        body: body + suffix,
      })
    ).status;
  }
  try {
    const disabled = await queue();
    await worker.runOne(offline);
    assert.equal((await history(disabled))[0].failureCode, "EMAIL_DISABLED");
    await db.notificationPreference.create({
      data: { userId, channel: "EMAIL", kind: template, enabled: true },
    });
    const denied = await queue(evB);
    await worker.runOne(offline);
    assert.equal((await history(denied))[0].failureCode, "RECIPIENT_UNAVAILABLE");
    assert.equal(calls.length, 0);
    const id = await queue();
    await Promise.all([worker.runOne(offline), worker.runOne(offline)]);
    assert.equal(calls.length, 1);
    assert.deepEqual(
      (await history(id)).map((x) => x.status),
      ["RETRY_SCHEDULED", "QUEUED"],
    );
    await advance(id);
    await worker.runOne(async (_, options) => {
      calls.push(options);
      return Response.json({ id: providerId });
    });
    assert.equal((await history(id))[1].status, "ACCEPTED");
    assert.equal(calls[0].headers["Idempotency-Key"], "notification/" + id);
    assert.equal(calls[0].headers["Idempotency-Key"], calls[1].headers["Idempotency-Key"]);
    assert.ok(calls[0].body === calls[1].body && !calls[0].body.includes(evA));
    const msg = "msg_" + uuid();
    assert.equal(await callback("email.delivered", msg, 0, " "), 401);
    assert.equal(await callback("email.delivered", msg, 310), 401);
    assert.equal(await db.resendReceipt.count({ where: { providerId } }), 0);
    for (let i = 0; i < 2; i++) assert.equal(await callback("email.delivered", msg), 204);
    assert.equal(await db.resendReceipt.count({ where: { providerId } }), 1);
    assert.equal(await callback("email.sent"), 204);
    assert.equal((await history(id))[1].status, "DELIVERED");
    assert.equal(await callback("email.bounced"), 204);
    assert.equal((await history(id))[1].status, "BOUNCED");
    const failed = await queue();
    for (let i = 0; i < 7; i++) {
      await advance(failed);
      await worker.runOne(offline);
    }
    const attempts = await history(failed);
    assert.equal(attempts.length, 6);
    assert.equal(attempts.at(-1).status, "FAILED");
    assert.equal(calls.length, 8);
    assert.ok(
      calls.slice(2).every((c) => c.headers["Idempotency-Key"] === "notification/" + failed),
    );
    console.log("WG-S9-05 delivery, outage and signed callbacks passed");
  } finally {
    await db.$disconnect();
  }
}
