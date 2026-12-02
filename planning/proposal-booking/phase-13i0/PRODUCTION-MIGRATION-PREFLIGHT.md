# Phase 13I-0 — Production migration preflight

**Date:** 2026-12-02
**Status:** **BLOCKED / NOT VERIFIED.** No authorized Production `DIRECT_URL` or `MAGICCRM_PREFLIGHT_DATABASE_URL` is available in the agent environment (see `PRODUCTION-IDENTITY-VERIFICATION.md`). The preflight was **not** run against Production.
**Production:** not connected. **Scenario Lab:** not connected. **No migration was run anywhere in 13I-0.**

## 1. Purpose

`20261201120000_proposal_domain_foundation` (13B) contains unguarded renames. If any source name differs on Production, `prisma migrate deploy` fails mid-file and leaves a **partially applied schema**: 13H.1 rehearsed this and saw 13 of 30 renames executed, P3018/42704. The read-only preflight proves, before any write, that every rename will succeed.

## 2. Read-only guarantee (verified by inspection in 13I-0)

- `scripts/phase-13-migration-preflight.ts` runs **every** database query inside one postgres.js transaction opened with `sql.begin("read only", …)`. PostgreSQL rejects any write in a `READ ONLY` transaction (SQLSTATE 25006):

```75:102:scripts/phase-13-migration-preflight.ts
  const sql = postgres(url, { ssl: local ? false : "require", max: 1, onnotice: () => {} });
  try {
    const snapshot = await sql.begin("read only", async (tx) => {
      const [server] = await tx<{ version: string; versionNum: number; database: string }[]>`
        SELECT current_setting('server_version') AS version,
               current_setting('server_version_num')::int AS "versionNum",
               current_database() AS database`;
      const [registry] = await tx<{ exists: boolean }[]>`
        SELECT to_regclass('public._prisma_migrations') IS NOT NULL AS exists`;
      const migrations = registry?.exists
        ? await tx<{ name: string; finished: boolean; rolledBack: boolean }[]>`
            SELECT migration_name AS name,
                   finished_at IS NOT NULL AS finished,
                   rolled_back_at IS NOT NULL AS "rolledBack"
            FROM _prisma_migrations ORDER BY started_at`
        : [];
      const constraints = await tx<{ tableName: string; name: string }[]>`
        SELECT c.relname AS "tableName", k.conname AS name
        FROM pg_constraint k
        JOIN pg_class c ON c.oid = k.conrelid
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public'`;
      const indexes = await tx<{ name: string }[]>`
        SELECT i.relname AS name
        FROM pg_class i
        JOIN pg_namespace n ON n.oid = i.relnamespace
        WHERE i.relkind = 'i' AND n.nspname = 'public'`;
      return { server: server!, migrations, constraints, indexes };
    });
