-- CreateTable
CREATE TABLE "ProjectionCheckpoint" (
    "consumer" TEXT NOT NULL,
    "partition" TEXT NOT NULL,
    "eventId" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProjectionCheckpoint_pkey" PRIMARY KEY ("consumer","partition")
);

-- CreateTable
CREATE TABLE "GiftProjection" (
    "giftId" UUID NOT NULL,
    "eventId" UUID NOT NULL,
    "aggregateVersion" INTEGER NOT NULL,
    "status" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "categoryId" UUID,
    "categoryNameSnapshot" TEXT,
    "effectiveAmount" DECIMAL,
    "currency" TEXT,
    "estimateAmount" DECIMAL,
    "estimateCurrency" TEXT,
    "guestId" UUID NOT NULL,
    "collectorId" UUID NOT NULL,
    "collectedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "GiftProjection_pkey" PRIMARY KEY ("giftId")
);

-- CreateTable
CREATE TABLE "GuestProjection" (
    "guestId" UUID NOT NULL,
    "eventId" UUID NOT NULL,
    "categoryId" UUID,
    "attendanceStatus" TEXT,
    "archived" BOOLEAN NOT NULL,
    "aggregateVersion" INTEGER NOT NULL,

    CONSTRAINT "GuestProjection_pkey" PRIMARY KEY ("guestId")
);

-- CreateIndex
CREATE INDEX "ProjectionCheckpoint_eventId_updatedAt_idx" ON "ProjectionCheckpoint"("eventId", "updatedAt");

-- CreateIndex
CREATE INDEX "GiftProjection_eventId_status_currency_idx" ON "GiftProjection"("eventId", "status", "currency");

-- CreateIndex
CREATE INDEX "GiftProjection_eventId_collectedAt_idx" ON "GiftProjection"("eventId", "collectedAt");

-- CreateIndex
CREATE INDEX "GuestProjection_eventId_categoryId_idx" ON "GuestProjection"("eventId", "categoryId");
