import type { PrismaClient } from "@/generated/prisma/client";

import { ProposalError } from "@/server/errors";
import { isProductionRuntimeIdentity } from "@/server/services/proposal/runtime-identity";
import {
  DISABLED_PROPOSAL_CAPABILITIES,
  PROPOSAL_CAPABILITIES,
  PROPOSAL_CAPABILITY_KEYS,
  PRODUCTION_FORCED_OFF_CAPABILITIES,
  type ProposalCapability,
  type ProposalCapabilitySet,
} from "@/types/proposal-capabilities";

type CapabilityRow = Partial<Record<ProposalCapability, unknown>>;

export type CapabilityDatabase = Pick<PrismaClient, "organizationCapabilitySettings">;

export type CapabilityResolveOptions = {
  env?: NodeJS.Dict<string>;
};

const CAPABILITY_SELECT = Object.freeze(
  Object.fromEntries(PROPOSAL_CAPABILITY_KEYS.map((key) => [key, true])) as Record<
    ProposalCapability,
    true
  >,
);

function rowToCapabilities(row: CapabilityRow | null): Record<ProposalCapability, boolean> {
  const resolved: Record<ProposalCapability, boolean> = { ...DISABLED_PROPOSAL_CAPABILITIES };
  if (!row) {
    return resolved;
  }
  for (const key of PROPOSAL_CAPABILITY_KEYS) {
    // Anything other than a literal `true` (null, strings, numbers) is disabled.
    resolved[key] = row[key] === true;
  }
  return resolved;
}

/**
 * Non-production override map: `{"<organizationId>": {"employeeProposalWorkspace": true}}`.
 * Only organization-id keys with boolean capability values are honored; wildcards,
 * malformed JSON, and unknown capability names are ignored.
 */
export function parseCapabilityOverrides(
  raw: string | undefined,
): ReadonlyMap<string, Partial<Record<ProposalCapability, boolean>>> {
  const overrides = new Map<string, Partial<Record<ProposalCapability, boolean>>>();
  if (!raw?.trim()) {
    return overrides;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return overrides;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return overrides;
  }
  for (const [organizationId, value] of Object.entries(parsed as Record<string, unknown>)) {
    if (!/^[a-zA-Z0-9_-]{8,128}$/.test(organizationId)) {
      continue;
    }
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      continue;
    }
    const entry: Partial<Record<ProposalCapability, boolean>> = {};
    for (const key of PROPOSAL_CAPABILITY_KEYS) {
      const flag = (value as Record<string, unknown>)[key];
      if (typeof flag === "boolean") {
        entry[key] = flag;
      }
    }
    overrides.set(organizationId, entry);
  }
  return overrides;
}

/**
 * Pure resolution step, separated for unit tests. Order: stored row → non-production
 * org-scoped override → Production force-off → live payment always off.
 */
export function applyCapabilityPolicy(
  organizationId: string,
  row: CapabilityRow | null,
  env: NodeJS.Dict<string> = process.env,
): ProposalCapabilitySet {
  const resolved = rowToCapabilities(row);
  const production = isProductionRuntimeIdentity(env);

  if (!production) {
    const override = parseCapabilityOverrides(env.MAGICCRM_CAPABILITY_OVERRIDES).get(organizationId);
    if (override) {
      Object.assign(resolved, override);
    }
  }

  if (production) {
    for (const key of PRODUCTION_FORCED_OFF_CAPABILITIES) {
      resolved[key] = false;
    }
  }

  resolved[PROPOSAL_CAPABILITIES.LIVE_PAYMENT] = false;
  return Object.freeze(resolved);
}

/** Fail-closed capability lookup. A missing row or unreadable settings resolve to all disabled. */
export async function resolveProposalCapabilities(
  database: CapabilityDatabase,
  organizationId: string,
  options: CapabilityResolveOptions = {},
): Promise<ProposalCapabilitySet> {
  const env = options.env ?? process.env;
  let row: CapabilityRow | null = null;
  try {
    row = await database.organizationCapabilitySettings.findUnique({
      where: { organizationId },
      select: CAPABILITY_SELECT,
    });
  } catch (error) {
    console.warn(
      JSON.stringify({
        scope: "magiccrm.proposal_capabilities",
        event: "capability_settings_unreadable",
        message: error instanceof Error ? error.message.slice(0, 200) : "unknown",
      }),
    );
    row = null;
  }
  return applyCapabilityPolicy(organizationId, row, env);
}

export async function isProposalCapabilityEnabled(
  database: CapabilityDatabase,
  organizationId: string,
  capability: ProposalCapability,
  options: CapabilityResolveOptions = {},
): Promise<boolean> {
  const capabilities = await resolveProposalCapabilities(database, organizationId, options);
  return capabilities[capability];
}

/** Throws CAPABILITY_DISABLED. Call after RBAC so unauthorized users still see authorization errors. */
export async function requireProposalCapability(
  database: CapabilityDatabase,
  organizationId: string,
  capability: ProposalCapability,
  options: CapabilityResolveOptions = {},
): Promise<void> {
  if (!(await isProposalCapabilityEnabled(database, organizationId, capability, options))) {
    throw new ProposalError("CAPABILITY_DISABLED");
  }
}

/** Shorthand for every employee proposal workspace service entry point. */
export async function requireProposalWorkspace(
  database: CapabilityDatabase,
  organizationId: string,
  options: CapabilityResolveOptions = {},
): Promise<void> {
  await requireProposalCapability(
    database,
    organizationId,
    PROPOSAL_CAPABILITIES.EMPLOYEE_PROPOSAL_WORKSPACE,
    options,
  );
}
