import { Inject, Injectable } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import type { Prisma } from "../../../generated/prisma/index.js";
import type {
  AuditEntryView,
  PersistAuditEntryInput,
} from "../../domain/audit/audit-entry.entity.js";
import type {
  AuditEntryPage,
  AuditStorePort,
  QueryAuditEntriesInput,
  RecordAuditOutcome,
} from "../../domain/audit/audit-store.port.js";
import { AuditPrismaService } from "./prisma.service.js";

const AUDIT_CONSUMER_NAME = "audit-service" as const;

/**
 * Append-only PostgreSQL/Prisma store for AuditEntry and InboxEvent deduplication.
 */
@Injectable()
export class PrismaAuditStore implements AuditStorePort {
  constructor(@Inject(AuditPrismaService) private readonly prisma: AuditPrismaService) {}

  async recordAuditEntryIdempotently(input: PersistAuditEntryInput): Promise<RecordAuditOutcome> {
    const client = this.prisma.getClient();
    return client.$transaction(async (tx) => {
      const claim = await tx.inboxEvent.createMany({
        skipDuplicates: true,
        data: {
          consumer: AUDIT_CONSUMER_NAME,
          eventId: input.sourceEventId,
        },
      });
      if (!claim.count) return { persisted: false, duplicate: true };

      await tx.auditEntry.create({
        data: {
          id: randomUUID(),
          eventId: input.eventId,
          actorId: input.actorId,
          action: input.action,
          resourceType: input.resourceType,
          resourceId: input.resourceId,
          safeChangeJson: input.safeChangeJson as Prisma.InputJsonValue,
          correlationId: input.correlationId,
          sourceEventId: input.sourceEventId,
          occurredAt: input.occurredAt,
        },
      });
      return { persisted: true, duplicate: false };
    });
  }

  async queryAuditEntries(input: QueryAuditEntriesInput): Promise<AuditEntryPage> {
    const client = this.prisma.getClient();
    const cursorFilter =
      input.cursorOccurredAt && input.cursorId
        ? {
            OR: [
              { occurredAt: { lt: input.cursorOccurredAt } },
              {
                occurredAt: input.cursorOccurredAt,
                id: { lt: input.cursorId },
              },
            ],
          }
        : undefined;

    const rows = await client.auditEntry.findMany({
      where: {
        eventId: input.eventId,
        ...(input.actorId ? { actorId: input.actorId } : {}),
        ...(input.action ? { action: input.action } : {}),
        ...(input.resourceType ? { resourceType: input.resourceType } : {}),
        ...(input.resourceId ? { resourceId: input.resourceId } : {}),
        ...(input.from || input.to ? { occurredAt: { gte: input.from, lt: input.to } } : {}),
        ...(cursorFilter ?? {}),
      },
      orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
      take: input.limit + 1,
    });

    const hasMore = rows.length > input.limit;
    const sliced = hasMore ? rows.slice(0, input.limit) : rows;
    const last = sliced[sliced.length - 1];

    const items: AuditEntryView[] = sliced.map((row) => ({
      id: row.id,
      eventId: row.eventId,
      actorId: row.actorId,
      action: row.action,
      resourceType: row.resourceType,
      resourceId: row.resourceId,
      safeChangeJson:
        row.safeChangeJson &&
        typeof row.safeChangeJson === "object" &&
        !Array.isArray(row.safeChangeJson)
          ? (row.safeChangeJson as Record<string, unknown>)
          : {},
      correlationId: row.correlationId,
      sourceEventId: row.sourceEventId,
      occurredAt: row.occurredAt.toISOString(),
      createdAt: row.createdAt.toISOString(),
    }));

    return {
      items,
      nextCursor:
        hasMore && last ? { occurredAt: last.occurredAt.toISOString(), id: last.id } : null,
      hasMore,
    };
  }
}
