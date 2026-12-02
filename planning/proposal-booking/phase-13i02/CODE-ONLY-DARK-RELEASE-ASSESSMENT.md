# Phase 13I-0.2 — Code-only dark release assessment

**Date:** 2026-12-02  
**Frozen tested RC:** `5252445`  
**Docs head:** `deb708a` (+ this phase’s docs commit)  
**Production code today:** `14c97e7`

## 1. Verdict

A **code-only dark release is technically supported** for this topology:

- Required Phase 13 schema already present and rename-safe.  
- Vercel build/start paths do **not** run migrations or seeds.  
- No GitHub Actions migrate/seed workflows.  
- No `vercel.json`.  
- Runtime uses `DATABASE_URL` only; **Production `DIRECT_URL` is not required** for a code-only deploy.  
- Capabilities remain disabled with zero settings rows + Production force-off in RC code.

It remains **NOT READY for owner authorization** until isolation/operational controls and the `DATABASE_URL` host confirmation are accepted (see `OWNER-ACTIONS-AND-AUTHORIZATION.md`).

## 2. Pipeline inspection

| Component | Finding |
|---|---|
| `package.json` `build` | `prisma generate && next build` — generate only |
| `start` / `dev` | No migrate |
| `prepare` | `husky` only |
| `postinstall` | none |
| `db:migrate` / `db:deploy` | Local operator scripts only; deploy also hits TEST |
| `prisma.config.ts` | CLI `DIRECT_URL`; not Vercel runtime |
| `.github/workflows` | none |
| Vercel build/install overrides | null → package defaults |
| Ignored Build Step | `if [ "$VERCEL_GIT_COMMIT_REF" = "scenario-lab-deploy" ]; then exit 0; else exit 1; fi` — skips builds **only** for that branch; does **not** migrate |

Merging to `main` **will** deploy the new app to Production. That is the dark deploy mechanism.

## 3. DIRECT_URL necessity

| Context | Required? |
|---|---|
| Vercel Production runtime | **No** — app reads `DATABASE_URL` |
| `next build` on Vercel | **No** — `prisma generate` uses placeholder path when no live DB required |
| Local / operator `prisma migrate deploy` | **Yes** (Prisma CLI) — use unpooled URL; may map from existing `MCRM_*` unpooled values **only if** owner authorizes a migrate verify |
| Code-only dark release | **Do not add** `DIRECT_URL` solely as a gate |

## 4. Backup / recovery for code-only vs migrate

| Operation | Recovery need | 6h PITR |
|---|---|---|
| Code-only dark deploy | Vercel Instant Rollback to `14c97e7` (code); schema unchanged | **Adequate** as secondary; primary rollback is deployment |
| Future schema migrate | May need PITR / pre-migrate branch | **Inadequate** today for contested migrate |
| Future live email/payment | Broader ops/backup story | Separate commercial roadmap |

## 5. Synthetic data during dark deploy

Synthetic proposal/checkout rows on `magiccrm-test-center-b` remain in the Production DB but are not customer-facing while capabilities stay disabled. Generations has **0** proposal rows. Cleanup is **out of scope** for dark deploy and needs separate authorization.

## 6. Proposed code-only sequence (not executed)

1. Owner confirms Production `DATABASE_URL` host fragment.  
2. Owner accepts shared-DB history + stops mutative local use of Production endpoint (or completes DEV isolation first — **preferred**).  
3. Optional read-only preflight re-run (expect SAFE / already migrated).  
4. **No** `migrate deploy`.  
5. Single `release/phase-13` integration to `main` (not intermediate PR merges).  
6. Verify Vercel Production deployment SHA.  
7. Smoke existing workflows; confirm Proposals still dark.  
8. Instant Rollback criteria documented.

## 7. Neon “Needs Attention” on `MCRM_*`

Orange indicators on Neon-managed variables typically mean integration sync/attention in the Vercel↔Neon UI. MagicCRM **does not read** `MCRM_*` in application code. They are **not** a code-only release blocker if Production `DATABASE_URL` continues to serve the live site. Do not rotate/reconnect in this phase.
