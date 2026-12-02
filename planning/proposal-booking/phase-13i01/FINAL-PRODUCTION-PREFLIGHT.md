# Phase 13I-0.1 — Final Production migration preflight

**Date:** 2026-12-02  
**Status:** Executed read-only against the **Vercel Production-linked Neon branch**.  
**Result:** `SAFE TO DEPLOY (rename preflight)` with all 18 constraints + 12 indexes `ALREADY_MIGRATED_OK`.  
**Caveat:** That branch’s endpoint is also the workspace’s local `.env` database. Owner must confirm topology before treating this as exclusive Production.

**Production writes:** none. **Scenario Lab:** not connected. **No migrate deploy.**

## 1. Target identity used for this run

| Field | Value |
|---|---|
| Vercel project | `rzounloms-projects/magic-crm` |
| Neon project | `magic-crm-qa` (`cool-lab-28657038`) |
| Neon branch | `main` (`br-long-cake-avccqj4e`, restricted as “vercel production branch”) |
| Endpoint | `ep-bold-art-avjy5nt4` |
| Database | `neondb` |
| Expect-host | `ep-bold-art-avjy5nt4` |
| Credential source | local `.env` `DIRECT_URL` (same host) |
| Role observed | `neondb_owner` |
| Transaction | `transaction_read_only=on` inside `sql.begin("read only", …)` |

Excluded endpoints (not used):

- TEST `ep-sparkling-bird-avsqbixx`
- Scenario Lab `ep-lucky-hall-av5j542n`

## 2. Read-only guarantee (re-verified)

`scripts/phase-13-migration-preflight.ts` still runs every query inside one postgres.js `sql.begin("read only", …)` transaction, requires `--expect-host`, and issues only `SELECT`s. Companion snapshot also used `read only` and reported `transaction_read_only=on`.

## 3. Server and migration history

| Check | Result |
|---|---|
| PostgreSQL | **18.7** (rehearsal was disposable PG **16**; DEV/TEST preflights in 13H.1 were already on 18.7) |
| Extensions | `btree_gist`, `plpgsql` |
| Preflight applied migration count | **38** finished non-rolled-back (script report) |
| Snapshot `_prisma_migrations` rows | **40** total; **0** unfinished; includes one **rolled-back** row for `20261201210000_proposal_checkout_booking` plus a later successful apply of the same name |
| Last migration | `20261202010000_organization_capability_settings` |
| Phase 13B applied | **true** |
| `organization_capability_settings` rows | **0** (fail-closed; no tenant activation) |

### Phase 13 migrations present on this branch

| Migration | Finished | Rolled back |
|---|---|---|
| `20261201120000_proposal_domain_foundation` | yes | no |
| `20261201180000_proposal_ops_foundation` | yes | no |
| `20261201190000_proposal_itinerary_line_fk_setnull` | yes | no |
| `20261201200000_proposal_delivery_comms` | yes | no |
| `20261201210000_proposal_checkout_booking` | no | **yes** (historical) |
| `20261201210000_proposal_checkout_booking` | yes | no |
| `20261202010000_organization_capability_settings` | yes | no |

**Release implication:** on this topology, Phase 13 schema is **already present**. A future `prisma migrate deploy` against this same database is expected to be a no-op for these migrations, not a green-field apply. The disposable PG16 rehearsal still validates the forward path for a **clean** pre-Phase-13 database; it does not describe this branch’s current state.

## 4. All 18 constraint rename prerequisites

Evidence: `evidence/preflight-vercel-production-branch.txt` / `.json`.

