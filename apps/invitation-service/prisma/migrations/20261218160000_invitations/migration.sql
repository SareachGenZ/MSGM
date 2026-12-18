BEGIN;
DO $$
BEGIN
  IF current_database() <> 'wgms_invitation_db' OR current_user <> 'invitation_migrator' THEN
    RAISE EXCEPTION 'Unexpected migration database or identity';
  END IF;
END $$;

-- CreateEnum
CREATE TYPE "DeliveryStatus" AS ENUM ('DRAFT', 'QUEUED', 'SENT', 'DELIVERED', 'VIEWED', 'FAILED', 'CANCELLED');

-- CreateTable
CREATE TABLE "Invitation" (
    "id" UUID NOT NULL,
    "eventId" UUID NOT NULL,
    "guestId" UUID NOT NULL,
    "referenceHash" TEXT NOT NULL,
    "deliverySummaryStatus" "DeliveryStatus" NOT NULL DEFAULT 'DRAFT',
    "expiresAt" TIMESTAMPTZ(3),
    "revokedAt" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Invitation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InvitationDelivery" (
    "id" UUID NOT NULL,
    "eventId" UUID NOT NULL,
    "invitationId" UUID NOT NULL,
    "channel" TEXT NOT NULL DEFAULT 'EMAIL',
    "providerMessageId" TEXT,
    "status" "DeliveryStatus" NOT NULL DEFAULT 'QUEUED',
    "attempt" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InvitationDelivery_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InvitationCommand" (
    "eventId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "key" UUID NOT NULL,
    "requestHash" TEXT NOT NULL,
    "invitationId" UUID NOT NULL,
    "version" INTEGER NOT NULL,

    CONSTRAINT "InvitationCommand_pkey" PRIMARY KEY ("eventId","actorId","key")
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
CREATE UNIQUE INDEX "Invitation_referenceHash_key" ON "Invitation"("referenceHash");

-- CreateIndex
CREATE INDEX "Invitation_eventId_guestId_idx" ON "Invitation"("eventId", "guestId");

-- CreateIndex
CREATE INDEX "Invitation_eventId_createdAt_id_idx" ON "Invitation"("eventId", "createdAt", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Invitation_eventId_id_key" ON "Invitation"("eventId", "id");

-- CreateIndex
CREATE INDEX "InvitationDelivery_invitationId_createdAt_idx" ON "InvitationDelivery"("invitationId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "InvitationDelivery_eventId_invitationId_attempt_key" ON "InvitationDelivery"("eventId", "invitationId", "attempt");

-- CreateIndex
CREATE UNIQUE INDEX "OutboxEvent_eventId_key" ON "OutboxEvent"("eventId");

-- CreateIndex
CREATE INDEX "OutboxEvent_publishedAt_nextAttemptAt_idx" ON "OutboxEvent"("publishedAt", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "OutboxEvent_aggregateId_aggregateVersion_idx" ON "OutboxEvent"("aggregateId", "aggregateVersion");

-- AddForeignKey
ALTER TABLE "InvitationDelivery" ADD CONSTRAINT "InvitationDelivery_eventId_invitationId_fkey" FOREIGN KEY ("eventId", "invitationId") REFERENCES "Invitation"("eventId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "Invitation" ADD CHECK (version > 0 AND "referenceHash" ~ '^[0-9a-f]{64}$'),
 ADD CHECK (("revokedAt" IS NOT NULL) = ("deliverySummaryStatus" = 'CANCELLED'));
ALTER TABLE "InvitationDelivery" ADD CHECK (attempt > 0 AND status <> 'DRAFT' AND channel = 'EMAIL');
REVOKE UPDATE, DELETE ON "InvitationCommand" FROM invitation_app;
REVOKE DELETE ON "Invitation", "InvitationDelivery" FROM invitation_app;
COMMIT;
