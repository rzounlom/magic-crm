# Phase 13H — Migration acceptance

**Date:** 2026-12-01  
**Scope:** every Phase 13 Prisma migration on the release candidate (`phase-13h-acceptance-release-readiness`).  
**Production:** not connected, not read, not migrated.  
**Scenario Lab:** the isolated Scenario Lab project was not connected. The two Scenario Lab rows that already exist in the shared DEV/TEST `_prisma_migrations` tables were read only and left untouched.

**Verdict:** schema design is additive and tenant-safe, and DEV/TEST history is reconciled. **Clean migration rehearsal from the pre-Phase-13 `main` schema is NOT VERIFIED.** It is recorded as a **release blocker** for the Production schema migration (see "Rehearsal status").

---

## 1. Inventory

Pre-Phase-13 `main` (`14c97e7`) ends at `20261110160000_organization_customer_facing_name`. Phase 13 adds five migrations. Phase 13H adds **no** migration (the P1 remediations reuse existing columns).

| # | Migration | Phase / PR | Kind | Tables | Notes |
|---|---|---|---|---|---|
| 1 | `20261201120000_proposal_domain_foundation` | 13B / [#34](https://github.com/rzounlom/magic-crm/pull/34) | Additive + **18 FK renames** | `proposal_sets`, `proposal_options`, `proposal_revisions`, `proposal_line_items` | 11 indexes. The renames are Prisma drift alignment of pre-existing constraint names (see §4). |
| 2 | `20261201180000_proposal_ops_foundation` | 13D / [#36](https://github.com/rzounlom/magic-crm/pull/36) | Additive | `proposal_itinerary_entries` (+ approver FK on revisions) | `IF NOT EXISTS` / `pg_constraint` guards |
| 3 | `20261201190000_proposal_itinerary_line_fk_setnull` | 13D / #36 | FK replace | — | `DROP CONSTRAINT IF EXISTS` + re-add with `ON DELETE SET NULL ("proposalLineItemId")` — **requires PostgreSQL 15+** |
| 4 | `20261201200000_proposal_delivery_comms` | 13F / [#38](https://github.com/rzounlom/magic-crm/pull/38) | Additive | `proposal_delivery_manifests`, `proposal_customer_requests`, `proposal_inbound_messages` | Unique `accessTokenHash`; guarded FKs |
| 5 | `20261201210000_proposal_checkout_booking` | 13G / [#39](https://github.com/rzounlom/magic-crm/pull/39) | Additive | `proposal_optional_enhancements`, `proposal_checkout_attempts`, `proposal_payment_events` | Partial unique index `proposal_checkout_attempts_active_inquiry_unique` (`status IN ('RESERVED','PAYMENT_PENDING','PAYMENT_VERIFIED')`) |

13A ([#33](https://github.com/rzounlom/magic-crm/pull/33)), 13C ([#35](https://github.com/rzounlom/magic-crm/pull/35)) and 13E ([#37](https://github.com/rzounlom/magic-crm/pull/37)) carry no migrations.

## 2. Schema properties checked (by inspection of the SQL)

| Property | Result |
|---|---|
| Ordering | Timestamps are strictly increasing and after the last `main` migration. Each later migration references only tables created by earlier ones. |
| Additive compatibility | No existing column is dropped, retyped, or made NOT NULL. No existing table is rewritten. Existing application code on `main` never reads the new tables. |
| Existing data | No `UPDATE`/`DELETE` of existing rows. Historical quotes and bookings are untouched; no backfill into the proposal domain (by design — historical records are not migrated). |
| Tenant-scoped FKs | Every new child table FKs to its parent on `("organizationId", id)` composite keys, so a row cannot reference another tenant's parent at the database level. |
| Uniqueness | `(organizationId, id)` uniques on every new table; idempotency keys (`manifests.idempotencyKey`, `customer_requests.clientSubmissionId`, `checkout_attempts.idempotencyKey`, `payment_events.providerEventId`, `inbound_messages.providerEventId`) are unique per organization; the active-checkout partial unique index enforces one live checkout per inquiry. |
| Index coverage | Lookups used by services (inquiry → set, manifest by token hash, attempts by manifest/inquiry, events by attempt) are indexed. No sequential-scan hot path found by inspection; no `EXPLAIN` against representative volumes was run (see FINAL-REPORT performance notes). |
| Nullable fields | New nullable columns are optional links (approver, booking id, verified payment fields) and are read defensively. |
| Delete behaviour | `ON DELETE RESTRICT` on tenant/inquiry parents; cascade only revision → its own children (lines, enhancements, itinerary). |
| Lock risk | `CREATE TABLE` / `CREATE INDEX` on new empty tables only. The 13B renames and the 13D FK re-add take short `ACCESS EXCLUSIVE` locks on existing tables (`resource_reservations`, `communication_events`, operating-hours tables, etc.). The FK re-add validates against an empty `proposal_itinerary_entries` table. Expected to be sub-second on current volumes, but **not measured on Production-sized data**. |
| Cleanup ordering | `tests/helpers/cleanup-test-organizations.ts` deletes the new tables child-first, so tenant teardown remains FK-safe. |

## 3. Actual DEV / TEST history (read-only query, 2026-12-01 ~21:55 ET)

Endpoints positively identified before reading: DEV `ep-bold-art-avjy5nt4`, TEST `ep-sparkling-bird-avsqbixx`. Both report PostgreSQL **18.7**. Both have **37** non-rolled-back rows (35 migrations on this branch + 2 Scenario Lab rows).

| Migration | DEV | TEST |
|---|---|---|
| `20261017180000_scenario_lab_foundation` | 2026-10-17T19:47Z — **not on this branch, untouched** | 2026-10-17T19:47Z — **not on this branch, untouched** |
| `20261017200000_scenario_lab_run_lifecycle` | 2026-10-17T19:58Z — **not on this branch, untouched** | 2026-10-17T19:58Z — **not on this branch, untouched** |
| `20261201120000_proposal_domain_foundation` | 2026-12-01T12:23:32Z | 2026-12-01T12:23:46Z |
| `20261201180000_proposal_ops_foundation` | 2026-12-01T17:26:44Z | 2026-12-01T17:26:49Z |
| `20261201190000_proposal_itinerary_line_fk_setnull` | 2026-12-01T17:33:43Z | 2026-12-01T17:33:47Z |
| `20261201200000_proposal_delivery_comms` | 2026-12-01T20:17:28Z | 2026-12-01T20:19:55Z |
| `20261201210000_proposal_checkout_booking` | row 1 **rolled back** 2026-12-02T00:43:41Z; row 2 applied 2026-12-02T00:43:44Z | 2026-12-02T00:44:15Z (single clean apply) |

**Correction of earlier reports:** the 13F summary and full report disagreed about whether 13F was applied to DEV. The `_prisma_migrations` row proves it was applied to DEV at 20:17Z on 2026-12-01, two minutes before TEST.

**DEV 13G incident (from 13G, re-confirmed):** the first apply failed while Postgres parsed the file (a stray dotenv log line in the generated SQL); no statement executed. The row was marked rolled back and the corrected file applied. TEST only received the corrected file.

**Scenario Lab rows:** `prisma migrate status` reports them as unknown to this branch. They were not modified, deleted, or "resolved". Never run `migrate reset` or `migrate dev` against DEV/TEST; use `migrate deploy` only.

**Production:** not connected in Phase 13H. No Phase 13 migration has been applied to Production.

## 4. 13B `RENAME CONSTRAINT` risk (open)

`20261201120000_proposal_domain_foundation` contains **18** unguarded statements of the form:

```sql
ALTER TABLE "resource_reservations" RENAME CONSTRAINT "resource_reservations_org_booking_fkey" TO "resource_reservations_organizationId_bookingId_fkey";
```

Affected tables: `attraction_interest_products`, `communication_events` (2), `knowledge_resource_requirements` (2), `location_operating_hours_exceptions` (2), `location_operating_hours_policies`, `operating_hours_staff_exceptions` (4), `product_resource_requirements`, `resource_reservations` (5).

PostgreSQL has no `RENAME CONSTRAINT IF EXISTS`. If any Production constraint name differs from the name DEV/TEST had on 2026-12-01 (for example because an older migration was hand-repaired, or a name was truncated differently), the whole migration fails inside its transaction and Prisma records a failed row that blocks every later migration until resolved manually.

**Required before Production:** a read-only `pg_constraint` comparison of these 18 source names against the Production schema (no writes), or a rehearsal on a Production-schema branch. If any name is missing, rewrite these statements as guarded `DO $$ … IF EXISTS … $$` blocks **before** merge, as a new reviewed migration edit agreed with the owner (DEV/TEST checksums would then need `migrate resolve` handling). Phase 13H did not change the file.

## 5. PostgreSQL version requirement

Migration 3 uses `ON DELETE SET NULL (column)` (PostgreSQL 15+). DEV/TEST run 18.7. **Production's server version has not been read in Phase 13H**; it must be confirmed ≥ 15 as a pre-release check.

## 6. Rehearsal status — **NOT VERIFIED (release blocker for Production schema migration)**

The brief asks for a migration from the pre-Phase-13 `main` schema to the full release candidate, with representative synthetic legacy data, on a positively identified disposable database.

- No local PostgreSQL or Docker is installed on this workstation (`psql`, `postgres`, `initdb`, `docker` all absent).
- Creating a new Neon branch or project is new (possibly paid) infrastructure and requires owner authorization.
- DEV and TEST are shared and already migrated; resetting them is prohibited.

What **has** been exercised: all five migrations applied forward on DEV and TEST (populated with earlier-phase synthetic data) without error after the 13G file fix, and 37 rows are consistent between them. That is evidence the SQL runs on a database that already contained Phase 12 data, but it is **not** a rehearsal against a Production-shaped schema, and it does not exercise the 18 renames against Production's actual constraint names.

**To close:** with owner approval, create a disposable Neon branch from a Production snapshot (or a restored backup) in an isolated project, run `prisma migrate deploy`, run the read-only smoke queries in the runbook, then delete the branch. Until then the "Additive Production schema migration" readiness verdict stays **NOT VERIFIED**.

## 7. Recovery

- All Phase 13 tables are new, so an application rollback to `main` code is safe while the tables exist (old code ignores them).
- Dropping the new tables is destructive once real proposal data exists; do not do it without a reviewed recovery plan.
- The 13B renames are reversible by an inverse rename migration, but there is no reason to reverse them for an application rollback.
- See `PRODUCTION-RELEASE-RUNBOOK.md` for ordering and decision criteria.
