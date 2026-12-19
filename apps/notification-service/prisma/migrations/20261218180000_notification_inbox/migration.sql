BEGIN;
DO $$
BEGIN
  IF current_database() <> 'wgms_notification_db' OR current_user <> 'notification_migrator' THEN
    RAISE EXCEPTION 'Unexpected migration database or identity';
  END IF;
END $$;

-- CreateEnum
CREATE TYPE "NotificationKind" AS ENUM ('USER_INVITATION', 'EVENT_CREATED', 'INVITATION_DELIVERY', 'RSVP_SUBMITTED', 'GIFT_SUBMITTED', 'GIFT_VERIFIED', 'GIFT_REJECTED', 'PASSWORD_RESET', 'SECURITY_ALERT');

-- CreateEnum
CREATE TYPE "Channel" AS ENUM ('IN_APP', 'EMAIL');

-- CreateTable
CREATE TABLE "Notification" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "eventId" UUID,
    "template" "NotificationKind" NOT NULL,
    "safePayload" JSONB NOT NULL DEFAULT '{}',
    "dedupeKey" VARCHAR(200) NOT NULL,
    "readAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NotificationPreference" (
    "userId" UUID NOT NULL,
    "channel" "Channel" NOT NULL,
    "kind" "NotificationKind" NOT NULL,
    "enabled" BOOLEAN NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "NotificationPreference_pkey" PRIMARY KEY ("userId","channel","kind")
);

-- CreateTable
CREATE TABLE "InboxCommand" (
    "userId" UUID NOT NULL,
    "key" UUID NOT NULL,
    "requestHash" TEXT NOT NULL,
    "result" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InboxCommand_pkey" PRIMARY KEY ("userId","key")
);

-- CreateTable
CREATE TABLE "DeliveryAttempt" (
    "id" UUID NOT NULL,
    "notificationId" UUID NOT NULL,
    "attemptNo" INTEGER NOT NULL,
    "providerId" TEXT,
    "status" TEXT NOT NULL,
    "nextAttemptAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DeliveryAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Notification_userId_readAt_idx" ON "Notification"("userId", "readAt");

-- CreateIndex
CREATE INDEX "Notification_userId_eventId_idx" ON "Notification"("userId", "eventId");

-- CreateIndex
CREATE INDEX "Notification_userId_createdAt_id_idx" ON "Notification"("userId", "createdAt", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Notification_userId_dedupeKey_key" ON "Notification"("userId", "dedupeKey");

-- CreateIndex
CREATE INDEX "DeliveryAttempt_status_nextAttemptAt_idx" ON "DeliveryAttempt"("status", "nextAttemptAt");

-- CreateIndex
CREATE UNIQUE INDEX "DeliveryAttempt_notificationId_attemptNo_key" ON "DeliveryAttempt"("notificationId", "attemptNo");

-- AddForeignKey
ALTER TABLE "DeliveryAttempt" ADD CONSTRAINT "DeliveryAttempt_notificationId_fkey" FOREIGN KEY ("notificationId") REFERENCES "Notification"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "Notification" ADD CHECK (length(trim("dedupeKey")) > 0),
  ADD CHECK (("eventId" IS NULL) = (template IN ('USER_INVITATION','PASSWORD_RESET','SECURITY_ALERT'))),
  ADD CHECK ("safePayload" = '{}'::jsonb);
ALTER TABLE "NotificationPreference" ADD CHECK (version > 0);
ALTER TABLE "DeliveryAttempt" ADD CHECK ("attemptNo" > 0);
REVOKE UPDATE, DELETE ON "InboxCommand" FROM notification_app;
REVOKE UPDATE ON "Notification" FROM notification_app;
GRANT UPDATE ("readAt") ON "Notification" TO notification_app;
COMMIT;
