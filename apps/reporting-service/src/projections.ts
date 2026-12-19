import { DOMAIN_EVENT_TYPES as events, GIFT_TYPES, CURRENCY_CODES } from "@wgms/contracts";
import { validateCurrencyAmount } from "@wgms/validation";
import { z } from "zod";
import type { PrismaClient } from "../generated/prisma/index.js";

// Proposals carry private review state, not a replacement effective revision.
const statuses = {
  [events.GIFT_SUBMITTED]: "PENDING",
  [events.GIFT_RESUBMITTED]: "PENDING",
  [events.GIFT_VERIFIED]: "VERIFIED",
  [events.GIFT_REJECTED]: "REJECTED",
  [events.GIFT_CORRECTION_REQUESTED]: "REQUIRES_CORRECTION",
  [events.GIFT_CORRECTION_APPROVED]: "VERIFIED",
  [events.GIFT_CORRECTION_REJECTED]: "VERIFIED",
} as const;
const guests = [events.GUEST_CREATED, events.GUEST_UPDATED, events.GUEST_ARCHIVED] as const;
export const routingKeys = [...Object.keys(statuses), ...guests];
const id = z.uuid().toLowerCase();
const version = z.int32().positive();
const envelope = z.object({
  eventId: id,
  eventIdScope: id,
  aggregateId: id,
  aggregateVersion: version,
  eventType: z.enum(routingKeys),
  schemaVersion: z.literal(1),
  occurredAt: z.iso.datetime({ offset: true }),
  correlationId: z.string().min(1),
  payload: z.object({ eventIdScope: id }).loose(),
});
const guest = z.object({
  guestId: id,
  categoryId: id.nullish(),
  attendanceStatus: z.enum(["UNKNOWN", "ATTENDED", "NO_SHOW"]).nullish(),
});
const currency = z.enum(CURRENCY_CODES).nullable();
const gift = z
  .object({
    giftId: id,
    version,
    status: z.string(),
    type: z.enum(GIFT_TYPES),
    categoryId: id.nullable(),
    categoryNameSnapshot: z.string().nullable(),
    effectiveAmount: z.string().nullable(),
    currency,
    estimateAmount: z.string().nullable(),
    estimateCurrency: currency,
    guestId: id,
    collectorId: id,
    collectedAt: z.iso.datetime({ offset: true }),
  })
  .refine((p) => {
    if (p.type === "CASH") {
      if (!p.currency || p.estimateAmount !== null || p.estimateCurrency !== null) return false;
      return p.status === "VERIFIED"
        ? p.effectiveAmount !== null && validateCurrencyAmount(p.effectiveAmount, p.currency).ok
        : p.effectiveAmount === null;
    }
    if (p.currency !== null || p.effectiveAmount !== null) return false;
    return p.estimateAmount === null
      ? p.estimateCurrency === null
      : p.estimateCurrency !== null &&
          validateCurrencyAmount(p.estimateAmount, p.estimateCurrency).ok;
  });

function snapshot(message: z.infer<typeof envelope>) {
  const { aggregateId, aggregateVersion, eventIdScope: eventId, eventType, payload } = message;
  if (payload.eventIdScope !== eventId) throw new Error("Projection scope mismatch");
  if (Object.hasOwn(statuses, eventType)) {
    const { version: revision, ...fields } = gift.parse(payload);
    if (
      fields.giftId !== aggregateId ||
      revision !== aggregateVersion ||
      fields.status !== statuses[eventType as keyof typeof statuses]
    )
      throw new Error("Invalid gift snapshot");
    return { kind: "gift" as const, data: { ...fields, eventId, aggregateVersion } };
  }
  const fields = guest.parse(payload);
  if (fields.guestId !== aggregateId) throw new Error("Invalid guest snapshot");
  return {
    kind: "guest" as const,
    data: {
      guestId: aggregateId,
      eventId,
      aggregateVersion,
      archived: eventType === events.GUEST_ARCHIVED,
      categoryId: fields.categoryId ?? null,
      attendanceStatus: fields.attendanceStatus ?? null,
    },
  };
}

export function parseProjection(input: unknown) {
  const message = envelope.parse(input);
  return {
    messageId: message.eventId,
    partitionId: message.aggregateId,
    projection: snapshot(message),
  };
}

export async function applyProjection(db: PrismaClient, input: unknown) {
  const { messageId, partitionId, projection } = parseProjection(input);
  const { eventId, aggregateVersion } = projection.data;
  const consumer = "reporting-service";
  const partition = projection.kind + ":" + partitionId;
  return db.$transaction(async (tx) => {
    const claim = await tx.inboxEvent.createMany({
      data: { consumer, eventId: messageId },
      skipDuplicates: true,
    });
    if (!claim.count) return "duplicate";
    // Competing deliveries serialize on this aggregate only. PostgreSQL rechecks
    // the version predicate after acquiring the row lock.
    await tx.projectionCheckpoint.createMany({
      data: { consumer, partition, eventId, position: 0 },
      skipDuplicates: true,
    });
    const advanced = await tx.projectionCheckpoint.updateMany({
      where: { consumer, partition, eventId, position: { lt: aggregateVersion } },
      data: { position: aggregateVersion },
    });
    if (!advanced.count) {
      const existing = await tx.projectionCheckpoint.findUniqueOrThrow({
        where: { consumer_partition: { consumer, partition } },
      });
      if (existing.eventId !== eventId) throw new Error("Aggregate belongs to another wedding");
      return "stale";
    }
    if (projection.kind === "gift") {
      const data = projection.data;
      await tx.giftProjection.upsert({
        where: { giftId: data.giftId },
        create: data,
        update: data,
      });
    } else {
      const data = projection.data;
      await tx.guestProjection.upsert({
        where: { guestId: data.guestId },
        create: data,
        update: data,
      });
    }
    return "applied";
  });
}
