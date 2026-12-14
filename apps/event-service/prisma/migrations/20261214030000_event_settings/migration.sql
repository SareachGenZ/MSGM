BEGIN;
DO $$
BEGIN
  IF current_database() <> 'wgms_event_db' OR current_user <> 'event_migrator' THEN
    RAISE EXCEPTION 'Unexpected migration database or identity';
  END IF;
END $$;

-- Existing events use the approved currency pair until an explicit update.
CREATE TABLE "EventSetting" (
  "eventId" UUID PRIMARY KEY REFERENCES "WeddingEvent"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "allowedCurrencies" TEXT[] NOT NULL CHECK (
    "allowedCurrencies" IN (ARRAY['KHR'], ARRAY['USD'], ARRAY['KHR','USD'])
  ),
  "version" INTEGER NOT NULL CHECK ("version" > 0)
);
REVOKE DELETE, UPDATE ON "EventSetting" FROM event_app;
GRANT UPDATE ("allowedCurrencies", "version") ON "EventSetting" TO event_app;
COMMIT;
