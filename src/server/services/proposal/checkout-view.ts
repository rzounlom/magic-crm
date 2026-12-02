import type { ProposalCheckoutAttempt } from "@/generated/prisma/client";

import { readFinancialSnapshot } from "@/server/services/proposal/checkout-pricing";

/** Employee-facing checkout attempt view (inquiry timeline). Includes staff-only payment detail. */
export type EmployeeCheckoutAttemptView = {
  id: string;
  status: string;
  manifestId: string;
  optionId: string;
  revisionId: string;
  paymentOption: string;
  amountDueCents: number;
  currency: string;
  totalCents: number | null;
  paymentStatus: string | null;
  verifiedPaymentAmountCents: number | null;
  verifiedPaymentAt: string | null;
  holdExpiresAt: string | null;
  bookingId: string | null;
  failureCode: string | null;
  createdAt: string;
};

export function toEmployeeCheckoutView(row: ProposalCheckoutAttempt): EmployeeCheckoutAttemptView {
  const snapshot = readFinancialSnapshot(row.financialSnapshot);
  return {
    id: row.id,
    status: row.status,
    manifestId: row.manifestId,
    optionId: row.proposalOptionId,
    revisionId: row.proposalRevisionId,
    paymentOption: row.paymentOption,
    amountDueCents: row.amountDueCents,
    currency: row.currency,
    totalCents: snapshot?.totalCents ?? null,
    paymentStatus: row.paymentStatus,
    verifiedPaymentAmountCents: row.verifiedPaymentAmountCents,
    verifiedPaymentAt: row.verifiedPaymentAt ? row.verifiedPaymentAt.toISOString() : null,
    holdExpiresAt: row.holdExpiresAt ? row.holdExpiresAt.toISOString() : null,
    bookingId: row.bookingId,
    failureCode: row.failureCode,
    createdAt: row.createdAt.toISOString(),
  };
}
