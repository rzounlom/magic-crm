import { notFound } from "next/navigation";

import { CustomerProposalExperienceView } from "@/components/layout/proposal/customer/customer-proposal-experience";
import { PublicCustomerShell } from "@/components/layout/public-customer-shell";
import { PUBLIC_CONTENT_CLASS } from "@/components/layout/public-content";
import { db } from "@/lib/db";
import { PROPOSAL_PRESENTATION_CONTEXTS } from "@/modules/proposals/customer-contract";
import { isAuthorizationError, isProposalError } from "@/server/errors";
import { getRequestContext } from "@/server/get-request-context";
import {
  getCustomerProposalExperience,
  isSyntheticProposalExperienceEnabled,
} from "@/server/services/proposal";

export const dynamic = "force-dynamic";

/**
 * Synthetic customer experience for local/TEST acceptance only.
 * Fail-closed in Production. Still requires an authenticated employee session
 * so sequential proposalSet ids cannot authorize anonymous access.
 */
export default async function SyntheticProposalExperiencePage({
  params,
}: {
  params: Promise<{ proposalSetId: string }>;
}) {
  if (!isSyntheticProposalExperienceEnabled()) {
    notFound();
  }

  const { proposalSetId } = await params;

  let experience;
  try {
    const ctx = await getRequestContext();
    experience = await getCustomerProposalExperience(ctx, db, {
      proposalSetId,
      approvedOnly: false,
      context: PROPOSAL_PRESENTATION_CONTEXTS.SYNTHETIC_CUSTOMER,
    });
  } catch (error) {
    if (isAuthorizationError(error) || isProposalError(error)) {
      notFound();
    }
    throw error;
  }

  return (
    <PublicCustomerShell organizationName={experience.branding.businessName}>
      <div className={`${PUBLIC_CONTENT_CLASS} py-6 sm:py-10`} data-synthetic-customer-experience>
        <CustomerProposalExperienceView experience={experience} layout="page" />
      </div>
    </PublicCustomerShell>
  );
}
