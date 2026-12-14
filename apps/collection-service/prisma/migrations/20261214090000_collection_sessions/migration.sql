BEGIN;
DO $$
BEGIN
  IF current_database() <> 'wgms_collection_db' OR current_user <> 'collection_migrator' THEN
    RAISE EXCEPTION 'Unexpected Collection migration target';
  END IF;
END $$;

-- CreateEnum
CREATE TYPE "CollectionSessionStatus" AS ENUM ('DRAFT', 'OPEN', 'CLOSED');

-- CreateEnum
CREATE TYPE "CollectorStatus" AS ENUM ('ACTIVE', 'REVOKED');

-- CreateTable
CREATE TABLE "CollectionSession" (
    "id" UUID NOT NULL,
    "eventId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "status" "CollectionSessionStatus" NOT NULL DEFAULT 'DRAFT',
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "openedAt" TIMESTAMPTZ(3),
    "closedAt" TIMESTAMPTZ(3),

    CONSTRAINT "CollectionSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CollectorAssignment" (
    "id" UUID NOT NULL,
    "eventId" UUID NOT NULL,
    "sessionId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "status" "CollectorStatus" NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CollectorAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CollectionSession_eventId_status_idx" ON "CollectionSession"("eventId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "CollectionSession_eventId_id_key" ON "CollectionSession"("eventId", "id");

-- CreateIndex
CREATE INDEX "CollectorAssignment_eventId_userId_status_idx" ON "CollectorAssignment"("eventId", "userId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "CollectorAssignment_sessionId_userId_key" ON "CollectorAssignment"("sessionId", "userId");

-- AddForeignKey
ALTER TABLE "CollectorAssignment" ADD CONSTRAINT "CollectorAssignment_eventId_sessionId_fkey" FOREIGN KEY ("eventId", "sessionId") REFERENCES "CollectionSession"("eventId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "CollectionSession"
  ADD CHECK ("version" > 0 AND "name" ~ '[^[:space:]]'),
  ADD CHECK (
    ("status" = 'DRAFT' AND "openedAt" IS NULL AND "closedAt" IS NULL)
    OR ("status" = 'OPEN' AND "openedAt" IS NOT NULL AND "closedAt" IS NULL)
    OR ("status" = 'CLOSED' AND "openedAt" IS NOT NULL AND "closedAt" IS NOT NULL AND "closedAt" >= "openedAt")
  );
REVOKE DELETE ON "CollectionSession", "CollectorAssignment" FROM collection_app;
COMMIT;
