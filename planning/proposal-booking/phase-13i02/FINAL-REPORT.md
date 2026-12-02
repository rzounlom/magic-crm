# Phase 13I-0.2 — Database isolation, schema reconciliation & release safety

**Date:** 2026-12-02  
**Branch / PR:** `phase-13i0-production-preflight` / [#42](https://github.com/rzounlom/magic-crm/pull/42) (docs update; no new stacked PR)  
**Frozen tested RC:** `5252445`  
**Prior docs head:** `deb708a`  
**Production deployment:** `14c97e7` @ `magic-crm-eta.vercel.app`  
**Mutations:** none. **Merges/deploys:** none. **Scenario Lab queries:** none (metadata listing only).  
**Phase 13I-1 / 14:** not started.

## 1. Executive summary

**DEV and Production are the same physical database.** Local `.env` and Neon `magic-crm-qa`/`main` (`ep-bold-art-avjy5nt4`/`neondb`) are the Vercel Production-linked branch. Phase 13 migrations and synthetic proposal fixtures were applied there under the old “DEV” label.

**Schema is reconciled for a code-only dark release:** all Phase 13 migrations finished; rename preflight SAFE; capability rows 0; Generations has no proposal rows. **Production `DIRECT_URL` is not required** for code-only. Auto-migrate is absent from Vercel/build.

**Blockers for authorization:** confirm Vercel `DATABASE_URL` host in UI; stop mutative use of the Production endpoint; provision isolated DEV (recommended before 13I-1). Synthetic contamination needs a **separate** cleanup authorization if desired — not a schema blocker.

## 2. Deliverables

- `DATABASE-TOPOLOGY-VERIFICATION.md`
- `HISTORICAL-DATABASE-OPERATIONS-ASSESSMENT.md`
- `PRODUCTION-SCHEMA-RECONCILIATION.md`
- `DATABASE-ISOLATION-PLAN.md`
- `ENVIRONMENT-SAFETY-GUARD-PLAN.md`
- `CODE-ONLY-DARK-RELEASE-ASSESSMENT.md`
- `UPDATED-RELEASE-READINESS-MATRIX.md`
- `OWNER-ACTIONS-AND-AUTHORIZATION.md`
- `evidence/` (sanitized)

## 3. RC relationship

| Ref | SHA | Role |
|---|---|---|
| Frozen tested candidate | `5252445` | Product + 13I-0 gates |
| 13I-0.1 docs | `deb708a` | Docs/evidence only |
| This phase | docs on #42 | Docs/evidence only |
| `main` / Production | `14c97e7` | Live |

No product-code changes since `5252445`. Full regression not re-run (and **must not** be run against Production).

## 4. Topology (short)

| Env | Endpoint | Physical role |
|---|---|---|
| Local `.env` | `ep-bold-art-avjy5nt4` | **Production-linked** |
| Vercel Production Neon branch | same | Production |
| `.env.test` | `ep-sparkling-bird-avsqbixx` | Isolated TEST branch |
| Scenario Lab | `ep-lucky-hall-av5j542n` | Isolated; untouched |

## 5. Integrity (aggregates)

- Orgs: Generations + `magiccrm-test-center-b` + residual `phase7-rel-…`  
- All proposal/checkout/payment events on synthetic org; Generations proposal counts **0**  
- Capability settings **0**  
- Migration timestamps Dec 1–2 align with Phase 13 local work  

## 6. Code-only dark release

**Technically supported** (no schema mutate; Instant Rollback for code). **Not authorized** until owner actions A–B (and preferably C) in `OWNER-ACTIONS-AND-AUTHORIZATION.md`.

## 7. Owner next steps

1. Confirm Production `DATABASE_URL` host (`ep-bold-art-avjy5nt4`?) — yes/no only.  
2. Freeze mutations to that endpoint.  
3. Approve DEV isolation option A or B.  
4. Withhold capability/email/payment activation.

## 8. Stop

Phase 13I-0.2 complete. **Do not begin Phase 13I-1 or Phase 14** without explicit owner authorization.
