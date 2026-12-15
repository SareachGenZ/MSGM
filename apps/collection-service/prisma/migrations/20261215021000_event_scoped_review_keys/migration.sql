BEGIN;
DO $$
BEGIN
  IF current_database() <> 'wgms_collection_db' OR current_user <> 'collection_migrator' THEN
    RAISE EXCEPTION 'Unexpected Collection migration target';
  END IF;
END $$;

ALTER TABLE "ReviewRequest" ADD COLUMN "idempotencyKey" UUID;
-- Preserve receipts created before retry keys were separated from command IDs.
UPDATE "ReviewRequest" SET "idempotencyKey" = "commandId";
ALTER TABLE "ReviewRequest" ALTER COLUMN "idempotencyKey" SET NOT NULL;
CREATE UNIQUE INDEX "ReviewRequest_eventId_idempotencyKey_key"
  ON "ReviewRequest" ("eventId", "idempotencyKey");
COMMIT;
