import {
  Inject,
  Injectable,
  Logger,
  type OnModuleInit,
  type OnModuleDestroy,
} from "@nestjs/common";
import { fetchAuthoritativePermissions } from "@wgms/authz";
import { RabbitMqDomainConsumer } from "@wgms/observability";
import { z } from "zod";
import type { NotificationKind } from "../generated/prisma/index.js";
import { SERVICE_ENV_TOKEN, type ServiceEnv } from "./config/env.js";
import { DeliveryWorker } from "./delivery.js";
import { Inbox, permittedKinds, templates } from "./inbox.js";

const routes = new Map<string, NotificationKind>([
  ["auth.invite_issued", "USER_INVITATION"],
  ["auth.password_reset_requested", "PASSWORD_RESET"],
  ["auth.password_reset_completed", "SECURITY_ALERT"],
  ["auth.refresh_reuse_detected", "SECURITY_ALERT"],
  ["invitation.queued", "INVITATION_DELIVERY"],
  ["invitation.sent", "INVITATION_DELIVERY"],
  ["invitation.delivered", "INVITATION_DELIVERY"],
  ["invitation.failed", "INVITATION_DELIVERY"],
  ["invitation.viewed", "INVITATION_DELIVERY"],
  ["rsvp.submitted", "RSVP_SUBMITTED"],
  ["gift.submitted", "GIFT_SUBMITTED"],
  ["gift.resubmitted", "GIFT_SUBMITTED"],
  ["gift.verified", "GIFT_VERIFIED"],
  ["gift.rejected", "GIFT_REJECTED"],
]);
const uuid = z.uuid().toLowerCase();
const envelope = z.object({
  eventId: uuid,
  eventType: z.string(),
  schemaVersion: z.literal(1),
  aggregateId: uuid,
  aggregateVersion: z.int().positive(),
  eventIdScope: uuid.nullable(),
  occurredAt: z.iso.datetime({ offset: true }),
  correlationId: z.string().min(1).max(128),
  payload: z.record(z.string(), z.unknown()),
});

export function selectNotification(input: unknown) {
  const { eventId, eventType, eventIdScope, aggregateId, aggregateVersion, payload } =
    envelope.parse(input);
  const template = routes.get(eventType);
  if (!template || (templates[template][1] === null) !== (eventIdScope === null))
    throw new Error("Invalid notification scope");
  const gift = eventType.startsWith("gift.");
  if (
    gift &&
    (payload.giftId !== aggregateId ||
      payload.eventIdScope !== eventIdScope ||
      payload.version !== aggregateVersion)
  )
    throw new Error("Invalid gift identity");
  if (eventType.startsWith("invitation.") && payload.invitationId !== aggregateId)
    throw new Error("Invalid invitation identity");
  const userId = uuid.parse(gift ? payload.collectorId : payload.actorId);
  // Auth owns the actionable one-time email in both flows.
  const allowEmail = template !== "USER_INVITATION" && template !== "PASSWORD_RESET";
  return { eventId, scope: eventIdScope, userId, template, allowEmail };
}

@Injectable()
export class NotificationConsumer implements OnModuleInit, OnModuleDestroy {
  private consumer?: RabbitMqDomainConsumer;
  constructor(
    @Inject(SERVICE_ENV_TOKEN) private readonly env: ServiceEnv,
    @Inject(Inbox) private readonly inbox: Inbox,
    @Inject(DeliveryWorker) private readonly worker: DeliveryWorker,
  ) {}
  async onModuleInit() {
    const {
      BROKER_URL: brokerUrl,
      DATABASE_URL,
      USER_SERVICE_ORIGIN,
      INTERNAL_SERVICE_TOKEN,
    } = this.env;
    if (!brokerUrl) return;
    if (!DATABASE_URL || !USER_SERVICE_ORIGIN || !INTERNAL_SERVICE_TOKEN)
      throw new Error("Notification consumer requires database and authorization");
    this.consumer = new RabbitMqDomainConsumer({
      brokerUrl,
      queueName: "wgms.notification.events",
      routingKeys: [...routes.keys()],
      onMessage: (event) => this.consume(event),
      onDisconnect: () => Logger.warn("Notification broker disconnected. Reconnecting."),
      onDeadLetter: (reason) => Logger.warn("Notification event dead-lettered: " + reason),
    });
    await this.consumer.start();
  }
  async onModuleDestroy() {
    await this.consumer?.stop();
  }

  async consume(input: unknown) {
    const { eventId, scope, userId, template, allowEmail } = selectNotification(input);
    const { db } = this.inbox;
    if (await db.notificationReceipt.findUnique({ where: { eventId } })) return;
    const { USER_SERVICE_ORIGIN: userServiceOrigin, INTERNAL_SERVICE_TOKEN: internalServiceToken } =
      this.env;
    if (!userServiceOrigin || !internalServiceToken) throw new Error("Authorization unavailable");
    const access = await fetchAuthoritativePermissions({
      userServiceOrigin,
      internalServiceToken,
      userId,
      eventId: scope ?? undefined,
      correlationId: eventId,
    });
    const allowed =
      access?.userId === userId &&
      access.isActive &&
      (!scope ||
        (access.hasEventAccess && permittedKinds(access.eventPermissions).includes(template)));
    await db.$transaction(async (tx) => {
      const receipt = await tx.notificationReceipt.createMany({
        data: [{ eventId }],
        skipDuplicates: true,
      });
      if (!receipt.count || !allowed) return;
      const preferences = await tx.notificationPreference.findMany({
        where: { userId, kind: template },
      });
      const inApp = preferences.find((p) => p.channel === "IN_APP")?.enabled ?? true;
      const email =
        allowEmail &&
        this.env.NOTIFICATION_EMAIL_ENABLED === "true" &&
        preferences.some((p) => p.channel === "EMAIL" && p.enabled);
      if (!inApp && !email) return;
      const row = await tx.notification.create({
        data: { userId, eventId: scope, template, dedupeKey: "domain/" + eventId, inApp },
        select: { id: true },
      });
      if (email) await this.worker.schedule(row.id, tx);
    });
  }
}
