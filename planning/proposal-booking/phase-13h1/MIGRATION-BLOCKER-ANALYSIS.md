# Phase 13H.1 — Migration blocker analysis (P1-E)

**Date:** 2026-12-01
**Branch:** `phase-13h1-release-blocker-remediation` (stacked on `phase-13h-acceptance-release-readiness`, PR #40)
**Production:** not connected, not read, not migrated. **Scenario Lab:** not connected.

## 1. Original finding (Phase 13H)

The 13H defect register recorded P1-E like this: *"Migration rehearsal remains unverified, including an unguarded Phase 13B `RENAME CONSTRAINT`."* `MIGRATION-ACCEPTANCE.md` §4 and §6 add the detail:

- `20261201120000_proposal_domain_foundation` contains 18 unguarded `ALTER TABLE … RENAME CONSTRAINT` statements. PostgreSQL has no `RENAME CONSTRAINT IF EXISTS`.
- 13H never rehearsed the release from the pre-Phase-13 `main` schema, because the workstation had no local PostgreSQL.
- 13H assumed that a failed rename would fail "inside its transaction". Phase 13H.1 shows that assumption is **wrong** (§5).

## 2. Exact location

| Item | Value |
|---|---|
| Migration directory | `prisma/migrations/20261201120000_proposal_domain_foundation/` |
| File | `migration.sql` |
| Constraint renames | 18 statements, lines 128–179 (every third line) |
| Index renames | 12 `ALTER INDEX … RENAME TO` statements, lines 224–257. These are also unguarded and fail the same way. |
| Origin | Prisma `migrate dev` drift alignment. The old names came from hand-written guarded SQL in pre-Phase-13 migrations (e.g. `*_org_booking_fkey`) or were truncated to 63 characters by PostgreSQL. Prisma's naming convention renames them to its own truncated `*_fkey`/`*_idx`/`*_key` form. |

### 2.1 The 18 constraint renames (source → target)

| # | Table | Source name (pre-13B) | Target name |
|---|---|---|---|
| 1 | `attraction_interest_products` | `attraction_interest_products_organizationId_attractionInterestI` | `attraction_interest_products_organizationId_attractionInte_fkey` |
| 2 | `communication_events` | `communication_events_org_booking_fkey` | `communication_events_organizationId_bookingId_fkey` |
| 3 | `communication_events` | `communication_events_org_inquiry_fkey` | `communication_events_organizationId_inquiryId_fkey` |
| 4 | `knowledge_resource_requirements` | `knowledge_resource_requirements_org_item_fkey` | `knowledge_resource_requirements_organizationId_salesKnowle_fkey` |
| 5 | `knowledge_resource_requirements` | `knowledge_resource_requirements_org_type_fkey` | `knowledge_resource_requirements_organizationId_resourceTyp_fkey` |
| 6 | `location_operating_hours_exceptions` | `location_operating_hours_exceptions_organizationId_locationId_f` | `location_operating_hours_exceptions_organizationId_locatio_fkey` |
| 7 | `location_operating_hours_exceptions` | `location_operating_hours_exceptions_organizationId_policyId_fke` | `location_operating_hours_exceptions_organizationId_policyI_fkey` |
| 8 | `location_operating_hours_policies` | `location_operating_hours_policies_organizationId_locationId_fke` | `location_operating_hours_policies_organizationId_locationI_fkey` |
| 9 | `operating_hours_staff_exceptions` | `operating_hours_staff_exceptions_org_authorizedBy_fkey` | `operating_hours_staff_exceptions_organizationId_authorized_fkey` |
| 10 | `operating_hours_staff_exceptions` | `operating_hours_staff_exceptions_org_booking_fkey` | `operating_hours_staff_exceptions_organizationId_bookingId_fkey` |
| 11 | `operating_hours_staff_exceptions` | `operating_hours_staff_exceptions_org_inquiry_fkey` | `operating_hours_staff_exceptions_organizationId_inquiryId_fkey` |
| 12 | `operating_hours_staff_exceptions` | `operating_hours_staff_exceptions_org_revokedBy_fkey` | `operating_hours_staff_exceptions_organizationId_revokedByU_fkey` |
| 13 | `product_resource_requirements` | `product_resource_requirements_organizationId_resourceTypeId_fke` | `product_resource_requirements_organizationId_resourceTypeI_fkey` |
| 14 | `resource_reservations` | `resource_reservations_org_booking_fkey` | `resource_reservations_organizationId_bookingId_fkey` |
| 15 | `resource_reservations` | `resource_reservations_org_createdBy_fkey` | `resource_reservations_organizationId_createdByUserProfileI_fkey` |
| 16 | `resource_reservations` | `resource_reservations_org_inquiry_fkey` | `resource_reservations_organizationId_inquiryId_fkey` |
| 17 | `resource_reservations` | `resource_reservations_org_location_fkey` | `resource_reservations_organizationId_locationId_fkey` |
| 18 | `resource_reservations` | `resource_reservations_org_resource_fkey` | `resource_reservations_organizationId_resourceId_fkey` |

The 12 index renames are listed verbatim in `evidence/preflight-dev.txt`.

## 3. Expected and actual states

| State | Source names | Target names | Evidence |
|---|---|---|---|
| Expected pre-13B schema (`main` `14c97e7`, 30 migrations) | all 30 present | none present | Local PG 16 rehearsal baseline: `PENDING_OK` × 30 (`evidence/rehearsal/02-preflight-baseline.txt`) |
| DEV `ep-bold-art-avjy5nt4` (PG 18.7) | none present | all 30 present | `ALREADY_MIGRATED_OK` × 30 (`evidence/preflight-dev.txt`) |
| TEST `ep-sparkling-bird-avsqbixx` (PG 18.7) | none present | all 30 present | `ALREADY_MIGRATED_OK` × 30 (`evidence/preflight-test.txt`) |
| Production | **unknown** | **unknown** | Not connected in this phase |

On DEV and TEST:

- **Applied:** the migration has been applied and recorded. Its `_prisma_migrations` row is finished and not rolled back. Both databases have 38 applied rows: the branch's 36 migrations (30 from `main`, 5 from Phase 13, and the 13H.1 capability migration) plus 2 Scenario Lab rows that were left untouched. `prisma migrate status` on DEV reports "Database schema is up to date".
- **Checksum:** recorded. 13H.1 did **not** edit the migration file, so the stored checksum still matches.
- **Semantics:** the renamed constraints keep their original definitions. The dumped definitions (`evidence/renamed-constraint-inspection.txt`) show composite `("organizationId", x) → parent("organizationId", id)` foreign keys with `ON UPDATE CASCADE ON DELETE RESTRICT` on both DEV and TEST. A rename never changes a constraint's definition.
- **Drift:** there is no drift in the 30 renamed objects. Separately, `prisma migrate diff` (migrations → `schema.prisma`) reports four **name-only** differences in the 13D tables (`proposal_itinerary_entries` × 3, `proposal_revisions` × 1; see `evidence/rehearsal/10-schema-drift.txt`). This is pre-existing cosmetic drift from guarded 13D SQL and is not a blocker. It is recorded as P3-11: the next `migrate dev` would propose renaming those four objects.

## 4. Failure mechanism

`prisma migrate deploy` runs each migration file once. If any of the 30 source names is missing from the table (for example, a hand-repaired constraint, or a different truncation on an older database), PostgreSQL raises `42704 constraint … does not exist`. Prisma then records the migration as **failed** (`finished_at` NULL), and **P3018** blocks every later migration until someone intervenes.

Affected migration paths:

1. **Fresh deploy from `main` (Production's path).** Only a problem if Production's constraint names differ from `main`'s migration history. They should match if Production was only ever migrated with `migrate deploy`. That has not been verified.
2. **DEV/TEST.** Already migrated. Not affected.
3. **Any database that was hand-renamed** (both or neither name present). The preflight detects it (§6).

## 5. Rehearsed failure (local PG 16, disposable database `magiccrm_edge`)

Evidence: `evidence/rehearsal/edge-drifted-constraint/`.

1. Applied the `main` baseline (30 migrations).
2. Simulated drift by renaming `resource_reservations_org_booking_fkey` to `resource_reservations_booking_hand_repaired_fkey`.
3. **Preflight** returned `RESULT: BLOCKED` (exit 1): `BOTH_MISSING` on `resource_reservations`, with an actionable message.
4. Ran `prisma migrate deploy` anyway, to observe the failure. It failed with **P3018 / 42704**.
5. **Post-failure state.** The `_prisma_migrations` row is unfinished. `proposal_sets` and the other 13B tables **were created**, and **13 of 30 renames had already executed**. The migration is **not atomic** under `prisma migrate deploy`, so a mid-file failure leaves a **partially applied schema**.
6. A second preflight reported all three conditions: the unfinished row, a "partially hand-renamed" mix (13 migrated, 16 pending), and the missing source name.
7. The disposable database was dropped.

Consequence: recovery after this failure is not "fix and re-run". It requires a reviewed manual repair, or a point-in-time restore, followed by `prisma migrate resolve`. That is why the preflight must run, and pass, **before** `migrate deploy`.

## 6. Selected strategy: immutable 13B + mandatory read-only preflight

Options evaluated:

| Option | Assessment |
|---|---|
| Edit 13B to use guarded `DO $$ … IF EXISTS` renames | **Rejected.** The migration is already applied on DEV and TEST, so editing it changes the checksum. That breaks `migrate deploy`/`status` on both, and the only way to silence it is `migrate resolve`. The brief forbids both. |
| Later corrective migration | **Insufficient.** 13B fails before any later migration can run. |
| New migration ordered *before* 13B that normalizes names | Possible only if Production has non-standard names. It would sort before already-applied DEV/TEST history and be applied out of order there. Keep it as a **contingency**, written only if the Production preflight fails. |
| **Keep 13B immutable; gate the release on a read-only preflight** | **Selected.** This is the smallest safe change. It needs no history edits and no checksum changes. If Production matches `main`'s history, which is the expected case, 13B applies as rehearsed. If not, the release stops before any write. |

Implementation:

- `src/server/ops/migration-rename-preflight.ts` is a pure module. It parses the 18 + 12 rename pairs from the applied migration file and refuses to run if those counts change. It evaluates each pair per table as `PENDING_OK`, `ALREADY_MIGRATED_OK`, `BOTH_PRESENT` or `BOTH_MISSING`, and also flags:
  - an unfinished `_prisma_migrations` row;
  - disagreement between history and schema (13B recorded as applied but targets missing, or not applied but targets present);
  - PostgreSQL older than 15, which migration `20261201190000` requires.
- `scripts/phase-13-migration-preflight.ts` is the CLI:
  - it requires `--expect-host <fragment>` and refuses any host that does not match;
  - it runs every query in a `READ ONLY` transaction;
  - exit 0 means safe; exit 1 means blocked.
- `tests/unit/migration-rename-preflight.test.ts` has 8 tests covering:
  - parse counts;
  - a count change;
  - a pre-13B database;
  - an already-migrated database;
  - a differing source name;
  - both names present;
  - table scoping;
  - history mismatch, unfinished rows and PG < 15.

Edge cases from brief §22:

| Case | Handling | Evidence |
|---|---|---|
| Source exists, target does not | `PENDING_OK` | Rehearsal baseline; unit |
| Target already exists | `ALREADY_MIGRATED_OK` when 13B is recorded; a history/schema mismatch otherwise | DEV/TEST; unit |
| Source absent | `BOTH_MISSING` → BLOCKED | Local DB edge rehearsal; unit |
| Both names exist | `BOTH_PRESENT` → BLOCKED | Unit only |
| Similarly named constraint on another table | Pairs are keyed by `(table, name)` | Unit (table scoping) |
| Migration already recorded as applied | Validated against the schema | DEV/TEST |
| Migration fails before completion | Unfinished row + partial-rename detection → BLOCKED | Local DB edge rehearsal |

**Limitation:** the preflight matches names scoped to their table. It does **not** compare constraint definitions. The runbook therefore adds a read-only `pg_get_constraintdef` dump of the 18 source constraints for owner review before migrating Production.

## 7. Resolution status

P1-E is **resolved for code integration and rehearsal**. The release migration sequence was rehearsed end-to-end from the real `main` baseline: applied, re-run, legacy data preserved. The rename risk is gated by a tested read-only preflight, and no migration history was altered.

**Still a Production precondition (not a code defect):** run the preflight read-only against the positively identified Production database, with owner authorization. Production's PostgreSQL version and actual constraint names are still unread. The Production schema migration verdict therefore stays **NOT VERIFIED** (see `UPDATED-RELEASE-READINESS-MATRIX.md`). It can move to READY once that read-only preflight returns `SAFE TO DEPLOY`.
