import assert from "node:assert/strict";
import { randomUUID as uuid } from "node:crypto";
import { writeSession } from "../../apps/collection-service/dist/sessions.js";
import { transitionEvent } from "../../apps/event-service/dist/lifecycle.js";
import { SERVICE_ENV_TOKEN } from "../../apps/gift-service/dist/config/env.js";
import { GiftSubmission } from "../../apps/gift-service/dist/submission.js";
import { submissionAccess } from "../../apps/gift-service/dist/submission-access.js";

// Separate wedding so the parent fixture retains its exact ledger counts.
export async function verifyClosure({ db, app, actorId, roleId, draft }) {
  const eventId = uuid(),
    ownerId = uuid();
  await db.event.weddingEvent.create({
    data: {
      id: eventId,
      ownerId,
      title: "Closure",
      coupleNames: ["A", "B"],
      startsAt: new Date(),
    },
  });
  await db.user.eventAssignment.create({ data: { eventId, userId: actorId, roleId } });
  const guest = await db.guest.guest.create({
    data: { eventId, name: "Test", normalizedName: "test" },
  });
  const owner = { actorId: ownerId, eventId, correlationId: uuid() };
  const change = (expectedVersion, toStatus, reason, ready = false) =>
    transitionEvent(
      db.event,
      {
        currentAccess: async () => ({
          eventId,
          actorId: ownerId,
          active: true,
          role: "OWNER",
          permissions: ["events.transition"],
        }),
        correlationId: uuid(),
        archiveReady: async () => ready,
      },
      { eventId, expectedVersion, toStatus, reason },
    );
  await change(1, "UPCOMING");
  await change(2, "ACTIVE");
  const live = app.get(GiftSubmission);
  const check = submissionAccess(app.get(SERVICE_ENV_TOKEN));
  const denied = async (ctx, input) => {
    for (const idempotencyKey of [ctx.idempotencyKey, uuid()]) {
      await assert.rejects(
        live.submit({ ...ctx, idempotencyKey }, input),
        (e) => e.getStatus?.() === 403,
      );
    }
  };

  for (const closure of ["session", "event"]) {
    const desk = await db.collection.collectionSession.create({
      data: { eventId, name: closure, status: "OPEN", openedAt: new Date() },
    });
    await db.collection.collectorAssignment.create({
      data: { eventId, sessionId: desk.id, userId: actorId, status: "ACTIVE" },
    });
    const ctx = { eventId, actorId, correlationId: uuid(), idempotencyKey: uuid() };
    const input = { ...draft, guestId: guest.id, sessionId: desk.id };
    // Interleave after live admission and before Gift writes, without timing sleeps.
    const inFlight = new GiftSubmission(db.gift, async (...args) => {
      const admission = await check(...args);
      assert.ok(admission);
      if (closure === "session") {
        await writeSession(db.collection, owner, {
          action: "CLOSE",
          sessionId: desk.id,
          expectedVersion: desk.version,
        });
      } else {
        await change(3, "COMPLETED");
        await assert.rejects(change(4, "ARCHIVED"), (e) => e.getStatus?.() === 409);
      }
      await denied(ctx, input);
      return admission;
    });
    const receipt = await inFlight.submit(ctx, input);
    await denied(ctx, input);
    assert.equal(await db.gift.gift.count({ where: { eventId, sessionId: desk.id } }), 1);
    assert.equal(
      await db.gift.outboxEvent.count({
        where: { eventIdScope: eventId, aggregateId: receipt.id, eventType: "gift.submitted" },
      }),
      1,
    );
    if (closure === "event") {
      // Simulated readiness only. Production archive remains fail-closed under D07.
      await change(4, "ARCHIVED", undefined, true);
      await denied(ctx, input);
      await assert.rejects(change(5, "COMPLETED"), (e) => e.getStatus?.() === 400);
      const reason = "Synthetic audit review";
      await change(5, "COMPLETED", reason);
      await denied(ctx, input);
      assert.equal(
        await db.event.eventStatusHistory.count({
          where: {
            eventId,
            actorId: ownerId,
            fromStatus: "ARCHIVED",
            toStatus: "COMPLETED",
            reason,
          },
        }),
        1,
      );
    }
  }
  assert.equal(await db.gift.gift.count({ where: { eventId } }), 2);
  assert.equal(await db.gift.idempotencyRecord.count({ where: { eventId } }), 2);
  assert.equal(await db.gift.outboxEvent.count({ where: { eventIdScope: eventId } }), 2);
  console.log(
    "PASS WG-S6-07 admission races, blocked archive, AT-14 denial and audited reopen (simulated readiness)",
  );
}
