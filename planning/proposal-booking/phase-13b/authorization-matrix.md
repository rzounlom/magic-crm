# Phase 13B — Authorization matrix

| Action | Admin | Event Sales | Front Desk / Ops |
|---|---|---|---|
| View proposal set | Y (`crm.inquiries.view`) | Y | N |
| Create/edit options | Y | Y (`crm.inquiries.manage`) | N |
| Add catalog lines | Y | Y | N |
| Change qty/duration (catalog) | Y | Y | N |
| Reorder lines/options | Y | Y | N |
| Remove lines | Y | Y | N |
| Create/edit ad-hoc economics | Y (`crm.proposals.custom_items.manage`) | N | N |
| Price override (future catalog override path) | Y (`crm.quotes.price_override`) | N | N |
| Internal approve revision | Y | Y (`crm.quotes.approve`) | N |
| Send / deliver | Blocked by existing `canDeliver` policy | Blocked | N |
| Cross-tenant access | Denied | Denied | Denied |
