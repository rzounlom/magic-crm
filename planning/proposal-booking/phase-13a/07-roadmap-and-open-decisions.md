# Phase 13A — Roadmap & open decisions

## Phased sequence (refined)

| Phase | Focus | Note |
|---|---|---|
| **13A** | Architecture + design | This package |
| **13B** | Persistent domain + services + auth + ordering API | Dual-tenant fixtures early |
| **13C** | Employee builder UI, catalog picker, DnD | |
| **13D** | Pricing depth, itinerary, resources, approval | Keep WP baseline frozen |
| **13E** | Customer comparison/detail | No checkout yet |
| **13F** | Email preview/delivery plumbing (still gated) | |
| **13G** | Hosted payment + booking confirmation | Owner picks provider |
| **13H** | Cross-tenant regression hardening | Complements early fixtures |
| **13I** | Controlled Production activation | Explicit owner approval |

Multi-tenancy is required in every phase, not deferred solely to 13H.

## Open decisions for owner

1. Confirm permission key `crm.proposals.custom_items.manage` (admin-only).  
2. Confirm non-admin duplicate/revise retains **frozen** custom-line economics.  
3. Payment provider shortlist (e.g. Stripe Connect).  
4. Tenant-configurable presentation section labels vs freeform.  
5. Timeline to retire WP staff-quote path vs catalog-native proposals.  
6. When to lift Generations-only catalog-sync admin UI gate.

## Safeguards (unchanged through 13H unless 13I)

`approved_plugin_baseline`, `finalLivePriceRevalidation: pending`, `canDeliver: false`, tenant deposit policy (Generations dataset may be 25%; schema default 30), VERIFIED hours, HOLD≠confirm, WP plugin, no Scenario Lab, no Production customer writes in design phases.
