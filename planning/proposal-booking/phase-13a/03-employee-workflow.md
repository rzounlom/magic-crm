# Phase 13A — Employee proposal workflow

## Journey

Intake received → Prepare proposals → Customize options → Review pricing & availability → Approve → Preview customer email → Send (when eligible) → Customer response → Booking & deposit → Confirmation.

## Workspace placement

Integrate into existing inquiry detail (`EmployeeInquiryTabs`), not a disconnected app.

## Employee capabilities (authorized roles)

- Create one or more proposals (not forced to three)
- Generate recommendations from tenant templates (future)
- Duplicate / rename / reorder proposals; mark recommended
- Edit customer-facing descriptions
- Add catalog items; remove; modify permitted qty/duration
- Reorder line items (DnD in 13C; server order in 13B)
- Price override only with `crm.quotes.price_override`
- Ad-hoc items only with dedicated admin permission
- Itinerary / resource requirements (13D)
- Auto-recalculate totals (server authoritative)
- Preview customer proposal; save drafts; revise sent → new draft
- Review communication history

## Role preservation

| Role | Proposal edit | Ad-hoc | Price override | Approve |
|---|---|---|---|---|
| Administrator | Yes | Yes | Yes | Yes |
| Event Sales | Yes (standard) | No | No | Yes |
| Front Desk / Operations | No new edit rights | No | No | No |

Internal approve ≠ send. Delivery remains gated until operational verification.
