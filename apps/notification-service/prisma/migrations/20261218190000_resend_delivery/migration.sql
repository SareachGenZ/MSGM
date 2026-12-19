BEGIN;
DO $$
BEGIN
  IF current_database() <> 'wgms_notification_db' OR current_user <> 'notification_migrator' THEN
    RAISE EXCEPTION 'Unexpected migration database or identity';
  END IF;
END $$;

-- AlterTable
ALTER TABLE "DeliveryAttempt" ADD COLUMN     "failureCode" TEXT,
ADD COLUMN     "leaseUntil" TIMESTAMPTZ(3),
ADD COLUMN     "payloadHash" TEXT;

-- CreateTable
CREATE TABLE "ResendReceipt" (
    "messageId" VARCHAR(128) NOT NULL,
    "providerId" UUID NOT NULL,
    "status" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ResendReceipt_pkey" PRIMARY KEY ("messageId")
);

-- CreateIndex
CREATE INDEX "ResendReceipt_providerId_status_idx" ON "ResendReceipt"("providerId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "DeliveryAttempt_providerId_key" ON "DeliveryAttempt"("providerId");


ALTER TABLE "DeliveryAttempt" ADD CHECK ("attemptNo" BETWEEN 1 AND 6);
REVOKE UPDATE ON "ResendReceipt" FROM notification_app;
COMMIT;
