BEGIN;
DO $$
BEGIN
  IF current_database() <> 'wgms_gift_db' OR current_user <> 'gift_migrator' THEN
    RAISE EXCEPTION 'Unexpected Gift migration target';
  END IF;
END $$;

-- Apply separation of duties to every decision, including rejection and correction.
CREATE FUNCTION require_independent_reviewer() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "Gift" g JOIN "GiftRevision" r
      ON r."eventId" = g."eventId" AND r."giftId" = g.id
    WHERE g."eventId" = NEW."eventId" AND g.id = NEW."giftId"
      AND r.id = NEW."revisionId"
      AND NEW."reviewerId" IN (g."collectorId", r."authorId")
  ) THEN
    RAISE EXCEPTION 'Independent verification required' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER independent_gift_review BEFORE INSERT ON "GiftDecision"
  FOR EACH ROW EXECUTE FUNCTION require_independent_reviewer();
COMMIT;
