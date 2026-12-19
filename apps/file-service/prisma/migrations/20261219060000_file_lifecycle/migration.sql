BEGIN;
DO $$
BEGIN
  IF current_database() <> 'wgms_file_db' OR current_user <> 'file_migrator' THEN
    RAISE EXCEPTION 'Unexpected migration database or identity';
  END IF;
END $$;

ALTER TABLE "FileObject"
  ADD COLUMN "evidenceHold" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "deletedBy" UUID,
  ADD COLUMN "deletionKey" UUID,
  ADD COLUMN "deletedAt" TIMESTAMPTZ(3),
  ADD COLUMN "purgeAfter" TIMESTAMPTZ(3),
  ADD COLUMN "purgedAt" TIMESTAMPTZ(3),
  ADD CHECK (NOT "evidenceHold" OR ("ownerType" = 'GIFT' AND "status" = 'READY' AND "purgeAfter" IS NULL AND "purgedAt" IS NULL)),
  ADD CHECK ("status" IN ('DELETED','EXPIRED') OR ("purgeAfter" IS NULL AND "purgedAt" IS NULL)),
  ADD CHECK ("deletedAt" IS NULL OR ("deletedBy" IS NOT NULL AND "deletionKey" IS NOT NULL AND "status" = 'DELETED'));

-- Older READY gifts may already have been committed. Preserve them for reconciliation.
UPDATE "FileObject" SET "evidenceHold" = true WHERE "ownerType" = 'GIFT' AND "status" = 'READY';
UPDATE "FileObject" SET "expiresAt" = "createdAt" + interval '168 hours'
  WHERE "ownerType" = 'REPORT' AND "status" = 'READY' AND "expiresAt" IS NULL;
UPDATE "FileObject" SET "purgeAfter" = now() WHERE "status" = 'EXPIRED';

CREATE INDEX "FileObject_purgeAfter_idx" ON "FileObject" ("purgeAfter");
CREATE UNIQUE INDEX "FileObject_eventId_deletedBy_deletionKey_key" ON "FileObject" ("eventId","deletedBy","deletionKey");
GRANT UPDATE ("evidenceHold","deletedBy","deletionKey","deletedAt","purgeAfter","purgedAt") ON "FileObject" TO file_app;
COMMIT;
