BEGIN;
DO $$
BEGIN
  IF current_database() <> 'wgms_guest_db' OR current_user <> 'guest_migrator' THEN
    RAISE EXCEPTION 'Unexpected migration database or identity';
  END IF;
END $$;

-- CreateEnum
CREATE TYPE "ExpectedAttendanceStatus" AS ENUM ('PENDING', 'ACCEPTED', 'DECLINED', 'MAYBE');

-- CreateEnum
CREATE TYPE "ActualAttendanceStatus" AS ENUM ('UNKNOWN', 'ATTENDED', 'NO_SHOW');

-- CreateTable
CREATE TABLE "Guest" (
    "id" UUID NOT NULL,
    "eventId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "normalizedName" TEXT NOT NULL,
    "phone" TEXT,
    "email" TEXT,
    "address" TEXT,
    "relationship" TEXT,
    "categoryId" UUID,
    "companionCount" INTEGER NOT NULL DEFAULT 0,
    "expectedAttendanceStatus" "ExpectedAttendanceStatus" NOT NULL DEFAULT 'PENDING',
    "actualAttendanceCount" INTEGER,
    "actualAttendanceStatus" "ActualAttendanceStatus" NOT NULL DEFAULT 'UNKNOWN',
    "notes" TEXT,
    "archivedAt" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Guest_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Guest_valid_invariants" CHECK (
        "version" > 0
        AND btrim("name") <> ''
        AND btrim("normalizedName") <> ''
        AND "companionCount" >= 0
        AND ("actualAttendanceCount" IS NULL OR "actualAttendanceCount" >= 0)
    )
);

-- CreateTable
CREATE TABLE "OutboxEvent" (
    "id" UUID NOT NULL,
    "eventId" UUID NOT NULL,
    "aggregateId" UUID NOT NULL,
    "aggregateVersion" INTEGER NOT NULL,
    "eventType" TEXT NOT NULL,
    "schemaVersion" INTEGER NOT NULL,
    "eventIdScope" UUID,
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
CREATE INDEX "Guest_eventId_normalizedName_idx" ON "Guest"("eventId", "normalizedName");

-- CreateIndex
CREATE INDEX "Guest_eventId_archivedAt_createdAt_id_idx" ON "Guest"("eventId", "archivedAt", "createdAt", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Guest_eventId_id_key" ON "Guest"("eventId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "OutboxEvent_eventId_key" ON "OutboxEvent"("eventId");

-- CreateIndex
CREATE INDEX "OutboxEvent_publishedAt_nextAttemptAt_idx" ON "OutboxEvent"("publishedAt", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "OutboxEvent_aggregateId_aggregateVersion_idx" ON "OutboxEvent"("aggregateId", "aggregateVersion");

REVOKE DELETE ON "Guest" FROM guest_app;
REVOKE DELETE ON "OutboxEvent" FROM guest_app;
COMMIT;
