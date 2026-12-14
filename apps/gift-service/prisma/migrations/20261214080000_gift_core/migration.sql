BEGIN;
DO $$
BEGIN
  IF current_database() <> 'wgms_gift_db' OR current_user <> 'gift_migrator' THEN
    RAISE EXCEPTION 'Unexpected Gift migration target';
  END IF;
END $$;

-- CreateEnum
CREATE TYPE "GiftType" AS ENUM ('CASH', 'PHYSICAL', 'OTHER');

-- CreateEnum
CREATE TYPE "GiftStatus" AS ENUM ('PENDING', 'VERIFIED', 'REJECTED', 'REQUIRES_CORRECTION');

-- CreateEnum
CREATE TYPE "GiftReview" AS ENUM ('VERIFY', 'REJECT', 'REQUEST_CORRECTION');

-- CreateEnum
CREATE TYPE "GiftCurrency" AS ENUM ('KHR', 'USD');

-- CreateTable
CREATE TABLE "GiftCategory" (
    "id" UUID NOT NULL,
    "eventId" UUID NOT NULL,
    "type" "GiftType" NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GiftCategory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Gift" (
    "id" UUID NOT NULL,
    "eventId" UUID NOT NULL,
    "guestId" UUID NOT NULL,
    "reference" TEXT NOT NULL,
    "type" "GiftType" NOT NULL,
    "categoryId" UUID,
    "collectorId" UUID NOT NULL,
    "sessionId" UUID NOT NULL,
    "collectedAt" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" "GiftStatus" NOT NULL DEFAULT 'PENDING',
    "version" INTEGER NOT NULL DEFAULT 1,
    "effectiveRevisionId" UUID,

    CONSTRAINT "Gift_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GiftRevision" (
    "id" UUID NOT NULL,
    "eventId" UUID NOT NULL,
    "giftId" UUID NOT NULL,
    "revisionNo" INTEGER NOT NULL,
    "type" "GiftType" NOT NULL,
    "categoryId" UUID,
    "description" TEXT,
    "amount" DECIMAL,
    "currency" "GiftCurrency",
    "estimateAmount" DECIMAL,
    "estimateCurrency" "GiftCurrency",
    "notes" TEXT,
    "authorId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GiftRevision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GiftDecision" (
    "id" UUID NOT NULL,
    "eventId" UUID NOT NULL,
    "giftId" UUID NOT NULL,
    "revisionId" UUID NOT NULL,
    "reviewerId" UUID NOT NULL,
    "decision" "GiftReview" NOT NULL,
    "reason" TEXT,
    "decidedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GiftDecision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IdempotencyRecord" (
    "id" UUID NOT NULL,
    "eventId" UUID NOT NULL,
    "operation" TEXT NOT NULL,
    "key" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "payloadHash" TEXT NOT NULL,
    "resultRef" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMPTZ(3),

    CONSTRAINT "IdempotencyRecord_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "GiftCategory_eventId_type_name_key" ON "GiftCategory"("eventId", "type", "name");

-- CreateIndex
CREATE UNIQUE INDEX "GiftCategory_eventId_type_id_key" ON "GiftCategory"("eventId", "type", "id");

-- CreateIndex
CREATE INDEX "Gift_eventId_status_collectedAt_idx" ON "Gift"("eventId", "status", "collectedAt");

-- CreateIndex
CREATE INDEX "Gift_eventId_guestId_idx" ON "Gift"("eventId", "guestId");

-- CreateIndex
CREATE UNIQUE INDEX "Gift_eventId_reference_key" ON "Gift"("eventId", "reference");

-- CreateIndex
CREATE UNIQUE INDEX "Gift_eventId_id_key" ON "Gift"("eventId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Gift_eventId_id_type_key" ON "Gift"("eventId", "id", "type");

-- CreateIndex
CREATE UNIQUE INDEX "GiftRevision_giftId_revisionNo_key" ON "GiftRevision"("giftId", "revisionNo");

-- CreateIndex
CREATE UNIQUE INDEX "GiftRevision_eventId_giftId_id_key" ON "GiftRevision"("eventId", "giftId", "id");

-- CreateIndex
CREATE INDEX "GiftDecision_giftId_decidedAt_idx" ON "GiftDecision"("giftId", "decidedAt");

-- CreateIndex
CREATE UNIQUE INDEX "IdempotencyRecord_eventId_operation_key_key" ON "IdempotencyRecord"("eventId", "operation", "key");

-- AddForeignKey
ALTER TABLE "Gift" ADD CONSTRAINT "Gift_eventId_type_categoryId_fkey" FOREIGN KEY ("eventId", "type", "categoryId") REFERENCES "GiftCategory"("eventId", "type", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Gift" ADD CONSTRAINT "Gift_eventId_id_effectiveRevisionId_fkey" FOREIGN KEY ("eventId", "id", "effectiveRevisionId") REFERENCES "GiftRevision"("eventId", "giftId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "GiftRevision" ADD CONSTRAINT "GiftRevision_eventId_type_categoryId_fkey" FOREIGN KEY ("eventId", "type", "categoryId") REFERENCES "GiftCategory"("eventId", "type", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "GiftRevision" ADD CONSTRAINT "GiftRevision_eventId_giftId_type_fkey" FOREIGN KEY ("eventId", "giftId", "type") REFERENCES "Gift"("eventId", "id", "type") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "GiftDecision" ADD CONSTRAINT "GiftDecision_eventId_giftId_revisionId_fkey" FOREIGN KEY ("eventId", "giftId", "revisionId") REFERENCES "GiftRevision"("eventId", "giftId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
-- A submission can reserve its key before inserting the preallocated gift UUID.
ALTER TABLE "IdempotencyRecord" ADD CONSTRAINT "IdempotencyRecord_eventId_resultRef_fkey" FOREIGN KEY ("eventId", "resultRef") REFERENCES "Gift"("eventId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE "GiftCategory" ADD CHECK ("name" ~ '[^[:space:]]');
ALTER TABLE "IdempotencyRecord" ADD CHECK (
  "operation" ~ '[^[:space:]]' AND "payloadHash" ~ '[^[:space:]]'
  AND ("expiresAt" IS NULL OR "expiresAt" > "createdAt")
);
ALTER TABLE "Gift" ADD CHECK (
  "reference" ~ '[^[:space:]]' AND "version" > 0
  AND ("status" = 'VERIFIED') = ("effectiveRevisionId" IS NOT NULL)
);
ALTER TABLE "GiftDecision" ADD CHECK (
  "decision" = 'VERIFY' OR COALESCE("reason", '') ~ '[^[:space:]]'
);

-- Unconstrained NUMERIC preserves input precision until D08 validation, avoiding scale rounding.
CREATE FUNCTION valid_gift_value(value numeric, unit "GiftCurrency")
RETURNS boolean LANGUAGE sql IMMUTABLE STRICT AS $$
  SELECT value > 0 AND CASE unit
    WHEN 'KHR' THEN value <= 400000000 AND value = trunc(value)
    WHEN 'USD' THEN value <= 100000 AND value = trunc(value, 2)
    ELSE false END
$$;

ALTER TABLE "GiftRevision" ADD CHECK ("revisionNo" > 0),
  ADD CONSTRAINT gift_value_shape CHECK (
    CASE WHEN "type" = 'CASH' THEN
      "amount" IS NOT NULL AND "currency" IS NOT NULL
      AND valid_gift_value("amount", "currency")
      AND "estimateAmount" IS NULL AND "estimateCurrency" IS NULL
    ELSE
      "amount" IS NULL AND "currency" IS NULL
      AND COALESCE("description", '') ~ '[^[:space:]]'
      AND (("estimateAmount" IS NULL AND "estimateCurrency" IS NULL)
        OR ("estimateAmount" IS NOT NULL AND "estimateCurrency" IS NOT NULL
          AND valid_gift_value("estimateAmount", "estimateCurrency")))
    END
  );

-- Require an original revision before commit, regardless of insertion order within the transaction.
CREATE FUNCTION check_gift_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' AND (NEW."status" <> 'PENDING' OR NEW."version" <> 1 OR NOT EXISTS (
    SELECT FROM "GiftRevision" r WHERE r."giftId" = NEW.id AND r."revisionNo" = 1
      AND r."categoryId" IS NOT DISTINCT FROM NEW."categoryId"
      AND r."authorId" = NEW."collectorId"
  )) THEN
    RAISE EXCEPTION 'Pending gift and original collector revision required' USING ERRCODE = '23514';
  END IF;
  IF NEW."effectiveRevisionId" IS NOT NULL AND NOT EXISTS (
    SELECT FROM "GiftDecision" d JOIN "GiftRevision" r ON r.id = d."revisionId"
    WHERE d."revisionId" = NEW."effectiveRevisionId" AND d."giftId" = NEW.id
      AND d.decision = 'VERIFY' AND d."reviewerId" NOT IN (NEW."collectorId", r."authorId")
  ) THEN
    RAISE EXCEPTION 'Independent verification required' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER gift_history_required AFTER INSERT OR UPDATE ON "Gift"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_gift_history();

REVOKE UPDATE, DELETE ON "GiftRevision", "GiftDecision", "IdempotencyRecord", "Gift" FROM gift_app;
GRANT UPDATE ("status", "version", "effectiveRevisionId", "categoryId") ON "Gift" TO gift_app;
COMMIT;
