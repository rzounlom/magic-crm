import type { PrismaClient } from "@/generated/prisma/client";

import { calculateTax } from "@/server/catalog/tax";
import { loadTaxConfigForProposal, toTaxCalculationInput } from "@/server/catalog/load-tax-config";
import {
  TAX_CALCULATION_STATUSES,
  type TaxCalculationResult,
  type TaxCalculationStatus,
  type TaxLineInput,
} from "@/types/tax";
import { PROPOSAL_TAX_STATES, type ProposalTaxState } from "@/types/proposal";

type Db = PrismaClient;

export type ProposalTaxLine = {
  /** Null for administrator-authorized custom items (no catalog classification exists). */
  productId: string | null;
  name: string;
  quantity: number;
  extendedCents: number;
  unitLabel?: string | null;
};

export type ProposalTaxOutcome = {
  /**
   * Calculated tax in integer cents, or null when tax is unresolved or disabled.
   * Null must never be rendered or persisted as a verified $0.
   */
  taxCents: number | null;
  /** Full engine result (diagnostics). Safe to persist as `taxBreakdown`. */
  breakdown: TaxCalculationResult;
  status: TaxCalculationStatus;
  state: ProposalTaxState;
  /** True when tax calculation is enabled but not fully resolved. */
  pricingIncomplete: boolean;
  /** True only when calculation completed AND the organization collects tax. */
  chargeable: boolean;
  unresolvedReasons: string[];
};

export function proposalTaxStateFromStatus(status: TaxCalculationStatus): ProposalTaxState {
  if (status === TAX_CALCULATION_STATUSES.DISABLED) {
    return PROPOSAL_TAX_STATES.DISABLED;
  }
  if (
    status === TAX_CALCULATION_STATUSES.CALCULATED ||
    status === TAX_CALCULATION_STATUSES.EXEMPT ||
    status === TAX_CALCULATION_STATUSES.ZERO_RATE
  ) {
    return PROPOSAL_TAX_STATES.RESOLVED;
  }
  return PROPOSAL_TAX_STATES.UNRESOLVED;
}

/** Pure mapping from an engine result to the proposal-level outcome. */
export function mapTaxResultToOutcome(result: TaxCalculationResult): ProposalTaxOutcome {
  const state = proposalTaxStateFromStatus(result.status);
  const taxCents = state === PROPOSAL_TAX_STATES.RESOLVED ? result.taxTotalCents : null;
  return {
    taxCents,
    breakdown: result,
    status: result.status,
    state,
    pricingIncomplete: state === PROPOSAL_TAX_STATES.UNRESOLVED,
    chargeable: state === PROPOSAL_TAX_STATES.RESOLVED && result.chargeable === true,
    unresolvedReasons: result.unresolvedReasons,
  };
}

/**
 * Tax for one proposal revision using the tenant's configured tax engine.
 * Never invents $0: unresolved or disabled tax returns `taxCents: null`.
 */
export async function computeProposalTax(
  database: Db,
  input: {
    organizationId: string;
    locationId: string | null;
    /** Venue-local civil date (YYYY-MM-DD). */
    eventDate: string | null;
    lines: readonly ProposalTaxLine[];
  },
): Promise<ProposalTaxOutcome> {
  const config = await loadTaxConfigForProposal(database, input.organizationId, input.locationId);

  const catalogLines = input.lines.filter(
    (line): line is ProposalTaxLine & { productId: string } => line.productId != null,
  );
  const customLines = input.lines.filter((line) => line.productId == null);

  const productIds = [...new Set(catalogLines.map((line) => line.productId))];
  const products = productIds.length
    ? await database.product.findMany({
        where: { organizationId: input.organizationId, id: { in: productIds } },
        select: { id: true, slug: true, kind: true },
      })
    : [];
  const productById = new Map(products.map((row) => [row.id, row]));

  const taxLines: TaxLineInput[] = catalogLines.map((line) => {
    const product = productById.get(line.productId);
    return {
      productId: line.productId,
      slug: product?.slug ?? line.productId,
      name: line.name,
      kind: product?.kind ?? "UNKNOWN",
      quantity: line.quantity,
      unitLabel: line.unitLabel ?? null,
      totalCents: line.extendedCents,
    };
  });

  const result = calculateTax(
    toTaxCalculationInput({
      organizationId: input.organizationId,
      locationId: input.locationId,
      taxDate: input.eventDate,
      lineItems: taxLines,
      config,
    }),
  );

  // Custom items have no tax classification. When tax is on, they cannot be silently treated as exempt.
  if (
    customLines.length > 0 &&
    proposalTaxStateFromStatus(result.status) === PROPOSAL_TAX_STATES.RESOLVED
  ) {
    return mapTaxResultToOutcome({
      ...result,
      status: TAX_CALCULATION_STATUSES.UNRESOLVED_CLASSIFICATION,
      chargeable: false,
      taxTotalCents: null,
      unresolvedReasons: [
        ...result.unresolvedReasons,
        `Custom item tax treatment is not configured: ${customLines.map((line) => line.name).join(", ")}`,
      ],
    });
  }

  return mapTaxResultToOutcome(result);
}

/** Plain-language tax state for employee UI. Never says $0 for unresolved or disabled tax. */
export function describeProposalTaxState(input: {
  state: ProposalTaxState | null;
  chargeable: boolean;
}): string {
  if (input.state === PROPOSAL_TAX_STATES.UNRESOLVED) {
    return "Tax could not be calculated yet. Totals shown exclude tax until it is resolved.";
  }
  if (input.state === PROPOSAL_TAX_STATES.DISABLED || input.state == null) {
    return "Tax calculation is not enabled for this organization. No tax is included.";
  }
  if (!input.chargeable) {
    return "Tax was calculated but this organization is not collecting it yet, so it is not added to the total.";
  }
  return "Tax is included in the total.";
}

/** Map persisted proposal line rows to tax inputs. */
export function taxLinesFromRows(
  rows: readonly {
    productId: string | null;
    name: string;
    quantity: number;
    extendedCents: number;
    unitLabel: string | null;
  }[],
): ProposalTaxLine[] {
  return rows.map((row) => ({
    productId: row.productId,
    name: row.name,
    quantity: row.quantity,
    extendedCents: row.extendedCents,
    unitLabel: row.unitLabel,
  }));
}

/** Tax cents that belong in the revision total. Unresolved, disabled, or non-collected tax adds nothing. */
export function taxCentsForTotals(outcome: ProposalTaxOutcome): number {
  return outcome.chargeable && outcome.taxCents != null ? outcome.taxCents : 0;
}
