BEGIN;
DO $$
BEGIN
  IF current_database() <> 'wgms_file_db' OR current_user <> 'file_migrator' THEN
    RAISE EXCEPTION 'Unexpected migration database or identity';
  END IF;
END $$;

-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "FileStatus" AS ENUM ('INTENT', 'UPLOADED', 'QUARANTINED', 'READY', 'EXPIRED', 'DELETED');

-- CreateEnum
CREATE TYPE "FileOwner" AS ENUM ('EVENT', 'GUEST', 'GIFT', 'REPORT');

-- CreateTable
CREATE TABLE "FileObject" (
    "id" UUID NOT NULL,
    "eventId" UUID NOT NULL,
    "ownerType" "FileOwner" NOT NULL,
    "ownerId" UUID NOT NULL,
    "uploaderId" UUID NOT NULL,
    "objectKey" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "checksum" VARCHAR(64) NOT NULL,
    "generation" TEXT,
    "status" "FileStatus" NOT NULL DEFAULT 'INTENT',
    "expiresAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FileObject_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UploadIntent" (
    "fileId" UUID NOT NULL,
    "eventId" UUID NOT NULL,
    "uploaderId" UUID NOT NULL,
    "key" UUID NOT NULL,
    "completionKey" UUID,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "completedAt" TIMESTAMPTZ(3),

    CONSTRAINT "UploadIntent_pkey" PRIMARY KEY ("fileId")
);

-- CreateIndex
CREATE UNIQUE INDEX "FileObject_objectKey_key" ON "FileObject"("objectKey");

-- CreateIndex
CREATE INDEX "FileObject_eventId_ownerType_ownerId_idx" ON "FileObject"("eventId", "ownerType", "ownerId");

-- CreateIndex
CREATE INDEX "FileObject_status_expiresAt_idx" ON "FileObject"("status", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "UploadIntent_eventId_uploaderId_key_key" ON "UploadIntent"("eventId", "uploaderId", "key");

-- CreateIndex
CREATE UNIQUE INDEX "UploadIntent_eventId_uploaderId_completionKey_key" ON "UploadIntent"("eventId", "uploaderId", "completionKey");

-- AddForeignKey
ALTER TABLE "UploadIntent" ADD CONSTRAINT "UploadIntent_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "FileObject"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "FileObject"
  ADD CHECK ("sizeBytes" BETWEEN 1 AND 10485760),
  ADD CHECK ("mimeType" IN ('image/jpeg','image/png','image/webp','application/pdf')),
  ADD CHECK ("checksum" ~ '^[0-9a-f]{64}$'),
  ADD CHECK ("ownerType" <> 'EVENT' OR "ownerId" = "eventId"),
  ADD CHECK ("status" <> 'READY' OR "generation" IS NOT NULL);
ALTER TABLE "UploadIntent" ADD CHECK (("completedAt" IS NULL) = ("completionKey" IS NULL));
REVOKE UPDATE, DELETE ON "FileObject", "UploadIntent" FROM file_app;
GRANT UPDATE ("generation", "status", "expiresAt") ON "FileObject" TO file_app;
GRANT UPDATE ("completedAt", "completionKey") ON "UploadIntent" TO file_app;
COMMIT;
