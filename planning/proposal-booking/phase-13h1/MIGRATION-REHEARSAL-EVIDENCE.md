# Phase 13H.1 — Migration rehearsal evidence

**Date:** 2026-12-01
**Verdict:** the complete release migration sequence, from the real pre-Phase-13 `main` baseline through every Phase 13 migration and the 13H.1 capability migration, **applies cleanly, is repeatable, and preserves legacy data** on a disposable PostgreSQL 16 database. A drifted-constraint failure was also rehearsed, and the preflight blocks it.

Raw logs: `evidence/rehearsal/`. Working files stay in the git-ignored `.tmp-13h1-rehearsal/`. No credentials appear in any log; the local instance uses trust authentication on `localhost` only.

## 1. Rehearsal environment identity

| Item | Value |
|---|---|
| Engine | PostgreSQL **16.16** (Homebrew, `/usr/local/Cellar/postgresql@16/16.16`), started with `initdb` in `/tmp/magiccrm-13h1-pg/data` |
| Listen | `localhost:54329` only (`listen_addresses=localhost`, private socket dir) |
| Databases | `magiccrm_rehearsal` (main run), `magiccrm_hash` (content-hash re-run, dropped), `magiccrm_edge` (failure rehearsal, dropped) |
| Data | Synthetic only (`evidence/rehearsal/seed-legacy.sql`): two fake tenants (`rh_org_a`, `rh_org_b`) |
| Shared DBs | DEV and TEST were **not** reset, truncated, or used for rehearsal. Production and Scenario Lab were **not** connected. |
| Cost | No paid infrastructure was created |

### Differences from Neon Production

| Difference | Impact |
|---|---|
| PG 16 locally vs **unknown** in Production (DEV/TEST run 18.7) | Migration `20261201190000` needs PG ≥ 15. PG 16 satisfies that, and the preflight checks the version. Production's version must still be read. |
| No Neon pooler (direct connection) | `migrate deploy` uses `DIRECT_URL` in every environment, so this matches |
| Small, synthetic data volume | Lock duration and FK validation time are **not** representative of Production row counts |
| Constraint names come from `main`'s migration history, not from a Production dump | **Material.** This proves the sequence works for any database built only by `main`'s migrations. It does **not** prove Production's actual constraint names. That is what the read-only Production preflight is for (runbook step 6). |
| Extensions: none required by the Phase 13 migrations | None |

## 2. Baseline (`main` `14c97e7`)

Command (migrations copied from `14c97e7`; the 30 directories match the branch byte for byte):

```
prisma migrate deploy --config .tmp-13h1-rehearsal/prisma.main.config.ts
```

Result: **30 migrations applied**, ending with `20261110160000_organization_customer_facing_name` (`01-baseline-deploy.log`).

Baseline preflight (`02-preflight-baseline.txt`): PG 16.16, 30 applied rows, `13B applied false`, rename pairs **30 pending / 0 failing**, so `SAFE TO DEPLOY`.

Seeded legacy data, per tenant:

- an organization, a location and a user profile;
- an inquiry;
- a **CONFIRMED booking** (`totalCents` 50000);
- a resource type, a resource, and a **BOOKED resource reservation** linked to the booking, inquiry, location and creator;
- a booking-confirmation **communication event**;
- a sales knowledge item with a resource requirement;
- a product category, a product, and a product resource requirement;
- an attraction interest linked to the product;
- an operating-hours **policy** and **exception**, and a **staff exception**.

These rows deliberately exercise every table touched by the 18 renames.

**Not seeded** (gaps against brief §20): staff quote drafts/EventPlans, booking line items, HOLD-status reservations, and payment attestations. None of the Phase 13 migrations touch those tables. They only add tables and rename constraints on the tables listed above. Even so, they are not part of this rehearsal's evidence.

## 3. Complete migration

```
prisma migrate deploy --config .tmp-13h1-rehearsal/prisma.branch.config.ts
```

Result (`04-phase13-deploy.log`): **6 migrations applied in order**:

1. `20261201120000_proposal_domain_foundation`
2. `20261201180000_proposal_ops_foundation`
3. `20261201190000_proposal_itinerary_line_fk_setnull`
4. `20261201200000_proposal_delivery_comms`
5. `20261201210000_proposal_checkout_booking`
6. `20261202010000_organization_capability_settings`

After the deploy, all 18 constraint renames and 12 index renames succeeded.

Post-checks (`06-post-checks.txt`):

| Check | Result |
|---|---|
| Applied migrations | **36**; 0 unfinished |
| Phase 13 tables present | **12 / 12** (11 proposal tables + `organization_capability_settings`) |
| Active-checkout partial unique index | present |
| Capability rows after migration | **0** (no tenant auto-activated) |
| Capability column defaults | all five `= false` |
| Capability FK | `("organizationId") → organizations(id) ON UPDATE CASCADE ON DELETE CASCADE` |
| Preflight after (`08-preflight-after.txt`) | 36 rows, 13B applied, **30 / 30 `ALREADY_MIGRATED_OK`** |

