import { randomUUID as uuid } from "node:crypto";
import { selectNotification } from "./notification-consumer.js";

const actorId = uuid(),
  aggregateId = uuid(),
  scope = uuid();
const event = {
  eventId: uuid(),
  eventType: "auth.invite_issued",
  aggregateId,
  aggregateVersion: 1,
  eventIdScope: null,
  occurredAt: new Date().toISOString(),
  schemaVersion: 1,
  correlationId: uuid(),
  payload: { actorId },
};
it.each(["auth.invite_issued", "auth.password_reset_requested"])(
  "leaves one-time %s links with Auth",
  (eventType) => {
    expect(selectNotification({ ...event, eventType })).toMatchObject({
      userId: actorId,
      allowEmail: false,
      scope: null,
    });
  },
);
it.each(["auth.refresh_reuse_detected", "auth.password_reset_completed"])(
  "maps %s to security alerts",
  (eventType) => {
    expect(selectNotification({ ...event, eventType })).toMatchObject({
      template: "SECURITY_ALERT",
      allowEmail: true,
    });
  },
);
it.each(["queued", "sent", "failed", "delivered", "viewed"])(
  "routes %s to the invitation actor",
  (status) => {
    expect(
      selectNotification({
        ...event,
        eventType: "invitation." + status,
        eventIdScope: scope,
        payload: { actorId, invitationId: aggregateId },
      }),
    ).toMatchObject({ template: "INVITATION_DELIVERY", scope, userId: actorId });
  },
);
it("rejects unknown versions, unsupported routes and invalid scope or recipient", () => {
  for (const patch of [
    { schemaVersion: 2 },
    { eventType: "auth.login_succeeded" },
    { eventIdScope: scope },
    { payload: { userId: actorId } },
    { eventType: "rsvp.submitted" },
    {
      eventType: "gift.verified",
      eventIdScope: scope,
      payload: { collectorId: actorId, giftId: aggregateId, eventIdScope: uuid(), version: 1 },
    },
  ])
    expect(() => selectNotification({ ...event, ...patch })).toThrow();
});
