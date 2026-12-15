import { randomUUID } from "node:crypto";
import { DOMAIN_EVENT_TYPES } from "@wgms/contracts";
import { REDACTED_VALUE } from "@wgms/observability";
import { AuditService } from "./audit.service.js";
import { AuditQueryController } from "../../infrastructure/http/audit.controllers.js";
import { parseServiceEnv } from "../../config/env.js";
import type {
  AuditEntryPage,
  AuditStorePort,
  QueryAuditEntriesInput,
  RecordAuditOutcome,
} from "../../domain/audit/audit-store.port.js";
import type { PersistAuditEntryInput } from "../../domain/audit/audit-entry.entity.js";

describe("AuditService ingestion, redaction, and scoping (WG-S2-09)", () => {
  it("extracts actor, action, timestamp, correlationId and redacts sensitive fields", async () => {
    const captured: PersistAuditEntryInput[] = [];
    const seenEvents = new Set<string>();
    const queried: QueryAuditEntriesInput[] = [];

    const mockStore: AuditStorePort = {
      async recordAuditEntryIdempotently(input): Promise<RecordAuditOutcome> {
        captured.push(input);
        if (seenEvents.has(input.sourceEventId)) {
          return { persisted: false, duplicate: true };
        }
        seenEvents.add(input.sourceEventId);
        return { persisted: true, duplicate: false };
      },
      async queryAuditEntries(input): Promise<AuditEntryPage> {
        queried.push(input);
        return { items: [], nextCursor: null, hasMore: false };
      },
    };

    const service = new AuditService(mockStore);
    const eventId = randomUUID();
    const actorId = randomUUID();
    const correlationId = randomUUID();

    const first = await service.recordIncomingEvent({
      eventId,
      eventType: DOMAIN_EVENT_TYPES.AUTH_LOGIN_SUCCEEDED,
      schemaVersion: 1,
      aggregateId: randomUUID(),
      aggregateVersion: 1,
      eventIdScope: null,
      occurredAt: "2026-12-11T08:00:00.000Z",
      correlationId,
      payload: {
        actorId,
        action: DOMAIN_EVENT_TYPES.AUTH_LOGIN_SUCCEEDED,
        resourceType: "Session",
        resourceId: randomUUID(),
        safeChangeJson: {
          familyId: randomUUID(),
          password: "raw-password-must-redact",
          accessToken: "jwt.access.token",
          refreshToken: "raw-refresh-token",
          emailNormalized: "user@example.test",
        },
      },
    });

    expect(first).toEqual({ persisted: true, duplicate: false });
    expect(captured).toHaveLength(1);
    const saved = captured[0];
    expect(saved?.actorId).toBe(actorId);
    expect(saved?.action).toBe(DOMAIN_EVENT_TYPES.AUTH_LOGIN_SUCCEEDED);
    expect(saved?.correlationId).toBe(correlationId);
    expect(saved?.eventId).toBeNull();
    expect(saved?.safeChangeJson.password).toBe(REDACTED_VALUE);
    expect(saved?.safeChangeJson.accessToken).toBe(REDACTED_VALUE);
    expect(saved?.safeChangeJson.refreshToken).toBe(REDACTED_VALUE);
    expect(saved?.safeChangeJson.emailNormalized).toBe(REDACTED_VALUE);

    const replay = await service.recordIncomingEvent({
      eventId,
      eventType: DOMAIN_EVENT_TYPES.AUTH_LOGIN_SUCCEEDED,
      schemaVersion: 1,
      aggregateId: randomUUID(),
      eventIdScope: null,
      occurredAt: "2026-12-11T08:00:00.000Z",
      correlationId,
      payload: { actorId },
    });
    expect(replay).toEqual({ persisted: false, duplicate: true });

    await service.queryPlatformAuditLogs({ limit: 25 });
    expect(queried[0]?.eventId).toBeNull();

    const targetEventId = randomUUID();
    await service.queryEventAuditLogs(targetEventId, { limit: 10 });
    expect(queried[1]?.eventId).toBe(targetEventId);
    const token = randomUUID();
    const controller = new AuditQueryController(
      parseServiceEnv({ INTERNAL_SERVICE_TOKEN: token }),
      service,
    );
    await expect(
      controller.listEventAuditLogs(targetEventId, {}, "Bearer " + token, actorId),
    ).rejects.toMatchObject({ status: 503 });
    expect(queried).toHaveLength(2);
  });
});
