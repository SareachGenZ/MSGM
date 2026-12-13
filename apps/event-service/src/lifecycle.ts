import { randomUUID } from "node:crypto";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from "@nestjs/common";
import { z } from "zod";
import { EventStatus, type PrismaClient } from "../generated/prisma/index.js";

const allowed: Record<EventStatus, readonly EventStatus[]> = {
  DRAFT: ["UPCOMING", "CANCELLED"],
  UPCOMING: ["ACTIVE", "CANCELLED"],
  ACTIVE: ["COMPLETED", "CANCELLED"],
  COMPLETED: ["ARCHIVED"],
  ARCHIVED: ["COMPLETED"],
  CANCELLED: [],
};

const command = z.strictObject({
  eventId: z.uuid(),
  expectedVersion: z.number().int().positive(),
  toStatus: z.enum(EventStatus),
  reason: z.string().trim().min(1).optional(),
});

// Server-side authorization result only. Never populate this from request JSON.
export interface EventAccess {
  actorId: string;
  eventId: string;
  active: boolean;
  role: string;
  permissions: readonly string[];
}

export function checkTransition(from: EventStatus, to: EventStatus, reason?: string) {
  if (!allowed[from].includes(to)) throw new ConflictException("Invalid event transition");
  if ((from === "ARCHIVED" || to === "CANCELLED") && !reason?.trim()) {
    throw new BadRequestException("An audit reason is required");
  }
}

export function checkAccess(access: EventAccess, eventId: string) {
  if (
    !access?.active ||
    access.eventId !== eventId ||
    !access.permissions.includes("events.transition") ||
    (access.role !== "OWNER" && access.role !== "EVENT_ADMIN")
  ) {
    throw new ForbiddenException("Event transition denied");
  }
}

// Internal command only. The caller supplies fresh access and the D07 closure gate.
export async function transitionEvent(
  db: PrismaClient,
  context: {
    correlationId: string;
    currentAccess: (eventId: string) => Promise<EventAccess>;
    archiveReady: (eventId: string, version: number) => Promise<boolean>;
  },
  input: unknown,
) {
  const parsed = command.safeParse(input);
  if (!parsed.success || !context.correlationId.trim())
    throw new BadRequestException("Invalid transition request");
  const { eventId, expectedVersion, toStatus, reason } = parsed.data;
  const { correlationId } = context;
  const access = await context.currentAccess(eventId);
  checkAccess(access, eventId);
  const event = await db.weddingEvent.findUnique({
    where: { id: eventId },
    select: { status: true, version: true, ownerId: true },
  });
  if (!event) throw new NotFoundException("Event not found");
  if (access.role === "OWNER" && access.actorId !== event.ownerId)
    throw new ForbiddenException("Event transition denied");
  const fromStatus = event.status;
  if (event.version !== expectedVersion) throw new ConflictException("Stale event version");
  checkTransition(fromStatus, toStatus, reason);
  if (toStatus === "ARCHIVED" && (await context.archiveReady(eventId, expectedVersion)) !== true) {
    throw new ConflictException("Event closure pending");
  }
  const version = expectedVersion + 1;
  const actorId = access.actorId;
  return db.$transaction(async (tx) => {
    const result = await tx.weddingEvent.updateMany({
      where: { id: eventId, ownerId: event.ownerId, status: fromStatus, version: expectedVersion },
      data: { status: toStatus, version },
    });
    if (result.count !== 1) throw new ConflictException("Stale event version");
    const history = await tx.eventStatusHistory.create({
      data: { eventId, actorId, fromStatus, toStatus, version, reason, correlationId },
    });
    await tx.outboxEvent.create({
      data: {
        eventId: randomUUID(),
        aggregateId: eventId,
        aggregateVersion: version,
        eventType: "event.status_changed",
        schemaVersion: 1,
        eventIdScope: eventId,
        correlationId,
        occurredAt: history.createdAt,
        payloadJson: { actorId, fromStatus, toStatus, historyId: history.id },
      },
    });
    return { eventId, status: toStatus, version };
  });
}
