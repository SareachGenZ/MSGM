import { redactSensitiveData } from "@wgms/observability";
import { z } from "zod";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const incomingAuditEnvelopeSchema = z.object({
  eventId: z.string().uuid(),
  eventType: z.string().trim().min(1).max(128),
  schemaVersion: z.number().int().positive(),
  aggregateId: z.string().trim().min(1).max(128),
  aggregateVersion: z.number().int().positive().optional(),
  eventIdScope: z.string().nullable().optional(),
  occurredAt: z.string().datetime({ offset: true }),
  correlationId: z.string().trim().min(1).max(128),
  payload: z.record(z.string(), z.unknown()),
});

export const auditLogQuerySchema = z
  .object({
    actorId: z.string().uuid().optional(),
    action: z.string().trim().min(1).max(128).optional(),
    resourceType: z.string().trim().min(1).max(64).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    cursorOccurredAt: z.string().datetime({ offset: true }).optional(),
    cursorId: z.string().uuid().optional(),
  })
  .strict()
  .refine(
    (q) =>
      (q.cursorOccurredAt === undefined && q.cursorId === undefined) ||
      (q.cursorOccurredAt !== undefined && q.cursorId !== undefined),
    { message: "cursorOccurredAt and cursorId must be provided together" },
  );

export type AuditLogQueryDto = z.infer<typeof auditLogQuerySchema>;

export const eventAuditQuerySchema = auditLogQuerySchema
  .safeExtend({
    resourceId: z.string().trim().min(1).max(128).optional(),
    from: z.iso.datetime({ offset: true }).optional(),
    to: z.iso.datetime({ offset: true }).optional(),
  })
  .refine(({ from, to }) => !from || !to || Date.parse(from) < Date.parse(to), {
    message: "from must precede to",
  });
export type EventAuditQueryDto = z.infer<typeof eventAuditQuerySchema>;

export interface PersistAuditEntryInput {
  readonly eventId: string | null;
  readonly actorId: string | null;
  readonly action: string;
  readonly resourceType: string;
  readonly resourceId: string;
  readonly safeChangeJson: Record<string, unknown>;
  readonly correlationId: string;
  readonly sourceEventId: string;
  readonly occurredAt: Date;
}

export interface AuditEntryView {
  readonly id: string;
  readonly eventId: string | null;
  readonly actorId: string | null;
  readonly action: string;
  readonly resourceType: string;
  readonly resourceId: string;
  readonly safeChangeJson: Record<string, unknown>;
  readonly correlationId: string;
  readonly sourceEventId: string;
  readonly occurredAt: string;
  readonly createdAt: string;
}

function asOptionalUuid(value: unknown): string | null {
  return typeof value === "string" && UUID_REGEX.test(value.trim()) ? value.trim() : null;
}

function deriveResourceType(eventType: string): string {
  if (eventType.startsWith("auth.")) return "Auth";
  if (eventType.startsWith("rbac.")) return "Rbac";
  if (eventType.startsWith("user.")) return "User";
  if (eventType.startsWith("event.")) return "Event";
  if (eventType.startsWith("gift.")) return "Gift";
  return "System";
}

/**
 * Normalizes a verified incoming domain event envelope into a redacted append-only AuditEntry payload.
 */
export function normalizeIncomingAuditEnvelope(raw: unknown): PersistAuditEntryInput {
  const parsed = incomingAuditEnvelopeSchema.parse(raw);
  const payload = parsed.payload;

  // Submission projections include private reporting fields. Keep a bounded audit
  // summary, including for records queued before attachment support.
  if (parsed.eventType === "gift.submitted") {
    const change = z
      .object({
        type: z.enum(["CASH", "PHYSICAL", "OTHER"]),
        status: z.literal("PENDING"),
        attachmentCount: z.int().min(0).max(10).optional(),
      })
      .parse(payload);
    return {
      eventId: asOptionalUuid(parsed.eventIdScope),
      actorId: asOptionalUuid(payload.collectorId),
      action: parsed.eventType,
      resourceType: "Gift",
      resourceId: parsed.aggregateId,
      safeChangeJson: change,
      correlationId: parsed.correlationId,
      sourceEventId: parsed.eventId,
      occurredAt: new Date(parsed.occurredAt),
    };
  }

  const actorId = asOptionalUuid(payload.actorId) ?? asOptionalUuid(payload.actorUserId);
  const action =
    typeof payload.action === "string" && payload.action.trim().length > 0
      ? payload.action.trim()
      : parsed.eventType;
  const resourceType =
    typeof payload.resourceType === "string" && payload.resourceType.trim().length > 0
      ? payload.resourceType.trim()
      : deriveResourceType(action);
  const resourceId =
    typeof payload.resourceId === "string" && payload.resourceId.trim().length > 0
      ? payload.resourceId.trim()
      : parsed.aggregateId;

  const rawChanges =
    payload.safeChangeJson &&
    typeof payload.safeChangeJson === "object" &&
    !Array.isArray(payload.safeChangeJson)
      ? (payload.safeChangeJson as Record<string, unknown>)
      : payload;

  return {
    eventId: asOptionalUuid(parsed.eventIdScope),
    actorId,
    action,
    resourceType,
    resourceId,
    safeChangeJson: redactSensitiveData(rawChanges, { redactPii: true }),
    correlationId: parsed.correlationId,
    sourceEventId: parsed.eventId,
    occurredAt: new Date(parsed.occurredAt),
  };
}
