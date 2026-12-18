import { Inject, Injectable, Logger } from "@nestjs/common";
import {
  normalizeIncomingAuditEnvelope,
  type AuditLogQueryDto,
  type EventAuditQueryDto,
} from "../../domain/audit/audit-entry.entity.js";
import {
  AUDIT_STORE_PORT,
  type AuditEntryPage,
  type AuditStorePort,
  type RecordAuditOutcome,
} from "../../domain/audit/audit-store.port.js";

/**
 * Coordinates idempotent ingestion of redacted security/domain audit events
 * and scoped audit history queries.
 */
@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(@Inject(AUDIT_STORE_PORT) private readonly store: AuditStorePort) {}

  async recordIncomingEvent(rawEnvelope: unknown): Promise<RecordAuditOutcome> {
    const entry = normalizeIncomingAuditEnvelope(rawEnvelope);
    const outcome = await this.store.recordAuditEntryIdempotently(entry);
    if (outcome.persisted) {
      this.logger.log(
        `Persisted audit entry ${JSON.stringify({
          action: entry.action,
          resourceType: entry.resourceType,
          sourceEventId: entry.sourceEventId,
          correlationId: entry.correlationId,
        })}`,
      );
    }
    return outcome;
  }

  async queryPlatformAuditLogs(query: AuditLogQueryDto): Promise<AuditEntryPage> {
    return this.store.queryAuditEntries({
      eventId: null,
      actorId: query.actorId,
      action: query.action,
      resourceType: query.resourceType,
      limit: query.limit,
      cursorOccurredAt: query.cursorOccurredAt ? new Date(query.cursorOccurredAt) : undefined,
      cursorId: query.cursorId,
    });
  }

  async queryEventAuditLogs(eventId: string, query: EventAuditQueryDto): Promise<AuditEntryPage> {
    return this.store.queryAuditEntries({
      eventId,
      resourceId: query.resourceId,
      from: query.from ? new Date(query.from) : undefined,
      to: query.to ? new Date(query.to) : undefined,
      actorId: query.actorId,
      action: query.action,
      resourceType: query.resourceType,
      limit: query.limit,
      cursorOccurredAt: query.cursorOccurredAt ? new Date(query.cursorOccurredAt) : undefined,
      cursorId: query.cursorId,
    });
  }
}
