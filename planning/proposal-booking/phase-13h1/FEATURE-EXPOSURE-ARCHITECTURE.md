# Feature exposure architecture (Phase 13H.1)

**Status:** Accepted  
**Date:** 2026-12-01  
**Branch:** `phase-13h1-release-blocker-remediation`

## Problem

Merging the Phase 13 stack to `main` auto-deploys to Production. Customer delivery/checkout already fail closed under Production runtime identity, but the **employee Proposals workspace** only checks RBAC. Administrators and Event Sales could immediately author and **approve** proposals against real inquiries. That is not a dark deployment (P1-D).

## Decision

Introduce a single authoritative **capability resolver** for Phase 13 operational surfaces. Capabilities are independent, fail closed by default, and never bypass RBAC, pricing eligibility, or synthetic environment gates.

### Capability keys

| Key | Meaning |
|---|---|
| `EMPLOYEE_PROPOSAL_WORKSPACE` | Inquiry Proposals tab, authoring, approval, internal preview |
| `CUSTOMER_PROPOSAL_DELIVERY` | Prepare/issue synthetic or future live delivery |
| `CUSTOMER_PROPOSAL_ACCESS` | Customer token access, questions, modification requests |
| `CUSTOMER_CHECKOUT` | Checkout initiation, HOLD, synthetic payment session |
| `LIVE_PAYMENT` | Real payment provider (always unavailable in 13H.1) |

Inbound email remains a prepared foundation; no separate Production activation capability until a live route exists.

### Persistence

Additive `OrganizationCapabilitySettings` (1:1 with `Organization`):

- Boolean columns for each capability, **default `false`**
- No automatic enablement for existing orgs
- Unknown/malformed rows → treat as disabled

### Resolution order (fail closed)

1. Production runtime identity → customer delivery, access, checkout, and live payment **forced off** (workspace remains org-gated only; still defaults off).
2. `LIVE_PAYMENT` → always false until a real provider adapter is approved.
3. Org settings row missing/null → all capabilities false.
4. Capability dependencies: delivery requires workspace OR historical issued records for recovery reads; checkout requires delivery/access eligibility as documented; initiating new checkout requires `CUSTOMER_CHECKOUT`; recovery of verified payments does **not** require checkout initiation to remain enabled.
5. Synthetic transports still require non-production runtime + allowlists (13F/13G gates unchanged).
6. Employee RBAC is checked **first**, and the capability is checked after it. Unauthorized roles (for example Front Desk) still receive `AuthorizationError`, and only authorized roles see `CAPABILITY_DISABLED`. This avoids revealing tenant activation state to roles that may not use the feature. (Corrected during implementation: the first draft said RBAC came after the capability check.)

### Enforcement points

- Server services / actions for every proposal mutation and restricted read
- Inquiry page: omit Proposals panel when workspace disabled
- Preview routes and attention links: deny or omit when disabled
- UI hiding alone is insufficient

### Synthetic tests

Env allowlist `MAGICCRM_CAPABILITY_OVERRIDES` (JSON orgId→capabilities) **only** when runtime is non-production. Never honored under Production identity.
