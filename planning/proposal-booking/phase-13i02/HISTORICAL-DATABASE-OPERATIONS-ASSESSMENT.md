# Phase 13I-0.2 — Historical database operations assessment

**Date:** 2026-12-02  
**Scope:** How Phase 13 schema and synthetic fixtures reached the Production-linked database.  
**Mutations this phase:** none.

## 1. Bottom line

The database previously classified as **DEV** (`ep-bold-art-avjy5nt4` / `neondb`) **is** the Neon `main` branch bound to Vercel Production. Phase 13 migrations and synthetic proposal/checkout fixtures were applied there during local Phase 13 work under that DEV classification.

This does **not** prove customer data corruption. Generations has **zero** proposal/delivery/checkout rows. Synthetic activity concentrates on `magiccrm-test-center-b`.

## 2. Confirmed vs inferred vs unknown

| Claim | Status | Evidence |
|---|---|---|
| Neon `main` = Vercel Production branch | **Confirmed** | Neon branch `restricted_actions` + endpoints inventory (13I-0.1) |
| Local `.env` uses that endpoint | **Confirmed** | Host-fragment inspection (this phase) |
| Phase 13 migrations applied on that DB | **Confirmed** | `_prisma_migrations` finished rows + timestamps (read-only) |
| Migrations applied via local Phase 13 `pnpm db:migrate` / `db:deploy` against `.env` | **Inferred** | Timestamps align with Phase 13B–13H.1 calendar; `apply-migrations.mjs` always migrates “development” from process env / `.env` |
| E2E fixture scripts wrote synthetic inquiries/proposals/checkouts there | **Confirmed** | Scripts hard-require `DEV_HOST = ep-bold-art-avjy5nt4`; integrity counts show all proposal rows on synthetic org |
| Integration tests used TEST branch | **Confirmed** | `.env.test` → `ep-sparkling-bird-avsqbixx`; `MAGICCRM_DATABASE_ROLE=test` |
| App Production `DATABASE_URL` Secret host | **Unknown (API)** / **strongly inferred** | Secret decrypt empty via API; Neon binding + live site + historical Phase 10 “Production” scripts using same host |
| Customer bookings/inquiries damaged by Phase 13 | **Not indicated** | Generations proposal tables empty; no capability activation |

## 3. Migration application timeline (UTC, from `_prisma_migrations`)

| Migration | Finished | Notes |
|---|---|---|
| `20261201120000_proposal_domain_foundation` | 2026-12-01 12:23 | 13B |
| `20261201180000_proposal_ops_foundation` | 2026-12-01 17:26 | 13D |
| `20261201190000_proposal_itinerary_line_fk_setnull` | 2026-12-01 17:33 | 13D follow-on |
| `20261201200000_proposal_delivery_comms` | 2026-12-01 20:17 | 13F |
| `20261201210000_proposal_checkout_booking` | rolled back @ 00:43:25 | Historical failed attempt |
| `20261201210000_proposal_checkout_booking` | 2026-12-02 00:43:44 | Successful re-apply (13G) |
| `20261202010000_organization_capability_settings` | 2026-12-02 03:52 | 13H.1 |

Unfinished rows: **none**.  

Mechanism: `scripts/apply-migrations.mjs` runs Prisma against the current “development” env, then repeats deploy on TEST. Local Phase 13 branches therefore migrated Production-linked `main` whenever operators used `.env` without knowing it was Production.

## 4. Fixture / seed pattern

Scripts such as `e2e-ensure-proposal-checkout-inquiry.ts`, `e2e-provision-test-users.ts`, and related helpers:

- Allowlist host `ep-bold-art-avjy5nt4` as “DEV”.  
- Refuse `MAGICCRM_DATABASE_ROLE=test`.  
- Refuse Generations id for some operations.  
- Create synthetic org data, inquiries, catalog products (`e2e-checkout-lane`, `e2e-proposal-pizza`), and proposal/checkout artifacts.

Phase 10* scripts already treated the same host as **Production** for hours/pricing readiness — an earlier naming split that was never reconciled into separate databases.

## 5. Integrity snapshot (aggregates only)

Evidence: `evidence/readonly-integrity.json`, `evidence/org-slug-inventory.json`.

| Population | Count / note |
|---|---|
| Organizations | 3 total |
| `magiccrm-test-center-b` | Present (synthetic) |
| Generations (`mdutc2…`, slug `generations-crm-test-…`) | Present |
| `phase7-rel-…` residual org | Present (historical Phase 7 leftover) |
| Proposal sets / manifests / checkouts / payment events | **All on synthetic org**; Generations **0** |
| Synthetic inquiries / bookings / HOLDs | 165 / 30 / 66 |
| Generations inquiries / bookings | 58 / 7 |
| Capability settings rows | **0** |

## 6. Remediation posture (proposal only — not executed)

1. **Stop** all mutative local/E2E/migrate commands against `ep-bold-art-avjy5nt4` immediately (operational control).  
2. Provision an isolated DEV database (see `DATABASE-ISOLATION-PLAN.md`).  
3. Optional later cleanup authorization: remove synthetic org artifacts and residual Phase 7 org — **separate owner approval**, scoped delete plan, never touch Generations operational rows without explicit review.  
4. Do **not** roll back Phase 13 migrations; schema is required for the dark code deploy and is currently consistent.
