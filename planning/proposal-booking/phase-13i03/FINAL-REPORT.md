# Phase 13I-0.3 — Database isolation, environment safety & release requalification

**Date:** 2026-12-02  
**Branch / PR:** `phase-13i03-database-isolation` (stacked on Phase 13I-0.2 / PR #42)  
**Prior frozen tested RC:** `5252445`  
**13I-0.2 docs head:** `80fd2ab`  
**Production deployment:** `14c97e7` @ `magic-crm-eta.vercel.app`  
**New release candidate:** identified after this phase’s commit on the stacked branch (see `REGRESSION-QUALIFICATION.md`)  
**Mutations:** isolated local DEV only. **Production / Scenario Lab:** none. **Merges / deploys:** none.  
**Phase 13I-1:** not started.

## 1. Executive summary

Isolated local PostgreSQL 18 DEV is provisioned and used for normal local development. Production endpoint `ep-bold-art-avjy5nt4` is permanently denylisted for repository-supported development, test, migration, seed, and fixture mutations. TEST (`ep-sparkling-bird-avsqbixx`) remains the automation database. Neon free-plan branch create for `dev` failed (10/10 branches); local PG18 was the authorized no-additional-cost fallback. Synthetic-only fixtures were initialized on DEV. Environment safety unit tests pass. Product regression was requalified on isolated DEV + TEST. Code-only dark release remains technically supported; owner authorization is still required. Effective Vercel secret inspection remains unavailable (owner confirms local Production connection).

## 2. Deliverables

1. `FINAL-REPORT.md` (this file)
2. `DATABASE-PROVISIONING-EVIDENCE.md`
3. `VERIFIED-ENVIRONMENT-TOPOLOGY.md`
4. `ENVIRONMENT-CONFIGURATION-GUIDE.md`
5. `DATABASE-SAFETY-ARCHITECTURE.md`
6. `DATABASE-SAFETY-ACCEPTANCE.md`
7. `MIGRATION-AND-FIXTURE-INITIALIZATION.md`
8. `REGRESSION-QUALIFICATION.md`
9. `UPDATED-CODE-ONLY-RELEASE-ASSESSMENT.md`
10. `UPDATED-RELEASE-READINESS-MATRIX.md`
11. `OWNER-ACTIONS-AND-AUTHORIZATION.md`
12. Screenshots under `docs/design/phase-13i03-screenshots/`
13. Evidence under `planning/proposal-booking/phase-13i03/evidence/`

## 3. What changed in code

- Central `src/lib/env/database-environment.ts` classification + fail-closed mutation gates
- Local PG adapter via `@prisma/adapter-pg` + connection pooling; Prisma client always cached per process
- Guards on migrate/apply, fixture scripts, env validation, local app startup
- Example env files updated for isolated DEV / TEST allowlists
- Seed + Clerk link for synthetic `magiccrm-test-center-b` on local DEV
- Admin E2E assertion hardened against shared WP inquiry option accumulation

## 4. Stop

Phase 13I-0.3 complete when the stacked PR is open and unmerged, servers stopped, and documentation below is filed. **Do not begin Phase 13I-1. Do not merge, migrate, or deploy Production.**
