import Link from "next/link";
import { notFound } from "next/navigation";

import { CustomerProposalExperienceView } from "@/components/layout/proposal/customer/customer-proposal-experience";
import { PublicCustomerShell } from "@/components/layout/public-customer-shell";
import { PUBLIC_CONTENT_CLASS } from "@/components/layout/public-content";
import { db } from "@/lib/db";
import { PROPOSAL_PRESENTATION_CONTEXTS } from "@/modules/proposals/customer-contract";
import { isAuthorizationError, isProposalError } from "@/server/errors";
import { getRequestContext } from "@/server/get-request-context";
import { getCustomerProposalExperience } from "@/server/services/proposal";
import { getProposalSet } from "@/server/services/proposal/proposal-service";

export const dynamic = "force-dynamic";

export const metadata = {
  robots: { index: false, follow: false },
};

/**
 * Employee-gated full-page customer experience preview (no CRM chrome).
 * Outside `/app` so the employee shell does not wrap the customer presentation.
 * No tokens, email, or delivery.
 */
export default async function ProposalPreviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ inquiryId: string }>;
  searchParams: Promise<{ approved?: string }>;
}) {
  const { inquiryId } = await params;
  const query = await searchParams;
  const approvedOnly = query.approved === "1";

  let experience;
  try {
    const ctx = await getRequestContext();
    const set = await getProposalSet(ctx, db, { inquiryId });
    experience = await getCustomerProposalExperience(ctx, db, {
      proposalSetId: set.id,
      approvedOnly,
      context: approvedOnly
        ? PROPOSAL_PRESENTATION_CONTEXTS.INTERNAL_APPROVED
        : PROPOSAL_PRESENTATION_CONTEXTS.INTERNAL_DRAFT,
    });
  } catch (error) {
    if (isAuthorizationError(error) || isProposalError(error)) {
      notFound();
    }
    throw error;
  }

  return (
    <PublicCustomerShell organizationName={experience.branding.businessName}>
      <div className={`${PUBLIC_CONTENT_CLASS} py-6 sm:py-10`} data-employee-customer-experience>
        <p className="mb-4 text-xs text-muted-foreground">
          <Link href={`/app/inquiries/${inquiryId}`} className="underline-offset-2 hover:underline">
            ← Back to inquiry
          </Link>
          {" · "}
          Employee preview — not a customer delivery link
        </p>
        <CustomerProposalExperienceView experience={experience} layout="page" />
      </div>
    </PublicCustomerShell>
  );
}
