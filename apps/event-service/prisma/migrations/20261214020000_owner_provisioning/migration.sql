BEGIN;
DO $$
BEGIN
  IF current_database() <> 'wgms_event_db' OR current_user <> 'event_migrator' THEN
    RAISE EXCEPTION 'Unexpected migration database or identity';
  END IF;
END $$;

-- CreateTable
CREATE TABLE "OwnerProvisioning" (
    "eventId" UUID NOT NULL,
    "ownerId" UUID NOT NULL,
    "requestKey" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "correlationId" UUID NOT NULL,
    "draft" JSONB,
    "assignmentId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastAttemptAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OwnerProvisioning_pkey" PRIMARY KEY ("eventId"),
    CHECK (("assignmentId" IS NULL) = ("draft" IS NOT NULL))
);

-- CreateIndex
CREATE UNIQUE INDEX "OwnerProvisioning_assignmentId_key" ON "OwnerProvisioning"("assignmentId");

-- CreateIndex
CREATE INDEX "OwnerProvisioning_assignmentId_lastAttemptAt_eventId_idx" ON "OwnerProvisioning"("assignmentId", "lastAttemptAt", "eventId");

-- CreateIndex
CREATE UNIQUE INDEX "OwnerProvisioning_ownerId_requestKey_key" ON "OwnerProvisioning"("ownerId", "requestKey");
REVOKE DELETE, UPDATE ON "OwnerProvisioning" FROM event_app;
GRANT UPDATE ("assignmentId", "draft", "lastAttemptAt") ON "OwnerProvisioning" TO event_app;
COMMIT;
