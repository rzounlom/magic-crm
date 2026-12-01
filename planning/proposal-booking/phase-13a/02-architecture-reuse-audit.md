# Phase 13A — MagicCRM architecture reuse audit

**Baseline:** `main` @ `14c97e7` (post Phase 12O).  
**Method:** Repository evidence only. No second pricing/availability/booking engine.

## Verified capabilities

| Area | Evidence | Reuse for proposals |
|---|---|---|
| Tenancy | `Organization`, `Location`, org-scoped FKs (`prisma/schema.prisma`) | All proposal entities org+location scoped |
| Inquiry | `Inquiry` + sales/workflow stages | Proposal workspace on inquiry detail |
| Plans today | `EventPlanRecommendation` + JSON `payload` (no Prisma `EventPlan`) | Compatibility path; new first-class proposal tables in 13B |
| Line items today | TS `EventPlanLineItem` requires `productId`; **no `sortOrder`** | New `ProposalLineItem` with `sortOrder` |
| Catalog | `Product`, `ProductCategory`, `ProductPrice` strategies | Catalog picker source of truth |
| Pricing | `src/server/catalog/pricing.ts` | Authoritative cents; deposit helpers |
| Staff WP quotes | `wp-staff-quote-draft-service.ts`, `canDeliver` policy | Keep parallel until cutover; preserve baseline |
| HOLD / availability | `resource-availability-service`, `proposal-hold-service` | Reuse; HOLD ≠ booking |
| Booking | `pending-booking-service.confirmPendingBooking`, `BookingLineItem.sortOrder` | Only accepted option → booking |
| Deposit | `Organization.depositPercent` (schema default **30**) | Snapshot onto revisions; never hardcode 25% |
| RBAC | `src/types/permissions.ts`, default groups | New ad-hoc permission separate from price override |
| Email | `email-provider.ts` (`none`/`console`/`resend`) + `CommunicationEvent` | Preview then gated send |
| Public token | `/plan/[token]`, hashed conversation token | Extend; do not invent new token system |
| DnD | **None** in dependencies | Add `@dnd-kit` in Phase 13C |
| Tests | Extensive quote/booking/catalog/HOLD suites | Extend with cross-tenant + ad-hoc negatives |

## Parallel paths to converge (not fork)

1. Catalog-generated Good / Recommended / Premium recommendations  
2. Live-agent working plans  
3. WP staff quote drafts (`AGENT_WORKING`)

Phase 13B+ introduces a unified employee-authored proposal domain while leaving these paths operational.

## Gaps addressed by 13B+

| Gap | Plan |
|---|---|
| Multi editable alternatives | `ProposalSet` / `ProposalOption` |
| Persistent line order | `ProposalLineItem.sortOrder` + reorder API |
| Ad-hoc items | Admin-only permission + audit |
| Immutable sent content | `ProposalRevision` snapshots |
| Customer delivery go-live | Still gated (`canDeliver: false`) until 13I |
| Payment | Permissions exist; no processor yet (13G) |
| Catalog sync admin Generations gate | Document; do not broaden in 13B |

## Explicit non-reuse

- Do not copy FEC OPS WordPress iframe plugin into MagicCRM.  
- Do not treat sample ZIP prices as Production.  
- Do not special-case Generations in application architecture.
