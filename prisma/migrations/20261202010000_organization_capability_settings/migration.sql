-- Phase 13H.1: per-organization capability exposure for Phase 13 proposal surfaces.
-- Additive only. Every capability defaults false and no row is inserted for existing
-- organizations, so the resolver treats every tenant as fully disabled after deploy.
CREATE TABLE IF NOT EXISTS "organization_capability_settings" (
    "organizationId" TEXT NOT NULL,
    "employeeProposalWorkspace" BOOLEAN NOT NULL DEFAULT false,
    "customerProposalDelivery" BOOLEAN NOT NULL DEFAULT false,
    "customerProposalAccess" BOOLEAN NOT NULL DEFAULT false,
    "customerCheckout" BOOLEAN NOT NULL DEFAULT false,
    "livePayment" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "organization_capability_settings_pkey" PRIMARY KEY ("organizationId")
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'organization_capability_settings_organizationId_fkey'
  ) THEN
    ALTER TABLE "organization_capability_settings"
      ADD CONSTRAINT "organization_capability_settings_organizationId_fkey"
      FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
