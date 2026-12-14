BEGIN;
DO $$
BEGIN
  IF current_database() <> 'wgms_guest_db' OR current_user <> 'guest_migrator' THEN
    RAISE EXCEPTION 'Unexpected migration database or identity';
  END IF;
END $$;

-- CreateEnum
CREATE TYPE "GuestImportPolicy" AS ENUM ('PARTIAL_SUCCESS', 'ALL_OR_NOTHING');

-- CreateEnum
CREATE TYPE "GuestImportStatus" AS ENUM ('PENDING', 'COMPLETED', 'PARTIAL_SUCCESS', 'FAILED');

-- CreateEnum
CREATE TYPE "GuestImportRowOutcome" AS ENUM ('IMPORTED', 'FAILED', 'SKIPPED');

-- CreateTable
CREATE TABLE "GuestImport" (
    "id" UUID NOT NULL,
    "eventId" UUID NOT NULL,
    "fileId" UUID,
    "actorId" UUID NOT NULL,
    "idempotencyKey" UUID NOT NULL,
    "payloadHash" TEXT NOT NULL,
    "originalFileName" TEXT,
    "policy" "GuestImportPolicy" NOT NULL DEFAULT 'PARTIAL_SUCCESS',
    "status" "GuestImportStatus" NOT NULL,
    "totalRows" INTEGER NOT NULL,
    "importedCount" INTEGER NOT NULL DEFAULT 0,
    "invalidCount" INTEGER NOT NULL DEFAULT 0,
    "skippedCount" INTEGER NOT NULL DEFAULT 0,
    "duplicateHintCount" INTEGER NOT NULL DEFAULT 0,
    "failureCode" TEXT,
    "completedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "GuestImport_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "GuestImport_valid_counts" CHECK (
        "totalRows" >= 0
        AND "importedCount" >= 0
        AND "invalidCount" >= 0
        AND "skippedCount" >= 0
        AND "duplicateHintCount" >= 0
        AND ("importedCount" + "invalidCount" + "skippedCount") = "totalRows"
        AND btrim("payloadHash") <> ''
    )
);

-- CreateTable
CREATE TABLE "GuestImportRow" (
    "id" UUID NOT NULL,
    "eventId" UUID NOT NULL,
    "importId" UUID NOT NULL,
    "rowNumber" INTEGER NOT NULL,
    "outcome" "GuestImportRowOutcome" NOT NULL,
    "errorCode" TEXT,
    "errorMessage" TEXT,
    "fieldErrorsJson" JSONB,
    "guestId" UUID,
    "duplicateHintsCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GuestImportRow_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "GuestImportRow_valid_invariants" CHECK (
        "rowNumber" >= 2
        AND "duplicateHintsCount" >= 0
        AND ("outcome" <> 'IMPORTED' OR "guestId" IS NOT NULL)
        AND ("outcome" <> 'FAILED' OR ("errorCode" IS NOT NULL AND btrim("errorCode") <> ''))
    )
);

-- CreateIndex
CREATE INDEX "GuestImport_eventId_createdAt_id_idx" ON "GuestImport"("eventId", "createdAt", "id");

-- CreateIndex
CREATE UNIQUE INDEX "GuestImport_eventId_id_key" ON "GuestImport"("eventId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "GuestImport_eventId_idempotencyKey_key" ON "GuestImport"("eventId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "GuestImportRow_eventId_importId_outcome_rowNumber_idx" ON "GuestImportRow"("eventId", "importId", "outcome", "rowNumber");

-- CreateIndex
CREATE UNIQUE INDEX "GuestImportRow_importId_rowNumber_key" ON "GuestImportRow"("importId", "rowNumber");

-- AddForeignKey
ALTER TABLE "GuestImportRow" ADD CONSTRAINT "GuestImportRow_eventId_importId_fkey" FOREIGN KEY ("eventId", "importId") REFERENCES "GuestImport"("eventId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GuestImportRow" ADD CONSTRAINT "GuestImportRow_eventId_guestId_fkey" FOREIGN KEY ("eventId", "guestId") REFERENCES "Guest"("eventId", "id") ON DELETE SET NULL ON UPDATE CASCADE;
COMMIT;
