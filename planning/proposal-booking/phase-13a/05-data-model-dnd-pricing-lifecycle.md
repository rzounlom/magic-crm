# Phase 13A — Data model, ordering, pricing, lifecycles

## Conceptual entities → 13B tables

| Concept | 13B persistence |
|---|---|
| Proposal set | `ProposalSet` (1 per inquiry) |
| Proposal option | `ProposalOption` (N alternatives) |
| Proposal revision | `ProposalRevision` (draft / approved / sent) |
| Line item | `ProposalLineItem` (`sortOrder`, catalog or ad-hoc) |
| Itinerary | Chronological entries (≠ display order); deepen in 13D |
| Delivery / access | Existing token + `CommunicationEvent` (later phases) |
| Booking | Existing `Booking` from **accepted** option only |

Labels like “Best Value” are configurable presentation, not schema enums.

## Drag-and-drop (13C UI; 13B server)

- Per-revision independent `sortOrder`  
- Desktop DnD + touch + keyboard (recommend `@dnd-kit`)  
- Reorder: preserve ids/prices/qty; no total change; no auto-approve/send  
- Order appears in editor, preview, email, booking summary  

## Pricing

Reuse `src/server/catalog/pricing.ts` and deposit helpers. Integer cents. Server authoritative; browser optimistic feedback only. Reorder does not change money. Preserve `approved_plugin_baseline` + `canDeliver: false`. Do not promote Generations to `tenant_live` in 13A–H.

## Independent state machines

| Machine | Notes |
|---|---|
| Inquiry | Existing statuses / sales stages |
| Proposal revision | draft → approved → sent; edits to sent create new draft |
| Delivery | gated; approve ≠ send |
| Customer decision | accept / request changes (later) |
| Reservation | HOLD vs BOOKED |
| Booking | PENDING_PAYMENT vs CONFIRMED |
| Payment | not activated |

Material financial/resource edits invalidate prior approval/availability; presentation-only reorder does not.
