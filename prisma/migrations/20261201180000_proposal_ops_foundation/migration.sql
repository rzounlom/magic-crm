-- Phase 13D: additive proposal ops foundation (tax/availability snapshots + itinerary).
-- Backward compatible: existing app continues without reading new columns/tables.

ALTER TABLE "proposal_revisions"
  ADD COLUMN IF NOT EXISTS "taxBreakdown" JSONB,
  ADD COLUMN IF NOT EXISTS "approvalSnapshot" JSONB,
  ADD COLUMN IF NOT EXISTS "approvedByUserProfileId" TEXT,
  ADD COLUMN IF NOT EXISTS "availabilityCheckedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "availabilityStatus" VARCHAR(24),
  ADD COLUMN IF NOT EXISTS "availabilityFingerprint" VARCHAR(128),
  ADD COLUMN IF NOT EXISTS "availabilityResult" JSONB,
  ADD COLUMN IF NOT EXISTS "resourceFingerprint" VARCHAR(128),
  ADD COLUMN IF NOT EXISTS "resourceRequirementsSnapshot" JSONB;

CREATE TABLE IF NOT EXISTS "proposal_itinerary_entries" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "proposalRevisionId" TEXT NOT NULL,
  "kind" VARCHAR(24) NOT NULL,
  "title" VARCHAR(160) NOT NULL,
  "description" VARCHAR(2000),
  "startOffsetMinutes" INTEGER NOT NULL,
  "durationMinutes" INTEGER NOT NULL,
  "proposalLineItemId" TEXT,
  "locationLabel" VARCHAR(160),
  "customerInstructions" VARCHAR(2000),
  "internalNote" VARCHAR(2000),
  "sortOrder" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "proposal_itinerary_entries_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "proposal_itinerary_entries_organizationId_id_key"
  ON "proposal_itinerary_entries"("organizationId", "id");

CREATE INDEX IF NOT EXISTS "proposal_itinerary_entries_organizationId_proposalRevisionId_sortOrder_idx"
  ON "proposal_itinerary_entries"("organizationId", "proposalRevisionId", "sortOrder");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'proposal_revisions_approvedByUserProfileId_fkey'
  ) THEN
    ALTER TABLE "proposal_revisions"
      ADD CONSTRAINT "proposal_revisions_approvedByUserProfileId_fkey"
      FOREIGN KEY ("organizationId", "approvedByUserProfileId")
      REFERENCES "user_profiles"("organizationId", "id")
      ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'proposal_itinerary_entries_organizationId_fkey'
  ) THEN
    ALTER TABLE "proposal_itinerary_entries"
      ADD CONSTRAINT "proposal_itinerary_entries_organizationId_fkey"
      FOREIGN KEY ("organizationId") REFERENCES "organizations"("id")
      ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'proposal_itinerary_entries_revision_fkey'
  ) THEN
    ALTER TABLE "proposal_itinerary_entries"
      ADD CONSTRAINT "proposal_itinerary_entries_revision_fkey"
      FOREIGN KEY ("organizationId", "proposalRevisionId")
      REFERENCES "proposal_revisions"("organizationId", "id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'proposal_itinerary_entries_line_fkey'
  ) THEN
    ALTER TABLE "proposal_itinerary_entries"
      ADD CONSTRAINT "proposal_itinerary_entries_line_fkey"
      FOREIGN KEY ("organizationId", "proposalLineItemId")
      REFERENCES "proposal_line_items"("organizationId", "id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
