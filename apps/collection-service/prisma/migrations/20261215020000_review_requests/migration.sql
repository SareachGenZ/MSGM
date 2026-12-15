BEGIN;
DO $$
BEGIN
  IF current_database() <> 'wgms_collection_db' OR current_user <> 'collection_migrator' THEN
    RAISE EXCEPTION 'Unexpected Collection migration target';
  END IF;
END $$;

CREATE TABLE "ReviewRequest" (
  "commandId" UUID PRIMARY KEY,
  "eventId" UUID NOT NULL,
  "giftId" UUID NOT NULL,
  "targetVersion" INTEGER NOT NULL CHECK ("targetVersion" > 0),
  "requestedBy" UUID NOT NULL,
  "decision" TEXT NOT NULL CHECK ("decision" IN ('VERIFY','REJECT','REQUEST_CORRECTION')),
  "reason" TEXT,
  "status" TEXT NOT NULL DEFAULT 'QUEUED' CHECK ("status" = 'QUEUED'),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (char_length("reason") <= 500),
  CHECK ("decision" = 'VERIFY' OR COALESCE("reason",'') ~ '[^[:space:]]')
);
CREATE INDEX "ReviewRequest_eventId_status_createdAt_idx" ON "ReviewRequest" ("eventId","status","createdAt");
REVOKE UPDATE, DELETE ON "ReviewRequest" FROM collection_app;
COMMIT;
