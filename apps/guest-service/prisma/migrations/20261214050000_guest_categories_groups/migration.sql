BEGIN;
DO $$
BEGIN
  IF current_database() <> 'wgms_guest_db' OR current_user <> 'guest_migrator' THEN
    RAISE EXCEPTION 'Unexpected migration database or identity';
  END IF;
END $$;

-- CreateTable
CREATE TABLE "GuestCategory" (
    "id" UUID NOT NULL,
    "eventId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "normalizedName" TEXT NOT NULL,
    "archivedAt" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "GuestCategory_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "GuestCategory_valid_invariants" CHECK (
        "version" > 0
        AND btrim("name") <> ''
        AND btrim("normalizedName") <> ''
    )
);

-- CreateTable
CREATE TABLE "GuestGroup" (
    "id" UUID NOT NULL,
    "eventId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "normalizedName" TEXT NOT NULL,
    "description" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "GuestGroup_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "GuestGroup_valid_invariants" CHECK (
        "version" > 0
        AND btrim("name") <> ''
        AND btrim("normalizedName") <> ''
    )
);

-- CreateTable
CREATE TABLE "GuestGroupMember" (
    "id" UUID NOT NULL,
    "eventId" UUID NOT NULL,
    "groupId" UUID NOT NULL,
    "guestId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GuestGroupMember_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Guest_eventId_categoryId_idx" ON "Guest"("eventId", "categoryId");

-- CreateIndex
CREATE INDEX "GuestCategory_eventId_archivedAt_createdAt_id_idx" ON "GuestCategory"("eventId", "archivedAt", "createdAt", "id");

-- CreateIndex
CREATE UNIQUE INDEX "GuestCategory_eventId_id_key" ON "GuestCategory"("eventId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "GuestCategory_eventId_normalizedName_key" ON "GuestCategory"("eventId", "normalizedName");

-- CreateIndex
CREATE INDEX "GuestGroup_eventId_createdAt_id_idx" ON "GuestGroup"("eventId", "createdAt", "id");

-- CreateIndex
CREATE UNIQUE INDEX "GuestGroup_eventId_id_key" ON "GuestGroup"("eventId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "GuestGroup_eventId_normalizedName_key" ON "GuestGroup"("eventId", "normalizedName");

-- CreateIndex
CREATE INDEX "GuestGroupMember_eventId_guestId_idx" ON "GuestGroupMember"("eventId", "guestId");

-- CreateIndex
CREATE UNIQUE INDEX "GuestGroupMember_eventId_groupId_guestId_key" ON "GuestGroupMember"("eventId", "groupId", "guestId");

-- AddForeignKey
ALTER TABLE "Guest" ADD CONSTRAINT "Guest_eventId_categoryId_fkey" FOREIGN KEY ("eventId", "categoryId") REFERENCES "GuestCategory"("eventId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GuestGroupMember" ADD CONSTRAINT "GuestGroupMember_eventId_groupId_fkey" FOREIGN KEY ("eventId", "groupId") REFERENCES "GuestGroup"("eventId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GuestGroupMember" ADD CONSTRAINT "GuestGroupMember_eventId_guestId_fkey" FOREIGN KEY ("eventId", "guestId") REFERENCES "Guest"("eventId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
COMMIT;