```

- The script issues exactly five `SELECT` statements and no other SQL. A grep of the file for `INSERT|UPDATE|DELETE|ALTER|DROP|unsafe` matches only the header comment.
- No query runs outside that transaction. The connection is closed in `finally` (`sql.end`).
- The evaluation module `src/server/ops/migration-rename-preflight.ts` is pure: it has no imports, no I/O and no `process.env`.
- In `MAGICCRM_PREFLIGHT_DATABASE_URL` mode the script does not load any `.env` file. `dotenv` is used only with an explicit `--env-file`, and loads into an isolated object, not `process.env`.
- The `--expect-host` guard is mandatory and refuses any URL whose host does not contain the fragment (lines 58–64).
- TLS is `require` for any non-localhost host.
- Previous runs on DEV and TEST (13H.1 `evidence/preflight-{dev,test}.txt`) reported `SAFE TO DEPLOY` with 30/30 `ALREADY_MIGRATED_OK`, and no schema change on either database.

## 3. What the preflight will check on Production

The pairs are parsed at runtime from the committed migration SQL. The script refuses to evaluate if the counts are not exactly 18 constraints and 12 indexes (`assertExpectedPairCounts`), so this inventory cannot drift from what is checked.

### 3.1 The 18 `RENAME CONSTRAINT` pairs (`migration.sql` lines 128–179)

| # | Line | Table | Source (must exist on Production) | Target (must not exist yet) |
|---|---|---|---|---|
| 1 | 128 | `attraction_interest_products` | `attraction_interest_products_organizationId_attractionInterestI` | `attraction_interest_products_organizationId_attractionInte_fkey` |
| 2 | 131 | `communication_events` | `communication_events_org_booking_fkey` | `communication_events_organizationId_bookingId_fkey` |
| 3 | 134 | `communication_events` | `communication_events_org_inquiry_fkey` | `communication_events_organizationId_inquiryId_fkey` |
| 4 | 137 | `knowledge_resource_requirements` | `knowledge_resource_requirements_org_item_fkey` | `knowledge_resource_requirements_organizationId_salesKnowle_fkey` |
| 5 | 140 | `knowledge_resource_requirements` | `knowledge_resource_requirements_org_type_fkey` | `knowledge_resource_requirements_organizationId_resourceTyp_fkey` |
| 6 | 143 | `location_operating_hours_exceptions` | `location_operating_hours_exceptions_organizationId_locationId_f` | `location_operating_hours_exceptions_organizationId_locatio_fkey` |
| 7 | 146 | `location_operating_hours_exceptions` | `location_operating_hours_exceptions_organizationId_policyId_fke` | `location_operating_hours_exceptions_organizationId_policyI_fkey` |
| 8 | 149 | `location_operating_hours_policies` | `location_operating_hours_policies_organizationId_locationId_fke` | `location_operating_hours_policies_organizationId_locationI_fkey` |
| 9 | 152 | `operating_hours_staff_exceptions` | `operating_hours_staff_exceptions_org_authorizedBy_fkey` | `operating_hours_staff_exceptions_organizationId_authorized_fkey` |
| 10 | 155 | `operating_hours_staff_exceptions` | `operating_hours_staff_exceptions_org_booking_fkey` | `operating_hours_staff_exceptions_organizationId_bookingId_fkey` |
| 11 | 158 | `operating_hours_staff_exceptions` | `operating_hours_staff_exceptions_org_inquiry_fkey` | `operating_hours_staff_exceptions_organizationId_inquiryId_fkey` |
| 12 | 161 | `operating_hours_staff_exceptions` | `operating_hours_staff_exceptions_org_revokedBy_fkey` | `operating_hours_staff_exceptions_organizationId_revokedByU_fkey` |
| 13 | 164 | `product_resource_requirements` | `product_resource_requirements_organizationId_resourceTypeId_fke` | `product_resource_requirements_organizationId_resourceTypeI_fkey` |
| 14 | 167 | `resource_reservations` | `resource_reservations_org_booking_fkey` | `resource_reservations_organizationId_bookingId_fkey` |
| 15 | 170 | `resource_reservations` | `resource_reservations_org_createdBy_fkey` | `resource_reservations_organizationId_createdByUserProfileI_fkey` |
| 16 | 173 | `resource_reservations` | `resource_reservations_org_inquiry_fkey` | `resource_reservations_organizationId_inquiryId_fkey` |
| 17 | 176 | `resource_reservations` | `resource_reservations_org_location_fkey` | `resource_reservations_organizationId_locationId_fkey` |
| 18 | 179 | `resource_reservations` | `resource_reservations_org_resource_fkey` | `resource_reservations_organizationId_resourceId_fkey` |

Constraints are matched as `(table, name)`, so a similarly named constraint on another table cannot satisfy a pair.

### 3.2 The 12 `ALTER INDEX … RENAME` pairs (`migration.sql` lines 224–257)

| # | Line | Source | Target |
|---|---|---|---|
| 1 | 224 | `attraction_interest_products_organizationId_attractionInterestI` | `attraction_interest_products_organizationId_attractionInter_key` |
| 2 | 227 | `knowledge_resource_requirements_org_item_type_key` | `knowledge_resource_requirements_organizationId_salesKnowled_key` |
| 3 | 230 | `knowledge_resource_requirements_organizationId_resourceTypeId_i` | `knowledge_resource_requirements_organizationId_resourceType_idx` |
| 4 | 233 | `location_operating_hours_exceptions_organizationId_locationId_l` | `location_operating_hours_exceptions_organizationId_location_idx` |
| 5 | 236 | `location_operating_hours_windows_organizationId_locationId_dayO` | `location_operating_hours_windows_organizationId_locationId__idx` |
| 6 | 239 | `operating_hours_staff_exceptions_organizationId_consumedAt_revo` | `operating_hours_staff_exceptions_organizationId_consumedAt__idx` |
| 7 | 242 | `operating_hours_staff_exceptions_organizationId_locationId_slot` | `operating_hours_staff_exceptions_organizationId_locationId__idx` |
| 8 | 245 | `product_experience_grants_organizationId_productId_experienceKe` | `product_experience_grants_organizationId_productId_experien_key` |
| 9 | 248 | `product_resource_requirements_organizationId_productId_resource` | `product_resource_requirements_organizationId_productId_reso_key` |
| 10 | 251 | `product_tax_classifications_organizationId_productId_compone_ke` | `product_tax_classifications_organizationId_productId_compon_key` |
| 11 | 254 | `tax_rate_schedules_organizationId_locationId_taxType_jurisdic_i` | `tax_rate_schedules_organizationId_locationId_taxType_jurisd_idx` |
| 12 | 257 | `team_invitation_security_groups_teamInvitationId_securityG_key` | `team_invitation_security_groups_teamInvitationId_securityGr_key` |

### 3.3 Other checks

| Check | Pass condition | Why |
|---|---|---|
| Server version | `server_version_num ≥ 150000` | `20261201190000_proposal_itinerary_line_fk_setnull` uses `ON DELETE SET NULL (column)` (PG 15+) |
| Unfinished `_prisma_migrations` rows | none | Any unfinished row makes `migrate deploy` fail with P3009 |
| History vs schema | 13B not recorded **and** no target names present; or 13B recorded **and** no source names present | Detects hand-renamed or partially applied schemas |

## 4. Expected Production result (the only result that permits `migrate deploy`)

The pending migrations are the six Phase 13 directories after `main`'s last migration:

- `20261201120000_proposal_domain_foundation`
- `20261201180000_proposal_ops_foundation`
- `20261201190000_proposal_itinerary_line_fk_setnull`
- `20261201200000_proposal_delivery_comms`
- `20261201210000_proposal_checkout_booking`
- `20261202010000_organization_capability_settings`

`origin/main` is `14c97e7`, with 30 migration directories; the last is `20261110160000_organization_customer_facing_name`. If Production has only ever been migrated from `main`, the preflight must print:

```
  server_version    ≥ 15
  applied rows      30 (last: 20261110160000_organization_customer_facing_name)
  13B applied       false
  rename pairs      30 (pending 30, migrated 0, failing 0)
  OK   PENDING_OK …   (× 30)
