BEGIN;
DO $$
BEGIN
  IF current_database() <> 'wgms_gift_db' OR current_user <> 'gift_migrator' THEN
    RAISE EXCEPTION 'Unexpected Gift migration target';
  END IF;
END $$;

CREATE TABLE "GiftAttachment" (
  "id" UUID PRIMARY KEY,
  "eventId" UUID NOT NULL,
  "giftId" UUID NOT NULL,
  "type" "GiftType" NOT NULL DEFAULT 'PHYSICAL' CHECK ("type" = 'PHYSICAL'),
  "fileId" UUID NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY ("eventId", "giftId", "type") REFERENCES "Gift" ("eventId", "id", "type")
    ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE UNIQUE INDEX "GiftAttachment_giftId_fileId_key" ON "GiftAttachment"("giftId", "fileId");
REVOKE UPDATE, DELETE ON "GiftAttachment" FROM gift_app;
COMMIT;
