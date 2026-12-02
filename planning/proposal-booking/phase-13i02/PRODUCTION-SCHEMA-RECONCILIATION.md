# Phase 13I-0.2 — Production schema reconciliation

**Date:** 2026-12-02  
**Compared to:** frozen RC `5252445`, PR #42 docs head `deb708a`, repo migration directories (36).  
**Mutations:** none.

## 1. Verdict

On the Production-linked database (`ep-bold-art-avjy5nt4` / `neondb`):

- Every Phase 13 migration required by the release candidate is **finished**.  
- 13B rename preflight: **SAFE**, 18/18 constraints + 12/12 indexes `ALREADY_MIGRATED_OK` (13I-0.1).  
- Required proposal / capability tables are **present**.  
- Capability defaults remain fail-closed (**0** settings rows).  
- **No further schema migration is required** for a code-only dark deploy of this RC onto this database.

## 2. Migration inventory

| Source | Count |
|---|---|
| Repo `prisma/migrations` directories | 36 |
| DB `_prisma_migrations` rows | 40 (includes 1 rolled-back 13G attempt + Scenario Lab-era extras historically noted) |
| Unfinished rows | 0 |
| Phase 13 finished (unique names) | 6/6 |

### Phase 13 files vs DB

| Migration | In RC | Finished on DB |
|---|---|---|
| `20261201120000_proposal_domain_foundation` | yes | yes |
| `20261201180000_proposal_ops_foundation` | yes | yes |
| `20261201190000_proposal_itinerary_line_fk_setnull` | yes | yes |
| `20261201200000_proposal_delivery_comms` | yes | yes |
| `20261201210000_proposal_checkout_booking` | yes | yes (plus historical rolled-back row) |
| `20261202010000_organization_capability_settings` | yes | yes |

`main` at `14c97e7` still has only pre-Phase-13 migration files in git; the **database** is ahead of **deployed code**. That is expected for a code-only catch-up deploy.

## 3. Object presence (read-only)

Present: `proposal_sets`, `proposal_options`, `proposal_revisions`, `proposal_line_items`, `proposal_itinerary_entries`, `proposal_delivery_manifests`, `proposal_customer_requests`, `proposal_inbound_messages`, `proposal_optional_enhancements`, `proposal_checkout_attempts`, `proposal_payment_events`, `organization_capability_settings`, plus existing `inquiries`, `bookings`, `resource_reservations`.

Sampled required columns for capability settings + proposal set/checkout identity columns: **present** (11 matched).

Checksums: not re-hashed in this phase; finished timestamps and rename preflight semantics match the RC migration SQL. No `prisma migrate resolve` / history edits performed.

## 4. PostgreSQL 16 rehearsal vs Production 18.7

| Topic | Assessment |
|---|---|
| Renames / DDL used in Phase 13 | Standard PostgreSQL; valid on 15+ |
| Actual Production-linked engine | **18.7**, already hosting the applied migrations |
| Disposable PG16 rehearsal | Still valid as a forward-path proof for a **clean** DB; not a blocker here |
| Additional PG18 rehearsal | **Not required** for this already-applied database |

Do not upgrade or downgrade.

## 5. Capability default behavior

`organization_capability_settings` exists with **0** rows. Resolver fail-closed + Production force-off paths in the RC keep employee workspace / delivery / checkout / live payment disabled without env flags.

## 6. Implications for release type

| Release type | Schema action |
|---|---|
| Code-only dark deploy to this DB | **No migrate** required; verify-only optional |
| Migrate-based deploy to a **new** isolated Production DB | Would need full migrate + preflight; not the current topology |
| Blind `prisma migrate deploy` now | Expected no-op for Phase 13 names; still requires `DIRECT_URL` if operator runs Prisma CLI against pooled URL |
