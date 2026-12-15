BEGIN;
DO $$
BEGIN
  IF current_database() <> 'wgms_gift_db' OR current_user <> 'gift_migrator' THEN
    RAISE EXCEPTION 'Unexpected Gift migration target';
  END IF;
END $$;

ALTER TABLE "GiftCorrection"
  ADD COLUMN "decisionId" UUID UNIQUE REFERENCES "GiftDecision"(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  ADD CONSTRAINT correction_decision_required CHECK (("status" = 'PENDING') = ("decisionId" IS NULL));

-- A decision must belong to this proposal and agree with the effective gift.
CREATE FUNCTION check_correction_decision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'PENDING' THEN
      RAISE EXCEPTION 'New correction must be pending' USING ERRCODE = '23514';
    END IF;
  ELSIF OLD.status <> 'PENDING' OR NEW.status = 'PENDING' OR NOT EXISTS (
    SELECT 1 FROM "GiftDecision" d
    JOIN "Gift" g ON g.id = d."giftId" AND g."eventId" = d."eventId"
    WHERE d.id = NEW."decisionId" AND d."eventId" = NEW."eventId" AND d."giftId" = NEW."giftId"
      AND d."revisionId" = NEW."proposedRevisionId" AND d."reviewerId" <> NEW."requestedBy"
      AND g.status = 'VERIFIED' AND g.version = NEW."baseVersion" + 2
      AND ((NEW.status = 'APPROVED' AND d.decision = 'VERIFY' AND g."effectiveRevisionId" = NEW."proposedRevisionId")
        OR (NEW.status = 'REJECTED' AND d.decision = 'REJECT' AND g."effectiveRevisionId" = NEW."baseRevisionId"))
  ) THEN
    RAISE EXCEPTION 'Invalid correction decision' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER correction_decision BEFORE INSERT OR UPDATE ON "GiftCorrection"
  FOR EACH ROW EXECUTE FUNCTION check_correction_decision();
GRANT UPDATE ("status", "decisionId") ON "GiftCorrection" TO gift_app;
COMMIT;
