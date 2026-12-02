# Phase 13H — Multi-tenant acceptance

**Date:** 2026-12-01  
**Verdict:** tenant isolation is **verified** at the service and database layers with real two-tenant database tests. A **complete browser lifecycle across two distinct synthetic tenants is NOT VERIFIED**: the full inquiry → proposal → delivery → checkout → booking journey has been run in the browser for one synthetic DEV tenant only. The second tenant is exercised by database-backed integration tests and 13D workspace screenshots.

The real Generations organization was not read for writes, altered, or used as a fixture. Fixture scripts refuse its organization id.

---

## 1. No tenant special-casing

- No runtime branch on organization name, slug or id. Synthetic eligibility is configuration only: `MAGICCRM_SYNTHETIC_DELIVERY_ORGANIZATION_IDS` and `MAGICCRM_SYNTHETIC_FULL_PAYMENT_ORGANIZATION_IDS` (comma-separated ids), plus runtime gates.
- Branding comes from each tenant's customer-facing name; customer pages show no CRM navigation and no other-tenant names (13F E2E assertion).
- Pricing policy, deposit percent, tax mode, timezone, operating hours, catalog and resources are all per-organization data read by shared engines.

## 2. Tenant configurations actually used

| Tenant | Where | Configuration exercised |
|---|---|---|
| `magiccrm-test-center-b` (DEV, id `huqlb9wiygqegwo8fy53f8dw`) | Browser E2E (:3001 synthetic, :3000 blocked), 13G/13H screenshots | Live-catalog pricing, 30% deposit (screenshot 05: $127.98 total → $38.39 due, $89.59 remaining) **and** full payment (allow-listed via `MAGICCRM_SYNTHETIC_FULL_PAYMENT_ORGANIZATION_IDS`), optional enhancement, lane resource (`E2E Checkout Lane`, one `bowling-lane`, 60 min), capture email transport |
| Test Center workspace (13D screenshot 15) | Browser, 13D | Second synthetic tenant proposal workspace only (no delivery/checkout) |
| Ephemeral tenants A/B per test | TEST DB integration (`proposal-ops`, `proposal-delivery`, `proposal-checkout`) | Provisioned and torn down per test. Deposit **25% vs 50%** (`snapshots a different deposit for each tenant for the same price`); tax disabled / enabled-and-collected / enabled-not-collected; one-lane vs multi-lane inventory; both in synthetic scope for adversarial tests |
| Generations Adventureplex (`approved_plugin_baseline`) | Not used as a fixture | Policy preserved: baseline `2026-11-02`, `finalLivePriceRevalidation: pending`, `canDeliver: false`, 25% deposit. Checkout correctly treats `approved_plugin_baseline` as ineligible (unit) — this is the "blocked pricing-policy tenant" case, verified by code/unit, not by touching Generations data |

**Brief §28 coverage:**

| Requirement | Status |
|---|---|
| Different branding / customer-facing names | Integration + 13F E2E (one tenant in browser) |
| Different locations / timezones | Integration (location timezone scheduling suites, pre-existing); **not** re-run as a proposal browser journey |
| Different catalogs / pricing methods | Integration per-tenant catalogs; browser: one tenant |
| Different deposit percentages | Integration (25% vs 50%) |
| Tax / fee configurations | Integration (three tax modes) |
| Optional enhancements differ | Integration; browser one tenant |
| Deposit-only tenant vs full-payment tenant | Same DEV tenant toggled by allowlist (13G screenshots 05/06); integration covers `isFullPaymentAllowed` per org |
| Proposal without enhancements | Integration ("approves a simple catalog-only draft that needs no resources") |
| Resource-intensive event | Integration (multi-lane availability, `UNAVAILABLE` when lanes held) |
| Blocked pricing-policy tenant | Unit (`approved_plugin_baseline` ineligible) |
| Full lifecycle on ≥ 2 tenants in the browser | **NOT VERIFIED** (P2-9) |

## 3. Cross-tenant adversarial matrix

All database-backed on TEST unless marked. "Blocked" means `NOT_FOUND`/rejected without disclosing that the foreign row exists.

| Entity | Attack | Result | Evidence |
|---|---|---|---|
| Inquiry / proposal set | Tenant B context reads/mutates A's set | Blocked | I "blocks cross-tenant proposal set access" |
| Proposal options / revisions / line items | B edits A's revision or line | Blocked (org-scoped lookups + composite FKs) | I `proposal-domain`, `proposal-ops` "rejects cross-tenant itinerary, availability, readiness, and approval access" |
| Catalog items | A adds B's product; same tenant wrong location | Blocked | I "blocks cross-location catalog adds" |
| Custom items | via duplication into another tenant | Blocked (duplication is in-tenant only) | I |
| Optional enhancements | product from another org | Blocked (composite FK `(organizationId, productId)`) | R + migration |
| Itineraries / resource ids | cross-tenant itinerary, availability | Blocked | I `proposal-ops` cross-tenant test |
| Delivery manifests | B issues/revokes A's manifest; B reads A's history | Blocked / empty | I `proposal-delivery` "keeps manifests, requests, and synthetic scope tenant-isolated" |
| Customer requests | token of A used against B | Blocked | I `proposal-delivery`, U `customer-request` |
| Communication history | B lists A's inquiry history | Empty | I |
| Checkout attempts | A's customer token with B's attempt id (read, cancel, pay) | Blocked | I "isolates checkout attempts, payment events, recovery, and Home counts across two synthetic tenants" (13H) |
| Payment sessions / events | signed event naming A's organization with B's attempt | Rejected | I (13H two-tenant), I "rejects unsigned, tampered, and cross-tenant payment events" |
| Reservations (HOLDs) | B's checkout consuming A's inventory | Impossible: resource ids are tenant-scoped; HOLDs carry `organizationId` | I + R |
| Bookings | B's recovery/retry against A's attempt | Blocked | I (13H two-tenant: staff retry and Home counts per tenant) |
| Reconciliation records | Home tile counts | Per-tenant only | I (13H) |
| Same tenant, wrong inquiry | request/checkout using a manifest for another inquiry | Blocked (manifest binds inquiry) | U, R |

Trusted tenant context: employee operations take `organizationId` from the authenticated `RequestContext`; customer operations take it from the manifest resolved by token hash. No service accepts `organizationId` from a browser payload.

Database reinforcement: every Phase 13 table uses composite `(organizationId, id)` foreign keys (see `MIGRATION-ACCEPTANCE.md` §2).

## 4. Remaining work

1. Add a second allow-listed DEV tenant (different timezone, deposit percent, catalog) to the checkout E2E and screenshot run (P2-9).
2. Run the proposal browser journey in a non-Eastern timezone tenant.
