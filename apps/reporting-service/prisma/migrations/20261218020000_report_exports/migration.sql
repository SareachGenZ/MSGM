-- CreateEnum
CREATE TYPE "ExportStatus" AS ENUM ('QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED', 'EXPIRED');

-- CreateTable
CREATE TABLE "ReportJob" (
    "id" UUID NOT NULL,
    "eventId" UUID NOT NULL,
    "requestedBy" UUID NOT NULL,
    "key" UUID NOT NULL,
    "requestHash" TEXT NOT NULL,
    "filtersJson" JSONB NOT NULL,
    "format" TEXT NOT NULL,
    "timezone" TEXT NOT NULL,
    "correlationId" TEXT NOT NULL,
    "status" "ExportStatus" NOT NULL DEFAULT 'QUEUED',
    "leaseId" UUID,
    "leaseUntil" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "snapshotAt" TIMESTAMPTZ(3),
    "expiresAt" TIMESTAMPTZ(3),
    "errorCode" TEXT,

    CONSTRAINT "ReportJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReportSnapshot" (
    "jobId" UUID NOT NULL,
    "totalsJson" JSONB NOT NULL,
    "sourceWatermark" TEXT NOT NULL,
    "generatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ReportSnapshot_pkey" PRIMARY KEY ("jobId")
);

-- CreateTable
CREATE TABLE "ExportArtifact" (
    "jobId" UUID NOT NULL,
    "content" BYTEA NOT NULL,

    CONSTRAINT "ExportArtifact_pkey" PRIMARY KEY ("jobId")
);

-- CreateTable
CREATE TABLE "OutboxEvent" (
    "id" UUID NOT NULL,
    "eventId" UUID NOT NULL,
    "aggregateId" UUID NOT NULL,
    "aggregateVersion" INTEGER NOT NULL,
    "eventType" TEXT NOT NULL,
    "schemaVersion" INTEGER NOT NULL,
    "eventIdScope" UUID NOT NULL,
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
CREATE INDEX "ReportJob_eventId_createdAt_idx" ON "ReportJob"("eventId", "createdAt");

-- CreateIndex
CREATE INDEX "ReportJob_status_leaseUntil_createdAt_idx" ON "ReportJob"("status", "leaseUntil", "createdAt");

-- CreateIndex
CREATE INDEX "ReportJob_status_expiresAt_idx" ON "ReportJob"("status", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "ReportJob_eventId_key_key" ON "ReportJob"("eventId", "key");

-- CreateIndex
CREATE UNIQUE INDEX "OutboxEvent_eventId_key" ON "OutboxEvent"("eventId");

-- CreateIndex
CREATE INDEX "OutboxEvent_publishedAt_nextAttemptAt_idx" ON "OutboxEvent"("publishedAt", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "OutboxEvent_eventIdScope_occurredAt_idx" ON "OutboxEvent"("eventIdScope", "occurredAt");

-- AddForeignKey
ALTER TABLE "ReportSnapshot" ADD CONSTRAINT "ReportSnapshot_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "ReportJob"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExportArtifact" ADD CONSTRAINT "ExportArtifact_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "ReportJob"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
REVOKE UPDATE, DELETE ON TABLE "ReportSnapshot" FROM reporting_app;
