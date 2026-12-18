BEGIN;
DO $$
BEGIN
  IF current_database() <> 'wgms_collection_db' OR current_user <> 'collection_migrator' THEN
    RAISE EXCEPTION 'Unexpected Collection migration target';
  END IF;
END $$;

-- CreateTable
CREATE TABLE "OutboxEvent" (
    "id" UUID NOT NULL,
    "eventId" UUID NOT NULL,
    "aggregateId" UUID NOT NULL,
    "aggregateVersion" INTEGER NOT NULL,
    "eventType" TEXT NOT NULL,
    "schemaVersion" INTEGER NOT NULL,
    "eventIdScope" UUID NOT NULL,
    "correlationId" TEXT NOT NULL,
    "payloadJson" JSONB NOT NULL,
    "occurredAt" TIMESTAMPTZ(3) NOT NULL,
    "publishedAt" TIMESTAMPTZ(3),
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "leaseUntil" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OutboxEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "OutboxEvent_eventId_key" ON "OutboxEvent"("eventId");

-- CreateIndex
CREATE INDEX "OutboxEvent_publishedAt_nextAttemptAt_idx" ON "OutboxEvent"("publishedAt", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "OutboxEvent_eventIdScope_occurredAt_idx" ON "OutboxEvent"("eventIdScope", "occurredAt");

CREATE TABLE "SessionChange" (
  "id" UUID PRIMARY KEY,
  "eventId" UUID NOT NULL,
  "sessionId" UUID NOT NULL,
  "version" INTEGER NOT NULL CHECK ("version" > 0),
  "actorId" UUID NOT NULL,
  "action" TEXT NOT NULL CHECK ("action" IN ('CREATE','OPEN','CLOSE','REOPEN','ASSIGN','REVOKE')),
  "collectorId" UUID,
  "reason" TEXT,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (("action" IN ('ASSIGN','REVOKE')) = ("collectorId" IS NOT NULL)),
  CHECK ("action" <> 'REOPEN' OR COALESCE("reason",'') ~ '[^[:space:]]'),
  FOREIGN KEY ("eventId","sessionId") REFERENCES "CollectionSession" ("eventId","id") ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE UNIQUE INDEX "SessionChange_sessionId_version_key" ON "SessionChange"("sessionId","version");
REVOKE UPDATE, DELETE ON "SessionChange" FROM collection_app;
REVOKE DELETE, UPDATE ON "OutboxEvent" FROM collection_app;
GRANT UPDATE ("publishedAt", "attemptCount", "nextAttemptAt", "leaseUntil") ON "OutboxEvent" TO collection_app;
COMMIT;
