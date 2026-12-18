import { OwnerProvisioner } from "./provisioning.js";
import type { UserOwnerClient } from "./owner-client.js";
import { transitionEvent, type EventAccess } from "./lifecycle.js";
import { EventStatus } from "../generated/prisma/index.js";
import { randomUUID } from "node:crypto";
import { UnprocessableEntityException, ConflictException, NotFoundException } from "@nestjs/common";
import { z } from "zod";
import type { PrismaClient, WeddingEvent, EventSetting } from "../generated/prisma/index.js";

import { text, timezone } from "./event-fields.js";
const optionalText = text.nullable().optional();
const expectedVersion = z.int().positive().max(2147483646);
const metadata = z
  .strictObject({
    expectedVersion,
    title: text.optional(),
    coupleNames: z.array(text).min(1).optional(),
    startsAt: z.iso
      .datetime({ offset: true })
      .refine((value) => Number.isFinite(Date.parse(value)))
      .transform((value) => new Date(value))
      .optional(),
    timezone: timezone.optional(),
    venue: optionalText,
    location: optionalText,
    contact: optionalText,
    description: optionalText,
  })
  .refine((value) => Object.keys(value).length > 1);
const currencies = ["KHR", "USD"] as const;
const settings = z.strictObject({
  expectedVersion,
  allowedCurrencies: z
    .array(z.enum(currencies))
    .min(1)
    .max(2)
    .refine((values) => new Set(values).size === values.length)
    .transform((values) => values.sort()),
});

type Resource = "metadata" | "settings";
function present(
  { settings, ...event }: WeddingEvent & { settings: EventSetting | null },
  resource: Resource,
) {
  if (resource === "metadata") return event;
  return {
    eventId: event.id,
    version: event.version,
    allowedCurrencies: settings?.allowedCurrencies ?? currencies,
    precisionPolicy: { KHR: 0, USD: 2 },
  };
}

export class EventDetails {
  constructor(private readonly db: PrismaClient) {}
  async directory(client: UserOwnerClient, userId: string, correlationId: string, query: unknown) {
    const parsed = z
      .strictObject({
        after: z.uuid().optional(),
        q: z.string().trim().max(120).optional(),
        status: z.enum(EventStatus).optional(),
      })
      .safeParse(query);
    if (!parsed.success) throw new UnprocessableEntityException("Invalid event filter");
    const { q, status, after } = parsed.data;
    const { ids, hasMore } = await client.readableEvents(userId, correlationId, after);
    const data = await this.db.weddingEvent.findMany({
      where: {
        id: { in: ids },
        status,
        title: q ? { contains: q, mode: "insensitive" } : undefined,
      },
      orderBy: { id: "asc" },
      take: 26,
      select: {
        id: true,
        title: true,
        startsAt: true,
        timezone: true,
        status: true,
        venue: true,
        coupleNames: true,
      },
    });
    const nextCursor = data.length > 25 ? data[24]?.id : hasMore ? ids.at(-1) : null;
    return { data: data.slice(0, 25), meta: { nextCursor }, correlationId };
  }

  create(
    client: UserOwnerClient,
    actorId: string,
    correlationId: string,
    idempotencyKey: string,
    input: unknown,
  ) {
    return new OwnerProvisioner(this.db, client).create(
      { actorId, correlationId, idempotencyKey },
      input,
    );
  }

  transition(access: EventAccess, correlationId: string, body: unknown) {
    const parsed = z
      .strictObject({
        expectedVersion: z.int().positive(),
        toStatus: z.enum(EventStatus),
        reason: text.optional(),
      })
      .safeParse(body);
    if (!parsed.success) throw new UnprocessableEntityException("Invalid transition");
    return transitionEvent(
      this.db,
      {
        correlationId,
        currentAccess: async () => access,
        // D07 requires a Gift closure acknowledgement. No authority exists yet.
        archiveReady: async () => false,
      },
      { ...parsed.data, eventId: access.eventId },
    );
  }

  async giftState(eventId: string) {
    const event = await this.db.$transaction(
      (tx) =>
        tx.weddingEvent.findUnique({
          where: { id: eventId },
          select: {
            id: true,
            status: true,
            timezone: true,
            settings: { select: { allowedCurrencies: true } },
          },
        }),
      { isolationLevel: "RepeatableRead" },
    );
    return (
      event && {
        eventId: event.id,
        status: event.status,
        allowedCurrencies: event.settings?.allowedCurrencies ?? currencies,
        timezone: event.timezone,
      }
    );
  }

  staffState(eventId: string) {
    return this.db.weddingEvent.findUnique({
      where: { id: eventId },
      select: { id: true, status: true },
    });
  }

  async read(eventId: string, resource: Resource) {
    // Prisma may fetch the relation in a second statement. Keep version and settings consistent.
    const event = await this.db.$transaction(
      (tx) =>
        tx.weddingEvent.findUnique({
          where: { id: eventId },
          include: { settings: true },
        }),
      { isolationLevel: "RepeatableRead" },
    );
    if (!event) throw new NotFoundException("Event not found");
    return present(event, resource);
  }

  async update(
    eventId: string,
    resource: Resource,
    input: unknown,
    actorId: string,
    correlationId: string,
  ) {
    const parsed = (resource === "settings" ? settings : metadata).safeParse(input);
    if (!parsed.success) throw new UnprocessableEntityException("Invalid event update");
    const { expectedVersion, ...changes } = parsed.data;
    const version = expectedVersion + 1;
    return this.db.$transaction(async (tx) => {
      // Acquire the same aggregate version as lifecycle commands before writing either resource.
      const result = await tx.weddingEvent.updateMany({
        where: {
          id: eventId,
          version: expectedVersion,
          status: { notIn: ["ARCHIVED", "CANCELLED"] },
        },
        data: "allowedCurrencies" in changes ? { version } : { ...changes, version },
      });
      if (result.count !== 1) {
        if (!(await tx.weddingEvent.findUnique({ where: { id: eventId }, select: { id: true } })))
          throw new NotFoundException("Event not found");
        throw new ConflictException("Read-only event or stale version");
      }
      if ("allowedCurrencies" in changes) {
        const data = { version, allowedCurrencies: changes.allowedCurrencies };
        await tx.eventSetting.upsert({
          where: { eventId },
          create: { eventId, ...data },
          update: data,
        });
      }
      const event = await tx.weddingEvent.findUniqueOrThrow({
        where: { id: eventId },
        include: { settings: true },
      });
      await tx.outboxEvent.create({
        data: {
          eventId: randomUUID(),
          aggregateId: eventId,
          eventIdScope: eventId,
          aggregateVersion: version,
          eventType: resource === "settings" ? "event.settings_updated" : "event.metadata_updated",
          correlationId,
          schemaVersion: 1,
          occurredAt: event.updatedAt,
          payloadJson: { actorId, fields: Object.keys(changes) },
        },
      });
      return present(event, resource);
    });
  }
}
