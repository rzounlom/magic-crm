# Phase 13A — Catalog-driven builder & administrator ad-hoc items

## Standard employee path

**Add line item** → searchable catalog picker (tenant + location scoped):

- Search name; filter category / kind  
- Description, unit pricing, pricing method, location applicability  
- Availability/inventory indicators where supported  
- Qty / duration configuration  

Server resolves authoritative price and provenance. Browser prices are never authoritative.

Employees without price override cannot change unit price via UI, API, or payloads.

Qty/duration changes re-run pricing strategy rules (not naive multiply when incorrect).

## Administrator-only ad-hoc

**Permission (recommended key):** `crm.proposals.custom_items.manage`  
Not implied by `crm.quotes.price_override` or `catalog.manage`.

**Add custom item** requires: name, description, qty, unit price (cents), tax treatment, reason, responsible admin. Scoped to tenant + proposal. Never auto-creates catalog products.

### Existing custom items for ordinary editors

Allowed: view, reorder, remove from draft, duplicate proposal preserving frozen economics + auth provenance.  
Forbidden: create, reprice, rename to different product, change tax, material qty/duration economic changes without fresh admin auth.

## Catalog pricing integrity

Preserve product id, pricing source/version, location, UOM, method, effective unit price, overrides, snapshots.

- Sent revisions never silent-reprice when catalog changes  
- Drafts: explicit refresh action  
- WP `approved_plugin_baseline` amounts are not silently replaced by conflicting MagicCRM catalog prices  
- No parallel proposal-specific master catalog  
