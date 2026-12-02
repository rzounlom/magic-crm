"use server";

import { unstable_rethrow } from "next/navigation";

import { db } from "@/lib/db";
import { isProposalError } from "@/server/errors";
import { submitProposalCustomerRequest } from "@/server/services/proposal";

export type ProposalCustomerRequestFormState =
  | { status: "idle" }
  | { status: "submitted"; message: string }
  | { status: "error"; message: string };

const GENERIC_ERROR = "We couldn't send your request. Please try again.";

/**
 * Public, token-scoped request submission. The token is the only credential: organization,
 * inquiry, manifest, and revision are derived on the server from the issued manifest.
 */
export async function submitProposalCustomerRequestAction(
  token: string,
  _previous: ProposalCustomerRequestFormState,
  formData: FormData,
): Promise<ProposalCustomerRequestFormState> {
  try {
    const result = await submitProposalCustomerRequest(db, {
      token,
      kind: String(formData.get("kind") ?? ""),
      message: String(formData.get("message") ?? ""),
      clientSubmissionId: String(formData.get("clientSubmissionId") ?? "") || null,
      selectedOptionId: String(formData.get("selectedOptionId") ?? "") || null,
    });
    return { status: "submitted", message: result.acknowledgement };
  } catch (error) {
    unstable_rethrow(error);
    if (isProposalError(error)) {
      if (error.code === "INVALID_INPUT" || error.code === "RATE_LIMITED") {
        return { status: "error", message: error.userMessage };
      }
      if (error.code === "MANIFEST_SUPERSEDED" || error.code === "MANIFEST_REVOKED") {
        return { status: "error", message: error.userMessage };
      }
      return { status: "error", message: GENERIC_ERROR };
    }
    console.error(
      JSON.stringify({
        scope: "magiccrm.proposal",
        event: "customer_request_submit_failed",
        message: error instanceof Error ? error.message.slice(0, 200) : "unknown",
      }),
    );
    return { status: "error", message: GENERIC_ERROR };
  }
}
