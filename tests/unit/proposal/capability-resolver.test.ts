import { describe, expect, it, vi } from "vitest";

import { ProposalError } from "@/server/errors";
import {
  applyCapabilityPolicy,
  parseCapabilityOverrides,
  requireProposalCapability,
  requireProposalWorkspace,
  resolveProposalCapabilities,
  type CapabilityDatabase,
} from "@/server/services/proposal/capability-resolver";
import {
  DISABLED_PROPOSAL_CAPABILITIES,
  PROPOSAL_CAPABILITIES,
  PROPOSAL_CAPABILITY_KEYS,
} from "@/types/proposal-capabilities";

const ORG_A = "org_tenant_a_0001";
const ORG_B = "org_tenant_b_0002";
const ALL_ON = {
  employeeProposalWorkspace: true,
  customerProposalDelivery: true,
  customerProposalAccess: true,
  customerCheckout: true,
  livePayment: true,
};
const NON_PROD = { NODE_ENV: "test" };

function fakeDb(rows: Record<string, Record<string, unknown> | null>, options: { throws?: boolean } = {}) {
  const findUnique = vi.fn(async ({ where }: { where: { organizationId: string } }) => {
    if (options.throws) {
      throw new Error('relation "organization_capability_settings" does not exist');
    }
    return rows[where.organizationId] ?? null;
  });
  return { db: { organizationCapabilitySettings: { findUnique } } as unknown as CapabilityDatabase, findUnique };
}

describe("proposal capability resolver", () => {
  it("resolves every capability false when no settings row exists", async () => {
    const { db } = fakeDb({});
    expect(await resolveProposalCapabilities(db, ORG_A, { env: NON_PROD })).toEqual(
      DISABLED_PROPOSAL_CAPABILITIES,
    );
  });

  it("fails closed when settings cannot be read", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { db } = fakeDb({ [ORG_A]: ALL_ON }, { throws: true });
    expect(await resolveProposalCapabilities(db, ORG_A, { env: NON_PROD })).toEqual(
      DISABLED_PROPOSAL_CAPABILITIES,
    );
    warn.mockRestore();
  });

  it("treats non-boolean column values as disabled", () => {
    const resolved = applyCapabilityPolicy(
      ORG_A,
      { employeeProposalWorkspace: "true", customerProposalDelivery: 1, customerCheckout: null },
      NON_PROD,
    );
    expect(resolved).toEqual(DISABLED_PROPOSAL_CAPABILITIES);
  });

  it("honors stored flags outside Production but never live payment", () => {
    const resolved = applyCapabilityPolicy(ORG_A, ALL_ON, NON_PROD);
    expect(resolved.employeeProposalWorkspace).toBe(true);
    expect(resolved.customerProposalDelivery).toBe(true);
    expect(resolved.customerProposalAccess).toBe(true);
    expect(resolved.customerCheckout).toBe(true);
    expect(resolved.livePayment).toBe(false);
  });

  it.each([
    { VERCEL_ENV: "production" },
    { NODE_ENV: "production" },
    { MAGICCRM_RUNTIME_IDENTITY: "production" },
  ])("forces customer delivery, access, checkout, and live payment off in Production (%o)", (env) => {
    const resolved = applyCapabilityPolicy(ORG_A, ALL_ON, env);
    expect(resolved).toEqual({
      employeeProposalWorkspace: true,
      customerProposalDelivery: false,
      customerProposalAccess: false,
      customerCheckout: false,
      livePayment: false,
    });
  });

  it("keeps the Production workspace org-gated: missing row stays off", () => {
    expect(applyCapabilityPolicy(ORG_A, null, { VERCEL_ENV: "production" })).toEqual(
      DISABLED_PROPOSAL_CAPABILITIES,
    );
  });

  it("applies non-production overrides only to the named organization", () => {
    const env = {
      ...NON_PROD,
      MAGICCRM_CAPABILITY_OVERRIDES: JSON.stringify({
        [ORG_B]: { employeeProposalWorkspace: true, customerCheckout: true, livePayment: true },
      }),
    };
    expect(applyCapabilityPolicy(ORG_A, null, env)).toEqual(DISABLED_PROPOSAL_CAPABILITIES);
    expect(applyCapabilityPolicy(ORG_B, null, env)).toEqual({
      ...DISABLED_PROPOSAL_CAPABILITIES,
      employeeProposalWorkspace: true,
      customerCheckout: true,
    });
  });

  it("ignores overrides entirely under Production identity", () => {
    const env = {
      VERCEL_ENV: "production",
      MAGICCRM_CAPABILITY_OVERRIDES: JSON.stringify({ [ORG_A]: { employeeProposalWorkspace: true } }),
    };
    expect(applyCapabilityPolicy(ORG_A, null, env).employeeProposalWorkspace).toBe(false);
  });

  it("can switch a stored capability off via override outside Production", () => {
    const env = {
      ...NON_PROD,
      MAGICCRM_CAPABILITY_OVERRIDES: JSON.stringify({ [ORG_A]: { customerCheckout: false } }),
    };
    expect(applyCapabilityPolicy(ORG_A, ALL_ON, env).customerCheckout).toBe(false);
  });

  it("rejects wildcard, malformed, and non-boolean override entries", () => {
    expect(parseCapabilityOverrides("{not json").size).toBe(0);
    expect(parseCapabilityOverrides("[]").size).toBe(0);
    const parsed = parseCapabilityOverrides(
      JSON.stringify({
        "*": { employeeProposalWorkspace: true },
        [ORG_A]: { employeeProposalWorkspace: "yes", unknownCapability: true, customerCheckout: true },
        [ORG_B]: true,
      }),
    );
    expect(parsed.has("*")).toBe(false);
    expect(parsed.has(ORG_B)).toBe(false);
    expect(parsed.get(ORG_A)).toEqual({ customerCheckout: true });
  });

  it("isolates tenants: one org's row never affects another", async () => {
    const { db, findUnique } = fakeDb({ [ORG_A]: ALL_ON, [ORG_B]: null });
    const a = await resolveProposalCapabilities(db, ORG_A, { env: NON_PROD });
    const b = await resolveProposalCapabilities(db, ORG_B, { env: NON_PROD });
    expect(a.employeeProposalWorkspace).toBe(true);
    expect(b).toEqual(DISABLED_PROPOSAL_CAPABILITIES);
    expect(findUnique.mock.calls.map(([args]) => args.where.organizationId)).toEqual([ORG_A, ORG_B]);
  });

  it("throws CAPABILITY_DISABLED from the require helpers", async () => {
    const { db } = fakeDb({});
    await expect(requireProposalWorkspace(db, ORG_A, { env: NON_PROD })).rejects.toMatchObject({
      code: "CAPABILITY_DISABLED",
    });
    await expect(
      requireProposalCapability(db, ORG_A, PROPOSAL_CAPABILITIES.CUSTOMER_CHECKOUT, { env: NON_PROD }),
    ).rejects.toBeInstanceOf(ProposalError);
  });

  it("covers every capability key in the disabled default", () => {
    expect(Object.keys(DISABLED_PROPOSAL_CAPABILITIES).sort()).toEqual([...PROPOSAL_CAPABILITY_KEYS].sort());
  });
});
