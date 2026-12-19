BEGIN;
DO $$
BEGIN
  IF current_database() <> 'wgms_notification_db' OR current_user <> 'notification_migrator' THEN
    RAISE EXCEPTION 'Unexpected migration database or identity';
  END IF;
END $$;

ALTER TABLE "Notification" ADD COLUMN "inApp" BOOLEAN NOT NULL DEFAULT true;
CREATE TABLE "NotificationReceipt" (
  "eventId" UUID PRIMARY KEY,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
REVOKE UPDATE, DELETE ON "NotificationReceipt" FROM notification_app;
COMMIT;
