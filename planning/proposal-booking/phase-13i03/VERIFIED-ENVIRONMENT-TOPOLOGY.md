# Phase 13I-0.3 — Verified environment topology

**Date:** 2026-12-02  
**No connection strings or passwords.**

## Topology

| Class | Endpoint / host | Database | Branch / notes | Used for |
|---|---|---|---|---|
| **Production** | `ep-bold-art-avjy5nt4` (direct + pooled) | `neondb` | Neon `magic-crm-qa` / `main` | Vercel Production; owner-confirmed local admin file only |
| **DEV** | `127.0.0.1:54330` | `magiccrm_dev` | Local PG 18.7 | Normal local development, dark/enabled E2E against localhost |
| **TEST** | `ep-sparkling-bird-avsqbixx` (direct + pooled) | `neondb` | Separate Neon branch | Integration tests / automation |
| **Scenario Lab** | `ep-lucky-hall-av5j542n` | `neondb` | Untouched | Out of scope |

## Verification notes

### Production

- Neon Production-linked endpoint: **confirmed** (`ep-bold-art-avjy5nt4` / `neondb`).
- Owner confirms existing local direct URL in `.env.production-admin.local` is the Production connection.
- Effective Vercel `DATABASE_URL` Secret value: **not independently viewable** in dashboard.
- Independent technical verification of the live Vercel secret remains **NOT VERIFIED**.

### DEV

- Empty local init; 36 Prisma migrations applied; synthetic org + catalog + venue only.
- Capability settings rows: 0 (fail-closed defaults).

### TEST (read-only audit)

- Distinct endpoint/branch from Production and DEV.
- PG 18.7; 38 historical migration rows (includes Scenario Lab migrations no longer in tree).
- Orgs are disposable/synthetic-named (including timestamped `generations-crm-test-…` and UUID-suffixed Adventureplex-named fixtures). No Production endpoint access.
- Capability settings: 0.
- Not reset or truncated in this phase.

## Credential separation

| Store | Role |
|---|---|
| `.env` / `.env.local` | Isolated DEV only |
| `.env.test` | TEST only (`MAGICCRM_DATABASE_ROLE=test`) |
| `.env.production-admin.local` | Explicit admin path; never default for app startup |
| Vercel Production | Unchanged |
