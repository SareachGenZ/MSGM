BEGIN;
DO $$
BEGIN
  IF current_database() <> 'wgms_event_db' OR current_user <> 'event_migrator' THEN
    RAISE EXCEPTION 'Unexpected migration database or identity';
  END IF;
END $$;

-- CreateEnum
CREATE TYPE "EventStatus" AS ENUM ('DRAFT', 'UPCOMING', 'ACTIVE', 'COMPLETED', 'ARCHIVED', 'CANCELLED');

-- CreateTable
CREATE TABLE "WeddingEvent" (
    "id" UUID NOT NULL,
    "ownerId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "coupleNames" TEXT[] NOT NULL,
    "startsAt" TIMESTAMPTZ(3) NOT NULL,
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Phnom_Penh',
    "venue" TEXT,
    "location" TEXT,
    "contact" TEXT,
    "description" TEXT,
    "coverFileId" UUID,
    "status" "EventStatus" NOT NULL DEFAULT 'DRAFT',
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "WeddingEvent_pkey" PRIMARY KEY ("id"),
    CHECK ("version" > 0 AND btrim("title") <> '' AND btrim("timezone") <> '')
);

-- CreateTable
CREATE TABLE "EventStatusHistory" (
    "id" UUID NOT NULL,
    "eventId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "fromStatus" "EventStatus" NOT NULL,
    "toStatus" "EventStatus" NOT NULL,
    "reason" TEXT,
    "version" INTEGER NOT NULL,
    "correlationId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EventStatusHistory_pkey" PRIMARY KEY ("id")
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
CREATE INDEX "WeddingEvent_ownerId_status_idx" ON "WeddingEvent"("ownerId", "status");

-- CreateIndex
CREATE INDEX "WeddingEvent_startsAt_idx" ON "WeddingEvent"("startsAt");

-- CreateIndex
CREATE INDEX "EventStatusHistory_eventId_createdAt_idx" ON "EventStatusHistory"("eventId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "EventStatusHistory_eventId_version_key" ON "EventStatusHistory"("eventId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "OutboxEvent_eventId_key" ON "OutboxEvent"("eventId");

-- CreateIndex
CREATE INDEX "OutboxEvent_publishedAt_nextAttemptAt_idx" ON "OutboxEvent"("publishedAt", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "OutboxEvent_aggregateId_aggregateVersion_idx" ON "OutboxEvent"("aggregateId", "aggregateVersion");

-- AddForeignKey
ALTER TABLE "EventStatusHistory" ADD CONSTRAINT "EventStatusHistory_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "WeddingEvent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "EventStatusHistory" ADD CONSTRAINT "history_reason" CHECK (
  ("fromStatus" <> 'ARCHIVED' AND "toStatus" <> 'CANCELLED')
  OR ("reason" IS NOT NULL AND "reason" ~ '[^[:space:]]')
);
REVOKE UPDATE, DELETE ON "EventStatusHistory" FROM event_app;
REVOKE DELETE ON "WeddingEvent" FROM event_app;

CREATE FUNCTION guard_event_lifecycle() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'DRAFT' OR NEW.version <> 1 THEN
      RAISE EXCEPTION 'Events must start in draft at version one';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.status = 'CANCELLED' OR (OLD.status = 'ARCHIVED' AND
    (NEW.status <> 'COMPLETED' OR
     (to_jsonb(NEW) - ARRAY['status','version','updatedAt']) IS DISTINCT FROM
     (to_jsonb(OLD) - ARRAY['status','version','updatedAt']))) THEN
    RAISE EXCEPTION 'Event is read-only';
  END IF;
  IF NEW.status <> OLD.status AND (NEW.version <> OLD.version + 1 OR NOT (
    (OLD.status = 'DRAFT' AND NEW.status IN ('UPCOMING','CANCELLED')) OR
    (OLD.status = 'UPCOMING' AND NEW.status IN ('ACTIVE','CANCELLED')) OR
    (OLD.status = 'ACTIVE' AND NEW.status IN ('COMPLETED','CANCELLED')) OR
    (OLD.status = 'COMPLETED' AND NEW.status = 'ARCHIVED') OR
    (OLD.status = 'ARCHIVED' AND NEW.status = 'COMPLETED')
  )) THEN
    RAISE EXCEPTION 'Invalid event transition';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "check_lifecycle" BEFORE INSERT OR UPDATE ON "WeddingEvent"
  FOR EACH ROW EXECUTE FUNCTION guard_event_lifecycle();

-- Check at commit so a conditional update can acquire the version first.
CREATE FUNCTION require_event_audit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM "EventStatusHistory" h JOIN "OutboxEvent" o
      ON o."aggregateId" = h."eventId" AND o."aggregateVersion" = h.version
    WHERE h."eventId" = NEW.id AND h.version = NEW.version
      AND h."fromStatus" = OLD.status AND h."toStatus" = NEW.status
      AND o."eventIdScope" = NEW.id AND o."eventType" = 'event.status_changed'
      AND o."correlationId" = h."correlationId"
      AND o."payloadJson"->>'actorId' = h."actorId"::text
      AND o."payloadJson"->>'fromStatus' = OLD.status::text
      AND o."payloadJson"->>'toStatus' = NEW.status::text
  ) THEN
    RAISE EXCEPTION 'Missing lifecycle audit';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER "check_event_audit" AFTER UPDATE ON "WeddingEvent"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (OLD.status <> NEW.status)
  EXECUTE FUNCTION require_event_audit();
COMMIT;
