# Phase 13I-0.3 — Database provisioning evidence

**Date:** 2026-12-02  
**No secrets in this file.**

## 1. Neon `dev` branch attempt (preferred option)

| Check | Result |
|---|---|
| Project | `magic-crm-qa` / `cool-lab-28657038` |
| Plan | `free_v3` (no upgrade authorized) |
| Existing branch count | 10 / 10 |
| `neon`/`neonctl` create `dev` | **Failed:** `branches limit exceeded` |
| Evidence | `evidence/neon-dev-branch-create.txt` |
| Data-inheriting clone from Production | **Not attempted** (forbidden) |

## 2. Authorized fallback — local PostgreSQL 18

| Field | Value |
|---|---|
| Engine | PostgreSQL **18.7** (Homebrew) |
| Host | `127.0.0.1` |
| Port | `54330` |
| Database | `magiccrm_dev` |
| Data directory | `~/magiccrm-dev-pg18/data` (outside repo) |
| Connection type | Direct loopback (pooled = same URL for local) |
| Environment classification | `development` |
| Role classification | `development` |
| Provisioning method | Empty `initdb` + `CREATE DATABASE`; no parent Neon data |
| Parent data inherited | **No** |
| Credentials | OS local role; **not** Production Neon credentials |
| Access to Production | **None** (loopback only) |

## 3. Isolation checks

| Check | Result |
|---|---|
| DEV ≠ Production | Pass (`127.0.0.1` ≠ `ep-bold-art-avjy5nt4`) |
| DEV ≠ TEST | Pass (≠ `ep-sparkling-bird-avsqbixx`) |
| DEV ≠ Scenario Lab | Pass (≠ `ep-lucky-hall-av5j542n`) |
| Synthetic data only | Pass (only `magiccrm-test-center-b` seeded) |
| Distinct credentials | Pass |

## 4. Cost / plan impact

No Neon plan upgrade. No additional paid services. Local PostgreSQL uses existing workstation resources.
