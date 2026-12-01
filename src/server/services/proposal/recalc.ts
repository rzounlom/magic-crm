import {
  depositPercentFromTenant,
  depositRequiredCents,
} from "@/server/catalog/pricing";

export type ProposalLineMoney = {
  extendedCents: number;
};

/** Sum line extended amounts. Tax integration remains Phase 13D; taxCents stays 0 unless supplied. */
export function recalculateProposalMoney(input: {
  lines: readonly ProposalLineMoney[];
  depositPercent: number | null | undefined;
  taxCents?: number;
}): {
  subtotalCents: number;
  taxCents: number;
  totalCents: number;
  depositPreviewCents: number;
  depositPercentSnapshot: number;
} {
  const subtotalCents = input.lines.reduce((sum, line) => sum + Math.max(0, line.extendedCents), 0);
  const taxCents = Math.max(0, input.taxCents ?? 0);
  const totalCents = subtotalCents + taxCents;
  const depositPercentSnapshot = depositPercentFromTenant(input.depositPercent);
  return {
    subtotalCents,
    taxCents,
    totalCents,
    depositPercentSnapshot,
    depositPreviewCents: depositRequiredCents(totalCents, depositPercentSnapshot),
  };
}

/** Reorder must not change financial totals — used by tests and service guards. */
export function totalsEqual(
  a: { subtotalCents: number; taxCents: number; totalCents: number },
  b: { subtotalCents: number; taxCents: number; totalCents: number },
): boolean {
  return (
    a.subtotalCents === b.subtotalCents && a.taxCents === b.taxCents && a.totalCents === b.totalCents
  );
}
