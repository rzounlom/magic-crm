"use client";

import { useActionState, useState } from "react";

import { PendingSubmitButton } from "@/components/ui/pending-submit-button";
import {
  CUSTOMER_PROPOSAL_REQUEST_KIND_LABELS,
  CUSTOMER_PROPOSAL_REQUEST_MESSAGE_MAX,
} from "@/modules/proposals/customer-contract";
import type { ProposalCustomerRequestFormState } from "@/server/actions/proposal-customer-request";
import { PROPOSAL_CUSTOMER_REQUEST_KINDS } from "@/types/proposal";

export type CustomerProposalRequestAction = (
  previous: ProposalCustomerRequestFormState,
  formData: FormData,
) => Promise<ProposalCustomerRequestFormState>;

function newSubmissionId(): string {
  return crypto.randomUUID().replace(/-/g, "");
}

const fieldClass =
  "mt-1 block w-full rounded-[var(--radius-control)] border border-border bg-background px-3 py-2 text-sm";

/** Live customer request form. Server derives every id from the access token. */
export function CustomerProposalRequestForm({
  action,
  selectedOptionId,
}: {
  action: CustomerProposalRequestAction;
  selectedOptionId: string | null;
}) {
  const [state, formAction] = useActionState(action, { status: "idle" });
  const [submissionId, setSubmissionId] = useState(newSubmissionId);
  const [lastState, setLastState] = useState(state);

  // A fresh id after each acknowledged submit; retries after an error reuse the same id.
  if (state !== lastState) {
    setLastState(state);
    if (state.status === "submitted") {
      setSubmissionId(newSubmissionId());
    }
  }

  return (
    <form action={formAction} className="mt-3 space-y-3" data-customer-proposal-request-form>
      <input type="hidden" name="clientSubmissionId" value={submissionId} />
      <input type="hidden" name="selectedOptionId" value={selectedOptionId ?? ""} />
      <label className="block text-xs font-semibold text-muted-foreground">
        Request type
        <select name="kind" defaultValue={PROPOSAL_CUSTOMER_REQUEST_KINDS.QUESTION} className={fieldClass}>
          {Object.values(PROPOSAL_CUSTOMER_REQUEST_KINDS).map((kind) => (
            <option key={kind} value={kind}>
              {CUSTOMER_PROPOSAL_REQUEST_KIND_LABELS[kind]}
            </option>
          ))}
        </select>
      </label>
      <label className="block text-xs font-semibold text-muted-foreground">
        Message
        <textarea
          key={submissionId}
          name="message"
          required
          rows={4}
          maxLength={CUSTOMER_PROPOSAL_REQUEST_MESSAGE_MAX}
          className={fieldClass}
        />
      </label>
      <PendingSubmitButton pendingLabel="Sending…" variant="secondary" size="sm">
        Send request
      </PendingSubmitButton>
      {state.status === "submitted" ? (
        <p className="text-sm text-success" role="status" data-customer-request-ack>
          {state.message}
        </p>
      ) : null}
      {state.status === "error" ? (
        <p className="text-sm text-destructive" role="alert">
          {state.message}
        </p>
      ) : null}
    </form>
  );
}
