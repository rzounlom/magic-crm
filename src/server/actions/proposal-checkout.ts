"use server";

import { redirect, unstable_rethrow } from "next/navigation";

import { db } from "@/lib/db";
import { isProposalError } from "@/server/errors";
import { SYNTHETIC_PAYMENT_OUTCOMES, type SyntheticPaymentOutcome } from "@/server/payments/payment-provider";
import {
  cancelProposalCheckout,
  initiateProposalCheckout,
  quoteProposalCheckout,
  submitSyntheticPaymentOutcome,
  type CustomerCheckoutFinancials,
} from "@/server/services/proposal";
import type { CheckoutEnhancementSelection } from "@/server/services/proposal/checkout-pricing";

export type ProposalCheckoutQuoteResult =
  | { status: "ok"; financials: CustomerCheckoutFinancials }
  | { status: "error"; message: string };

export type ProposalCheckoutStartState = { status: "idle" } | { status: "error"; message: string };

const GENERIC_ERROR = "We couldn't start checkout. Please try again or contact the venue.";
const CUSTOMER_VISIBLE_CODES = new Set([
  "CHECKOUT_NOT_ELIGIBLE",
  "CHECKOUT_INVALID_SELECTION",
  "CHECKOUT_PRICE_CHANGED",
  "CHECKOUT_UNAVAILABLE",
  "CHECKOUT_IN_PROGRESS",
  "MANIFEST_SUPERSEDED",
  "MANIFEST_REVOKED",
]);

function customerError(error: unknown, scope: string): string {
  if (isProposalError(error)) {
    return CUSTOMER_VISIBLE_CODES.has(error.code) ? error.userMessage : GENERIC_ERROR;
  }
  console.error(
    JSON.stringify({
      scope: "magiccrm.proposal_checkout",
      event: scope,
      message: error instanceof Error ? error.message.slice(0, 200) : "unknown",
    }),
  );
  return GENERIC_ERROR;
}

function readSelections(formData: FormData): CheckoutEnhancementSelection[] {
  const selections: CheckoutEnhancementSelection[] = [];
  for (const [key, value] of formData.entries()) {
    if (!key.startsWith("enhancement:") || typeof value !== "string") {
      continue;
    }
    const quantity = Number.parseInt(value, 10);
    selections.push({ enhancementId: key.slice("enhancement:".length), quantity: Number.isFinite(quantity) ? quantity : -1 });
  }
  return selections;
}

function checkoutPath(token: string, attemptId: string): string {
  return `/proposal/${encodeURIComponent(token)}/checkout/${encodeURIComponent(attemptId)}`;
}

/** Server-computed totals for the customer's current selection. The browser never sends money. */
export async function quoteProposalCheckoutAction(
  token: string,
  input: { optionId: string; selections: CheckoutEnhancementSelection[]; paymentOption: string },
): Promise<ProposalCheckoutQuoteResult> {
  try {
    const financials = await quoteProposalCheckout(db, {
      token,
      optionId: String(input.optionId),
      selections: Array.isArray(input.selections)
        ? input.selections.map((row) => ({ enhancementId: String(row.enhancementId), quantity: Number(row.quantity) }))
        : [],
      paymentOption: String(input.paymentOption),
    });
    return { status: "ok", financials };
  } catch (error) {
    unstable_rethrow(error);
    return { status: "error", message: customerError(error, "checkout_quote_failed") };
  }
}

/** Validate, reserve, open a synthetic payment session, then go to the payment page. */
export async function startProposalCheckoutAction(
  token: string,
  _previous: ProposalCheckoutStartState,
  formData: FormData,
): Promise<ProposalCheckoutStartState> {
  let attemptId: string;
  try {
    const attempt = await initiateProposalCheckout(db, {
      token,
      optionId: String(formData.get("optionId") ?? ""),
      selections: readSelections(formData),
      paymentOption: String(formData.get("paymentOption") ?? ""),
      policyVersion: String(formData.get("policyVersion") ?? ""),
      policyAccepted: formData.get("policyAccepted") === "on",
      idempotencyKey: String(formData.get("idempotencyKey") ?? ""),
    });
    attemptId = attempt.id;
  } catch (error) {
    unstable_rethrow(error);
    return { status: "error", message: customerError(error, "checkout_start_failed") };
  }
  redirect(checkoutPath(token, attemptId));
}

function isOutcome(value: string): value is SyntheticPaymentOutcome {
  return (Object.values(SYNTHETIC_PAYMENT_OUTCOMES) as string[]).includes(value);
}

/** Synthetic payment page buttons. The server signs and verifies the event; no card data exists. */
export async function submitSyntheticPaymentAction(token: string, attemptId: string, formData: FormData): Promise<void> {
  const outcome = String(formData.get("outcome") ?? "");
  if (isOutcome(outcome)) {
    try {
      await submitSyntheticPaymentOutcome(db, { token, attemptId, outcome });
    } catch (error) {
      unstable_rethrow(error);
      customerError(error, "synthetic_payment_failed");
    }
  }
  redirect(checkoutPath(token, attemptId));
}

export async function cancelProposalCheckoutAction(token: string, attemptId: string): Promise<void> {
  try {
    await cancelProposalCheckout(db, { token, attemptId });
  } catch (error) {
    unstable_rethrow(error);
    customerError(error, "checkout_cancel_failed");
  }
  redirect(checkoutPath(token, attemptId));
}
