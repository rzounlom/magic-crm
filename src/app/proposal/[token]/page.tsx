import type { Metadata } from "next";

import { CustomerProposalExperienceView } from "@/components/layout/proposal/customer/customer-proposal-experience";
import { PUBLIC_CONTENT_CLASS } from "@/components/layout/public-content";
import { PublicCustomerShell } from "@/components/layout/public-customer-shell";
import { db } from "@/lib/db";
import { quoteProposalCheckoutAction, startProposalCheckoutAction } from "@/server/actions/proposal-checkout";
import { submitProposalCustomerRequestAction } from "@/server/actions/proposal-customer-request";
import {
  getCustomerCheckoutState,
  getIssuedExperienceByAccessToken,
  type IssuedExperienceAccess,
} from "@/server/services/proposal";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Your event proposal",
  robots: { index: false, follow: false, nocache: true },
  referrer: "no-referrer",
};

const UNAVAILABLE_COPY: Record<Exclude<IssuedExperienceAccess["status"], "ok">, { title: string; body: string }> = {
  superseded: {
    title: "This proposal has been updated",
    body: "Your event team sent a newer version of this proposal. Please use the link in their most recent email.",
  },
  revoked: {
    title: "This proposal link is no longer active",
    body: "Please contact your event team if you need a new link.",
  },
  expired: {
    title: "This proposal link has expired",
    body: "Please contact your event team if you need a new link.",
  },
  invalid: {
    title: "This proposal link is not available",
    body: "Check that the link matches the one in your email, or contact your event team.",
  },
};

/**
 * Customer proposal access. Serves only the issued manifest snapshot bound to this token.
 * Unknown tokens render the same generic page as any other unavailable link.
 */
export default async function CustomerProposalPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const access = await getIssuedExperienceByAccessToken(db, token);

  if (access.status !== "ok") {
    const copy = UNAVAILABLE_COPY[access.status];
    return (
      <PublicCustomerShell>
        <div className={`${PUBLIC_CONTENT_CLASS} py-10 sm:py-16`} data-customer-proposal-unavailable={access.status}>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">{copy.title}</h1>
          <p className="mt-2 text-sm text-muted-foreground">{copy.body}</p>
        </div>
      </PublicCustomerShell>
    );
  }

  const checkoutState = await getCustomerCheckoutState(db, { token });

  return (
    <PublicCustomerShell organizationName={access.experience.branding.businessName}>
      <div className={`${PUBLIC_CONTENT_CLASS} py-6 sm:py-10`} data-issued-customer-proposal>
        <CustomerProposalExperienceView
          experience={access.experience}
          layout="page"
          requestAction={submitProposalCustomerRequestAction.bind(null, token)}
          checkout={
            checkoutState.environment.eligible
              ? {
                  state: checkoutState,
                  attemptPathPrefix: `/proposal/${encodeURIComponent(token)}/checkout`,
                  quoteAction: quoteProposalCheckoutAction.bind(null, token),
                  startAction: startProposalCheckoutAction.bind(null, token),
                }
              : undefined
          }
        />
      </div>
    </PublicCustomerShell>
  );
}
