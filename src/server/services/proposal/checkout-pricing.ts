/**
 * Pure checkout money math (Phase 13G). Integer cents only.
 *
 * Totals = frozen issued base (subtotal + tax) + selected enhancements at their frozen unit price
 * and unit tax. The current catalog is never consulted, so checkout cannot silently reprice.
 */

import { depositPercentFromTenant, depositRequiredCents } from "@/server/catalog/pricing";
import type { OptionalEnhancementSnapshot } from "@/server/services/proposal/optional-enhancements";
import {
  PROPOSAL_CHECKOUT_PAYMENT_OPTIONS,
  type ProposalCheckoutPaymentOption,
} from "@/types/proposal";

export type CheckoutEnhancementSelection = {
  enhancementId: string;
  quantity: number;
};

export type CheckoutSelectedEnhancement = {
  enhancementId: string;
  productId: string;
  name: string;
  quantity: number;
  unitPriceCents: number;
  unitTaxCents: number;
  extendedCents: number;
  taxCents: number;
  durationMinutes: number | null;
};

export type CheckoutFinancialSnapshot = {
  schemaVersion: 1;
  currency: string;
  baseSubtotalCents: number;
  baseTaxCents: number;
  baseTotalCents: number;
  enhancementsSubtotalCents: number;
  enhancementsTaxCents: number;
  subtotalCents: number;
  taxCents: number;
  feeCents: number;
  totalCents: number;
  depositPercent: number;
  depositRequiredCents: number;
  paymentOption: ProposalCheckoutPaymentOption;
  amountDueTodayCents: number;
  remainingBalanceCents: number;
  enhancements: CheckoutSelectedEnhancement[];
};

export type CheckoutPricingResult =
  | { ok: true; snapshot: CheckoutFinancialSnapshot }
  | { ok: false; reason: string };

export function isPaymentOption(value: string): value is ProposalCheckoutPaymentOption {
  return value === PROPOSAL_CHECKOUT_PAYMENT_OPTIONS.DEPOSIT || value === PROPOSAL_CHECKOUT_PAYMENT_OPTIONS.FULL;
}

/** Resolve the customer's selections against the authorized list. Omitted enhancements use quantity 0. */
export function resolveEnhancementSelections(
  authorized: readonly OptionalEnhancementSnapshot[],
  selections: readonly CheckoutEnhancementSelection[],
): { ok: true; selected: CheckoutSelectedEnhancement[] } | { ok: false; reason: string } {
  const byId = new Map(authorized.map((row) => [row.id, row]));
  const requested = new Map<string, number>();
  for (const selection of selections) {
    if (!byId.has(selection.enhancementId)) {
      return { ok: false, reason: "An add-on is not offered with this experience." };
    }
    if (requested.has(selection.enhancementId)) {
      return { ok: false, reason: "An add-on was selected more than once." };
    }
    if (!Number.isInteger(selection.quantity) || selection.quantity < 0) {
      return { ok: false, reason: "Add-on quantities must be whole numbers." };
    }
    requested.set(selection.enhancementId, selection.quantity);
  }
  const selected: CheckoutSelectedEnhancement[] = [];
  for (const row of authorized) {
    const quantity = requested.get(row.id) ?? 0;
    if (quantity < row.minQuantity || quantity > row.maxQuantity) {
      return {
        ok: false,
        reason: `Choose between ${row.minQuantity} and ${row.maxQuantity} of ${row.name}.`,
      };
    }
    if (quantity === 0) {
      continue;
    }
    selected.push({
      enhancementId: row.id,
      productId: row.productId,
      name: row.name,
      quantity,
      unitPriceCents: row.unitPriceCents,
      unitTaxCents: row.unitTaxCents,
      extendedCents: row.unitPriceCents * quantity,
      taxCents: row.unitTaxCents * quantity,
      durationMinutes: row.durationMinutes,
    });
  }
  return { ok: true, selected };
}

export function computeCheckoutFinancials(input: {
  currency: string;
  base: { subtotalCents: number; taxCents: number; totalCents: number };
  depositPercent: number | null | undefined;
  authorizedEnhancements: readonly OptionalEnhancementSnapshot[];
  selections: readonly CheckoutEnhancementSelection[];
  paymentOption: ProposalCheckoutPaymentOption;
  fullPaymentAllowed: boolean;
}): CheckoutPricingResult {
  const { base } = input;
  const ints = [base.subtotalCents, base.taxCents, base.totalCents];
  if (ints.some((value) => !Number.isInteger(value) || value < 0)) {
    return { ok: false, reason: "The issued proposal total is not a valid amount." };
  }
  if (base.subtotalCents + base.taxCents !== base.totalCents) {
    return { ok: false, reason: "The issued proposal total does not reconcile." };
  }
  if (input.authorizedEnhancements.some((row) => row.currency !== input.currency)) {
    return { ok: false, reason: "An add-on uses a different currency." };
  }
  if (input.paymentOption === PROPOSAL_CHECKOUT_PAYMENT_OPTIONS.FULL && !input.fullPaymentAllowed) {
    return { ok: false, reason: "Paying in full is not available for this booking." };
  }
  const resolved = resolveEnhancementSelections(input.authorizedEnhancements, input.selections);
  if (!resolved.ok) {
    return resolved;
  }
  const enhancementsSubtotalCents = resolved.selected.reduce((sum, row) => sum + row.extendedCents, 0);
  const enhancementsTaxCents = resolved.selected.reduce((sum, row) => sum + row.taxCents, 0);
  const subtotalCents = base.subtotalCents + enhancementsSubtotalCents;
  const taxCents = base.taxCents + enhancementsTaxCents;
  const totalCents = subtotalCents + taxCents;
  const depositPercent = depositPercentFromTenant(input.depositPercent);
  const deposit = depositRequiredCents(totalCents, depositPercent);
  const amountDueTodayCents =
    input.paymentOption === PROPOSAL_CHECKOUT_PAYMENT_OPTIONS.FULL ? totalCents : deposit;
  if (amountDueTodayCents <= 0) {
    return { ok: false, reason: "There is no amount due, so online checkout is not available." };
  }
  return {
    ok: true,
    snapshot: {
      schemaVersion: 1,
      currency: input.currency,
      baseSubtotalCents: base.subtotalCents,
      baseTaxCents: base.taxCents,
      baseTotalCents: base.totalCents,
      enhancementsSubtotalCents,
      enhancementsTaxCents,
      subtotalCents,
      taxCents,
      feeCents: 0,
      totalCents,
      depositPercent,
      depositRequiredCents: deposit,
      paymentOption: input.paymentOption,
      amountDueTodayCents,
      remainingBalanceCents: totalCents - amountDueTodayCents,
      enhancements: resolved.selected,
    },
  };
}

export function readFinancialSnapshot(value: unknown): CheckoutFinancialSnapshot | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }
  const row = value as Partial<CheckoutFinancialSnapshot>;
  if (
    row.schemaVersion !== 1 ||
    typeof row.currency !== "string" ||
    typeof row.totalCents !== "number" ||
    typeof row.amountDueTodayCents !== "number" ||
    !Array.isArray(row.enhancements)
  ) {
    return null;
  }
  return value as CheckoutFinancialSnapshot;
}
