BEGIN;
DO $$
BEGIN
  IF current_database() <> 'wgms_invitation_db' OR current_user <> 'invitation_migrator' THEN
    RAISE EXCEPTION 'Unexpected migration database or identity';
  END IF;
END $$;

-- CreateEnum
CREATE TYPE "ResponseIntent" AS ENUM ('ATTENDING', 'NOT_ATTENDING', 'MAYBE');

-- CreateTable
CREATE TABLE "Rsvp" (
    "id" UUID NOT NULL,
    "eventId" UUID NOT NULL,
    "invitationId" UUID NOT NULL,
    "response" "ResponseIntent" NOT NULL,
    "companionCount" INTEGER NOT NULL,
    "notes" VARCHAR(1000),
    "version" INTEGER NOT NULL,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Rsvp_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RsvpHistory" (
    "id" UUID NOT NULL,
    "eventId" UUID NOT NULL,
    "invitationId" UUID NOT NULL,
    "response" "ResponseIntent" NOT NULL,
    "companionCount" INTEGER NOT NULL,
    "notes" VARCHAR(1000),
    "version" INTEGER NOT NULL,
    "actorType" TEXT NOT NULL DEFAULT 'STAFF',
    "actorId" UUID NOT NULL,
    "key" UUID NOT NULL,
    "correlationId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RsvpHistory_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Rsvp_invitationId_key" ON "Rsvp"("invitationId");

-- CreateIndex
CREATE INDEX "Rsvp_eventId_response_idx" ON "Rsvp"("eventId", "response");

-- CreateIndex
CREATE UNIQUE INDEX "Rsvp_eventId_invitationId_key" ON "Rsvp"("eventId", "invitationId");

-- CreateIndex
CREATE INDEX "RsvpHistory_eventId_invitationId_createdAt_idx" ON "RsvpHistory"("eventId", "invitationId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "RsvpHistory_eventId_actorId_key_key" ON "RsvpHistory"("eventId", "actorId", "key");

-- CreateIndex
CREATE UNIQUE INDEX "RsvpHistory_eventId_invitationId_version_key" ON "RsvpHistory"("eventId", "invitationId", "version");

-- AddForeignKey
ALTER TABLE "Rsvp" ADD CONSTRAINT "Rsvp_eventId_invitationId_fkey" FOREIGN KEY ("eventId", "invitationId") REFERENCES "Invitation"("eventId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "RsvpHistory" ADD CONSTRAINT "RsvpHistory_eventId_invitationId_fkey" FOREIGN KEY ("eventId", "invitationId") REFERENCES "Rsvp"("eventId", "invitationId") ON DELETE RESTRICT ON UPDATE RESTRICT;


ALTER TABLE "Rsvp" ADD CHECK (version > 0 AND "companionCount" BETWEEN 0 AND 50
  AND (response <> 'NOT_ATTENDING' OR "companionCount" = 0));
ALTER TABLE "RsvpHistory" ADD CHECK ("actorType" = 'STAFF' AND version > 0 AND "companionCount" BETWEEN 0 AND 50
  AND (response <> 'NOT_ATTENDING' OR "companionCount" = 0));
REVOKE UPDATE, DELETE ON "RsvpHistory" FROM invitation_app;
REVOKE DELETE ON "Rsvp" FROM invitation_app;
COMMIT;
