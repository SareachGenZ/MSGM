BEGIN;
CREATE TABLE "GiftCorrection" (
  "id" UUID PRIMARY KEY,
  "eventId" UUID NOT NULL,
  "giftId" UUID NOT NULL,
  "baseVersion" INTEGER NOT NULL CHECK ("baseVersion" > 0),
  "baseRevisionId" UUID NOT NULL,
  "proposedRevisionId" UUID NOT NULL UNIQUE,
  "requestedBy" UUID NOT NULL,
  "reason" TEXT NOT NULL CHECK (char_length("reason") <= 500 AND "reason" ~ '[^[:space:]]'),
  "status" TEXT NOT NULL DEFAULT 'PENDING' CHECK ("status" IN ('PENDING','APPROVED','REJECTED')),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK ("baseRevisionId" <> "proposedRevisionId"),
  FOREIGN KEY ("eventId","giftId","baseRevisionId")
    REFERENCES "GiftRevision" ("eventId","giftId","id") ON UPDATE RESTRICT ON DELETE RESTRICT,
  FOREIGN KEY ("eventId","giftId","proposedRevisionId")
    REFERENCES "GiftRevision" ("eventId","giftId","id") ON UPDATE RESTRICT ON DELETE RESTRICT
);
CREATE UNIQUE INDEX "GiftCorrection_one_pending" ON "GiftCorrection" ("eventId","giftId")
  WHERE "status" = 'PENDING';
REVOKE UPDATE, DELETE ON "GiftCorrection" FROM gift_app;
COMMIT;