RESULT: SAFE TO DEPLOY (rename preflight)
```

Any other output — including `SAFE TO DEPLOY` with an applied-row count other than 30 — must be reviewed by the owner before proceeding. If the count is higher, Production has history that `main` does not; Scenario Lab migrations would be one example.

## 5. Exact command (for the owner / named operator)

In a **fresh terminal**, from a checkout of the release-candidate commit, with nothing else exported:

```bash
export MAGICCRM_PREFLIGHT_DATABASE_URL='<Production DIRECT (non-pooler) URL, read-only role preferred>'
pnpm exec tsx --tsconfig tsconfig.json scripts/phase-13-migration-preflight.ts \
  --expect-host <full Production endpoint id, e.g. ep-xxxx-xxxx-xxxxxxxx> \
  | tee planning/proposal-booking/<phase>/evidence/preflight-production.txt
echo "exit=$?"     # 0 = SAFE, 1 = BLOCKED or refused
unset MAGICCRM_PREFLIGHT_DATABASE_URL
```

Alternative: pass an untracked file outside the repository with `--env-file ~/magiccrm-secrets/prod-preflight.env`. The script reads `DIRECT_URL`, falling back to `DATABASE_URL`.

Optional machine-readable output: add `--json`.

Then capture the 18 source constraint definitions for owner review, read-only. Use `psql` with `-v ON_ERROR_STOP=1` and `BEGIN READ ONLY; … COMMIT;`:

```sql
BEGIN READ ONLY;
SELECT conrelid::regclass AS table_name, conname, pg_get_constraintdef(oid) AS definition
FROM pg_constraint
WHERE connamespace = 'public'::regnamespace
  AND conname IN (
    'attraction_interest_products_organizationId_attractionInterestI',
    'communication_events_org_booking_fkey',
    'communication_events_org_inquiry_fkey',
    'knowledge_resource_requirements_org_item_fkey',
    'knowledge_resource_requirements_org_type_fkey',
    'location_operating_hours_exceptions_organizationId_locationId_f',
    'location_operating_hours_exceptions_organizationId_policyId_fke',
    'location_operating_hours_policies_organizationId_locationId_fke',
    'operating_hours_staff_exceptions_org_authorizedBy_fkey',
    'operating_hours_staff_exceptions_org_booking_fkey',
    'operating_hours_staff_exceptions_org_inquiry_fkey',
    'operating_hours_staff_exceptions_org_revokedBy_fkey',
    'product_resource_requirements_organizationId_resourceTypeId_fke',
    'resource_reservations_org_booking_fkey',
    'resource_reservations_org_createdBy_fkey',
    'resource_reservations_org_inquiry_fkey',
    'resource_reservations_org_location_fkey',
    'resource_reservations_org_resource_fkey')
ORDER BY 1, 2;
COMMIT;
```

Expected: 18 rows. Each is a composite `FOREIGN KEY ("organizationId", x) REFERENCES parent("organizationId", id)`, matching 13H.1 `evidence/renamed-constraint-inspection.txt` for DEV/TEST.

## 6. Decision table

| Preflight result | Action |
|---|---|
| `SAFE TO DEPLOY`, 30 applied, 30 pending, definitions match | Proceed to backup confirmation, then `migrate deploy` (runbook steps 5 → 8) |
| `SAFE TO DEPLOY` with unexpected applied count | **Stop.** The owner reviews the extra history first |
| `BLOCKED` (any `BOTH_MISSING` / `BOTH_PRESENT`, unfinished row, history mismatch, PG < 15) | **Stop. Do not run `migrate deploy`.** Follow the contingency in `UPDATED-DARK-DEPLOYMENT-RUNBOOK.md` §7 |
| `Refused: …` (host mismatch, bad URL, no URL) | Fix the input. Nothing was read |

## 7. Verdict

| Item | 13H.1 | 13I-0 |
|---|---|---|
| Preflight tool correctness | Unit 8/8; DEV/TEST SAFE; drift rehearsal BLOCKED | Unchanged; read-only confirmed by inspection (§2); unit suite re-run 1197/1198 |
| Production preflight | Not run | **BLOCKED / NOT VERIFIED.** No authorized credentials |
| Production schema migration | NOT VERIFIED | **NOT VERIFIED** |