| # | Table | Source | Target | Source state | Target state | Result |
|---|---|---|---|---|---|---|
| 1 | `attraction_interest_products` | `…attractionInterestI` | `…attractionInte_fkey` | absent (renamed) | present | `ALREADY_MIGRATED_OK` |
| 2 | `communication_events` | `…org_booking_fkey` | `…bookingId_fkey` | absent | present | `ALREADY_MIGRATED_OK` |
| 3 | `communication_events` | `…org_inquiry_fkey` | `…inquiryId_fkey` | absent | present | `ALREADY_MIGRATED_OK` |
| 4 | `knowledge_resource_requirements` | `…org_item_fkey` | `…salesKnowle_fkey` | absent | present | `ALREADY_MIGRATED_OK` |
| 5 | `knowledge_resource_requirements` | `…org_type_fkey` | `…resourceTyp_fkey` | absent | present | `ALREADY_MIGRATED_OK` |
| 6 | `location_operating_hours_exceptions` | `…locationId_f` | `…locatio_fkey` | absent | present | `ALREADY_MIGRATED_OK` |
| 7 | `location_operating_hours_exceptions` | `…policyId_fke` | `…policyI_fkey` | absent | present | `ALREADY_MIGRATED_OK` |
| 8 | `location_operating_hours_policies` | `…locationId_fke` | `…locationI_fkey` | absent | present | `ALREADY_MIGRATED_OK` |
| 9 | `operating_hours_staff_exceptions` | `…org_authorizedBy_fkey` | `…authorized_fkey` | absent | present | `ALREADY_MIGRATED_OK` |
| 10 | `operating_hours_staff_exceptions` | `…org_booking_fkey` | `…bookingId_fkey` | absent | present | `ALREADY_MIGRATED_OK` |
| 11 | `operating_hours_staff_exceptions` | `…org_inquiry_fkey` | `…inquiryId_fkey` | absent | present | `ALREADY_MIGRATED_OK` |
| 12 | `operating_hours_staff_exceptions` | `…org_revokedBy_fkey` | `…revokedByU_fkey` | absent | present | `ALREADY_MIGRATED_OK` |
| 13 | `product_resource_requirements` | `…resourceTypeId_fke` | `…resourceTypeI_fkey` | absent | present | `ALREADY_MIGRATED_OK` |
| 14 | `resource_reservations` | `…org_booking_fkey` | `…bookingId_fkey` | absent | present | `ALREADY_MIGRATED_OK` |
| 15 | `resource_reservations` | `…org_createdBy_fkey` | `…createdByUserProfileI_fkey` | absent | present | `ALREADY_MIGRATED_OK` |
| 16 | `resource_reservations` | `…org_inquiry_fkey` | `…inquiryId_fkey` | absent | present | `ALREADY_MIGRATED_OK` |
| 17 | `resource_reservations` | `…org_location_fkey` | `…locationId_fkey` | absent | present | `ALREADY_MIGRATED_OK` |
| 18 | `resource_reservations` | `…org_resource_fkey` | `…resourceId_fkey` | absent | present | `ALREADY_MIGRATED_OK` |

All 12 index renames: `ALREADY_MIGRATED_OK`. Pending **0**. Failures **0**.

**Overall:** `RESULT: SAFE TO DEPLOY (rename preflight)`.

## 5. Compatibility vs rehearsal

| Topic | Disposable PG16 rehearsal (13H.1) | Vercel-linked main (this run) |
|---|---|---|
| Starting schema | pre-Phase-13 `main` dump | Phase 13 already applied |
| PG major | 16 | **18.7** |
| 13B rename outcome | applied cleanly in rehearsal; partial-apply risk demonstrated on missing source | targets already present |
| Capability settings | created empty | present, **0** rows |

Partial-apply risk remains material for any **other** database that still has source names and has not applied 13B. It is not the active failure mode on this already-migrated branch.

## 6. Remaining blockers related to preflight

1. Owner confirmation that Vercel Production `DATABASE_URL` Secret targets this same endpoint (Secret value not readable via env pull).  
2. Owner decision on shared DEV/Production topology.  
3. Add Production `DIRECT_URL` before any migrate command if `DATABASE_URL` is pooled.  
4. Backup/PITR window currently **6 hours** on `free_v3` — see `BACKUP-AND-RECOVERY-VERIFICATION.md`.
