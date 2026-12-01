-- Phase 13D follow-up: a composite FK with plain ON DELETE SET NULL would also null the
-- NOT NULL "organizationId" column and fail. Null only the optional line link (PostgreSQL 15+).
ALTER TABLE "proposal_itinerary_entries"
  DROP CONSTRAINT IF EXISTS "proposal_itinerary_entries_line_fkey";

ALTER TABLE "proposal_itinerary_entries"
  ADD CONSTRAINT "proposal_itinerary_entries_line_fkey"
  FOREIGN KEY ("organizationId", "proposalLineItemId")
  REFERENCES "proposal_line_items"("organizationId", "id")
  ON DELETE SET NULL ("proposalLineItemId") ON UPDATE CASCADE;
