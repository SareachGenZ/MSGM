BEGIN;
DO $$
BEGIN
  IF current_database() <> 'wgms_guest_db' OR current_user <> 'guest_migrator' THEN
    RAISE EXCEPTION 'Unexpected migration database or identity';
  END IF;
END $$;

-- CreateIndex
CREATE INDEX "Guest_eventId_phone_idx" ON "Guest"("eventId", "phone");

-- CreateIndex
CREATE INDEX "Guest_eventId_email_idx" ON "Guest"("eventId", "email");

-- CreateIndex
CREATE INDEX "Guest_eventId_archivedAt_normalizedName_id_idx" ON "Guest"("eventId", "archivedAt", "normalizedName", "id");
COMMIT;
