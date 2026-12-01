import { describe, expect, it } from "vitest";

import { recalculateProposalMoney } from "@/server/services/proposal/recalc";
import {
  describeProposalTaxState,
  mapTaxResultToOutcome,
  proposalTaxStateFromStatus,
  taxCentsForTotals,
  taxLinesFromRows,
} from "@/server/services/proposal/tax";
import { PROPOSAL_TAX_STATES } from "@/types/proposal";
import {
  TAX_CALCULATION_STATUSES,
  TAX_ENGINE_VERSION,
  type TaxCalculationResult,
  type TaxCalculationStatus,
} from "@/types/tax";

function result(
  status: TaxCalculationStatus,
  overrides: Partial<TaxCalculationResult> = {},
): TaxCalculationResult {
  return {
    engineVersion: TAX_ENGINE_VERSION,
    status,
    chargeable: false,
    organizationId: "org",
    locationId: "loc",
    taxDate: "2027-01-09",
    timeZoneUsed: "America/Chicago",
    pricingMode: "TAX_EXCLUSIVE",
    roundingMode: "HALF_UP_LINE",
    jurisdictionCode: "X",
    lines: [],
    taxTotalCents: null,
    unresolvedReasons: [],
    ...overrides,
  };
}

describe("proposal tax mapping", () => {
  it("never reports $0 for disabled tax", () => {
    const outcome = mapTaxResultToOutcome(result(TAX_CALCULATION_STATUSES.DISABLED));
    expect(outcome.taxCents).toBeNull();
    expect(outcome.state).toBe(PROPOSAL_TAX_STATES.DISABLED);
    expect(outcome.pricingIncomplete).toBe(false);
    expect(taxCentsForTotals(outcome)).toBe(0);
  });

  it.each([
    TAX_CALCULATION_STATUSES.UNRESOLVED_CLASSIFICATION,
    TAX_CALCULATION_STATUSES.UNRESOLVED_JURISDICTION,
    TAX_CALCULATION_STATUSES.UNRESOLVED_RATE,
    TAX_CALCULATION_STATUSES.UNRESOLVED_BUNDLE,
    TAX_CALCULATION_STATUSES.UNRESOLVED_TIMEZONE,
  ])("marks %s as unresolved and incomplete with null tax", (status) => {
    const outcome = mapTaxResultToOutcome(
      result(status, { unresolvedReasons: ["reason"], taxTotalCents: null }),
    );
    expect(outcome.taxCents).toBeNull();
    expect(outcome.pricingIncomplete).toBe(true);
    expect(outcome.state).toBe(PROPOSAL_TAX_STATES.UNRESOLVED);
    expect(outcome.unresolvedReasons).toEqual(["reason"]);
    expect(taxCentsForTotals(outcome)).toBe(0);
  });

  it("adds calculated tax to totals only when the organization collects it", () => {
    const collected = mapTaxResultToOutcome(
      result(TAX_CALCULATION_STATUSES.CALCULATED, { taxTotalCents: 123, chargeable: true }),
    );
    expect(collected.taxCents).toBe(123);
    expect(taxCentsForTotals(collected)).toBe(123);

    const notCollected = mapTaxResultToOutcome(
      result(TAX_CALCULATION_STATUSES.CALCULATED, { taxTotalCents: 123, chargeable: false }),
    );
    expect(notCollected.taxCents).toBe(123);
    expect(notCollected.chargeable).toBe(false);
    expect(taxCentsForTotals(notCollected)).toBe(0);
  });

  it("treats exempt and zero-rate results as resolved zero tax", () => {
    for (const status of [TAX_CALCULATION_STATUSES.EXEMPT, TAX_CALCULATION_STATUSES.ZERO_RATE]) {
      const outcome = mapTaxResultToOutcome(result(status, { taxTotalCents: 0 }));
      expect(outcome.state).toBe(PROPOSAL_TAX_STATES.RESOLVED);
      expect(outcome.taxCents).toBe(0);
      expect(outcome.pricingIncomplete).toBe(false);
    }
  });

  it("maps statuses to proposal tax states", () => {
    expect(proposalTaxStateFromStatus(TAX_CALCULATION_STATUSES.CALCULATED)).toBe("RESOLVED");
    expect(proposalTaxStateFromStatus(TAX_CALCULATION_STATUSES.DISABLED)).toBe("DISABLED");
    expect(proposalTaxStateFromStatus(TAX_CALCULATION_STATUSES.UNRESOLVED_RATE)).toBe("UNRESOLVED");
  });

  it("includes tax in money totals and the deposit base", () => {
    const money = recalculateProposalMoney({
      lines: [{ extendedCents: 10_000 }],
      depositPercent: 50,
      taxCents: 700,
    });
    expect(money.subtotalCents).toBe(10_000);
    expect(money.taxCents).toBe(700);
    expect(money.totalCents).toBe(10_700);
    expect(money.depositPreviewCents).toBe(5_350);
  });

  it("describes tax state without claiming $0", () => {
    expect(describeProposalTaxState({ state: "UNRESOLVED", chargeable: false })).toMatch(/could not be calculated/i);
    expect(describeProposalTaxState({ state: "DISABLED", chargeable: false })).toMatch(/not enabled/i);
    expect(describeProposalTaxState({ state: "RESOLVED", chargeable: false })).toMatch(/not collecting/i);
    expect(describeProposalTaxState({ state: "RESOLVED", chargeable: true })).toMatch(/included/i);
  });

  it("maps line rows including custom items with no product", () => {
    const lines = taxLinesFromRows([
      { productId: "p1", name: "Lane", quantity: 2, extendedCents: 500, unitLabel: null },
      { productId: null, name: "VIP host", quantity: 1, extendedCents: 1500, unitLabel: null },
    ]);
    expect(lines.map((line) => line.productId)).toEqual(["p1", null]);
  });
});