Tenant-scoped FKs still enforce isolation after the renames (`09-fk-enforcement.txt`). A cross-tenant `resource_reservations` insert was rejected by `resource_reservations_organizationId_bookingId_fkey`, and a cross-tenant `communication_events` insert by `communication_events_organizationId_inquiryId_fkey`. Both are renamed constraints.

## 4. Repeatability

- Re-running `migrate deploy` twice gave **"No pending migrations to apply"** both times (`05-rerun-deploy.log`). The content-hash run also ended with the same message.
- **No duplicates.** The guarded `IF NOT EXISTS` / `pg_constraint` blocks in the 13D/13F/13G/13H.1 migrations would skip if run again, and Prisma does not re-run applied migrations.
- **Checksums:** 36 finished rows with 36 distinct checksums. There were no checksum warnings on re-run.

## 5. Legacy data preservation

- **Row counts** (`03-legacy-counts-before.txt` vs `07-legacy-counts-after.txt`): 2 rows in each of 11 legacy tables, before and after. The booking `totalCents` sum is 100000 before and after.
- **Content hashes** (`content-hash/`, a separate fresh run):
  - method: an `md5` of every column of every seeded row, ordered by id, across 15 legacy tables;
  - the results before and after the full Phase 13 sequence are **identical** (`06-hash-diff.txt`).
  - This covers organization, location and user identity, inquiries, booking totals and status, reservation status and links, communication history, products, and operating-hours configuration.
- **Intended schema-level changes, kept separate from data:**
  - 18 constraint renames and 12 index renames, which change names only;
  - one FK on `proposal_itinerary_entries` replaced with `ON DELETE SET NULL (col)`;
  - 12 new tables.
- No existing column was added, dropped or retyped, and no existing row was updated.

## 6. Failure rehearsal: drifted constraint name

Full detail: `MIGRATION-BLOCKER-ANALYSIS.md` §5. Evidence: `edge-drifted-constraint/`.

| Step | Result |
|---|---|
| Baseline + simulated hand-renamed FK | applied |
| Preflight | **BLOCKED** (exit 1): `BOTH_MISSING`, with an actionable message |
| `migrate deploy` (run deliberately to observe) | **P3018 / 42704**. Row unfinished. **Partial apply:** 13B tables created and 13 of 30 renames executed |
| Preflight after failure | **BLOCKED**: unfinished row + partial-rename mix + missing source |

**Recovery finding.** A failure inside 13B is **not atomic**. You cannot fix forward simply by re-running. Recovery needs one of two things:

- a reviewed manual completion of the remaining renames plus `prisma migrate resolve --applied`, but only once the schema genuinely matches; or
- a point-in-time restore.

The previous application version keeps working in either case. It never references the new tables, and FK renames are invisible to Prisma Client at runtime.

## 7. Deployment compatibility

| Boundary | Result |
|---|---|
| Does any build command run migrations? | **No.** `pnpm build` runs `prisma generate && next build`. There is no `vercel.json`. Migrations run only through `pnpm db:deploy` (`scripts/apply-migrations.mjs deploy`) |
| Order | **Schema first, then code.** The release candidate's Prisma Client queries `organization_capability_settings`. If code were deployed before the migration, that query would fail, and the resolver would fail **closed** (it catches read errors and disables everything). Legacy workflows would be unaffected. |
| Pre-Phase-13 app on the migrated schema | **By inspection only.** The changes are additive and rename-only, and `main` code never references the new tables. Supporting evidence: 13H ran the full legacy integration suite (175/175) against the TEST schema after 13B. That is the release-candidate code, not `main` code. The `main` app itself was **not** executed against the migrated schema. |
| Release candidate, all capabilities disabled | Production build on DEV: the dark E2E passed (see `FEATURE-EXPOSURE-ACCEPTANCE.md`) |
| Release candidate, synthetic capabilities enabled | `next dev` :3001 with org-scoped overrides: proposal, customer, communications and checkout E2E (see `FINAL-REPORT.md` §Regression) |
| Non-transactional behavior | The 13B rename block is effectively non-atomic under `migrate deploy` (§6). Every other Phase 13 migration is guarded or idempotent. |
| Lock risk | Short `ACCESS EXCLUSIVE` locks on the renamed tables. Not measured at Production volume. |

## 8. Shared DEV/TEST status (read-only verification, 2026-12-01 23:2x ET)

| DB | Identity check | Rows | Last | Pairs | Capability rows |
|---|---|---|---|---|---|
| DEV | host contains `ep-bold-art-avjy5nt4` | 38 | `20261202010000_organization_capability_settings` | 30 `ALREADY_MIGRATED_OK` | 0 (3 orgs) |
| TEST | host contains `ep-sparkling-bird-avsqbixx` | 38 | same | 30 `ALREADY_MIGRATED_OK` | 0 (64 orgs) |

The capability migration was already applied to both. Nothing was re-applied in this step. `prisma migrate status` on DEV reports up to date. Zero capability rows means that no DEV/TEST tenant, including the synthetic E2E tenant, is enabled by stored settings. Synthetic tests opt in through test helpers on TEST, or through the non-production override on DEV.
