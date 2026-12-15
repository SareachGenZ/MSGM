import type { AuditEntryView, PersistAuditEntryInput } from "./audit-entry.entity.js";

export const AUDIT_STORE_PORT = Symbol("AUDIT_STORE_PORT");

export interface QueryAuditEntriesInput {
  readonly eventId: string | null;
  readonly actorId?: string;
  readonly action?: string;
  readonly resourceType?: string;
  readonly resourceId?: string;
  readonly from?: Date;
  readonly to?: Date;
  readonly limit: number;
  readonly cursorOccurredAt?: Date;
  readonly cursorId?: string;
}

export interface AuditEntryPage {
  readonly items: readonly AuditEntryView[];
  readonly nextCursor: { readonly occurredAt: string; readonly id: string } | null;
  readonly hasMore: boolean;
}

export interface RecordAuditOutcome {
  readonly persisted: boolean;
  readonly duplicate: boolean;
}

export interface AuditStorePort {
  recordAuditEntryIdempotently(input: PersistAuditEntryInput): Promise<RecordAuditOutcome>;
  queryAuditEntries(input: QueryAuditEntriesInput): Promise<AuditEntryPage>;
}
