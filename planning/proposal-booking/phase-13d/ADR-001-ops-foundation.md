# ADR-001 — Phase 13D operational foundation (pricing, itinerary, availability, approval)

**Status:** Accepted for Phase 13D implementation  
**Date:** 2026-12-01  
**Branch:** `phase-13d-proposal-ops-foundation`

## Context

Phase 13C delivered the employee proposal builder on additive `Proposal*` tables. Phase 13D must connect that builder to existing MagicCRM engines without creating parallel pricing, inventory, availability, or booking systems.

## Decision

### Reuse (no second engines)

| Concern | Reuse |
|---|---|
| Line pricing | `priceProduct` / `src/server/catalog/pricing.ts` |
| Deposit | `Organization.depositPercent` → `depositRequiredCents` via `recalculateProposalMoney` |
| Tax | `loadTaxConfigForProposal` + `calculateTax` — persist only when status is chargeable/calculated; never invent $0 for unresolved |
| Resource requirements | `deriveCatalogResourceRequirements` from `ProductResourceRequirement` |
| Availability (read-only) | `loadLocationAvailabilitySnapshot` + `evaluateAvailabilitySnapshot` + `evaluateWritableOccupancy({ consumeException: false })` |
| Operating hours | Existing scheduling guards |
| Internal approval permission | `crm.quotes.approve` via extended `markRevisionApprovedInternal` |

### Explicitly avoid

- `checkResourceAvailability` as the primary path (it runs `releaseExpiredHolds`)
- `placeProposalHold` / `checkInquiryAvailability` writes from the proposal builder
- WP staff-quote delivery path for proposal send
- Promoting pricing to `tenant_live` or changing `canDeliver: false`

### Additive persistence

1. **`ProposalRevision` columns** (nullable, backward compatible):
   - `taxBreakdown` Json — diagnostics when tax runs
   - `approvalSnapshot` Json — immutable approved content pack
   - `approvedByUserProfileId`
   - `availabilityCheckedAt`, `availabilityStatus`, `availabilityFingerprint`, `availabilityResult` Json
   - `resourceFingerprint`, `resourceRequirementsSnapshot` Json

2. **`ProposalItineraryEntry` table** — chronological schedule per revision; independent of `ProposalLineItem.sortOrder`.
   - Optional `proposalLineItemId` link for billable activities
   - Non-billable rows (`kind = NON_BILLABLE`) never create financial lines
   - Cascades with revision

### Fees

No fee engine exists. Do not invent fees. Surface “fees not configured” only when a future fee source exists; otherwise omit fee lines.

### WordPress baseline

Keep `WP_BASELINE_CATALOG_MIX` closed. Catalog adds on baseline revisions remain blocked until an explicit adapter (out of 13D activation scope). Pricing provenance remains distinguishable on lines/revisions.

### Approval vs delivery

Internal approval snapshots content and records actor/time. It does **not** set `canDeliver`, send email, create HOLDs, or bookings. Delivery remains gated by existing WP/staff-quote policy.

## Consequences

- Migration is additive; existing app continues without reading new columns/tables.
- Availability checks are advisory and stale when resource-affecting fields change.
- Mutually exclusive proposal alternatives are evaluated independently (requirements are not summed across options).
