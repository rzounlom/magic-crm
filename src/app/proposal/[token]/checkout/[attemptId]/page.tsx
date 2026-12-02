import type { Metadata } from "next";

import { CustomerCheckoutStatus } from "@/components/layout/proposal/customer/customer-checkout-status";
import { PUBLIC_CONTENT_CLASS } from "@/components/layout/public-content";
import { PublicCustomerShell } from "@/components/layout/public-customer-shell";
import { db } from "@/lib/db";
import { cancelProposalCheckoutAction, submitSyntheticPaymentAction } from "@/server/actions/proposal-checkout";
import { isProposalError } from "@/server/errors";
import { getProposalCheckoutAttempt, type CustomerCheckoutAttemptView } from "@/server/services/proposal";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Your booking",
  robots: { index: false, follow: false, nocache: true },
  referrer: "no-referrer",
};

/** Synthetic payment and checkout status for one attempt. The token is the only credential. */
export default async function CustomerCheckoutPage({
  params,
}: {
  params: Promise<{ token: string; attemptId: string }>;
}) {
  const { token, attemptId } = await params;
  let attempt: CustomerCheckoutAttemptView | null = null;
  try {
    attempt = await getProposalCheckoutAttempt(db, { token, attemptId });
  } catch (error) {
    if (!isProposalError(error)) {
      throw error;
    }
  }

  if (!attempt) {
    return (
      <PublicCustomerShell>
        <div className={`${PUBLIC_CONTENT_CLASS} py-10 sm:py-16`} data-customer-checkout-unavailable>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">This checkout is not available</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Check that the link matches the one from your proposal, or contact your event team.
          </p>
        </div>
      </PublicCustomerShell>
    );
  }

  return (
    <PublicCustomerShell>
      <div className={`${PUBLIC_CONTENT_CLASS} py-6 sm:py-10`}>
        <CustomerCheckoutStatus
          attempt={attempt}
          proposalPath={`/proposal/${encodeURIComponent(token)}`}
          paymentAction={submitSyntheticPaymentAction.bind(null, token, attemptId)}
          cancelAction={cancelProposalCheckoutAction.bind(null, token, attemptId)}
        />
      </div>
    </PublicCustomerShell>
  );
}
