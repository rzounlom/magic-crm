"use client";

import { useRef } from "react";

import { SecurityActionForm } from "@/components/layout/security-action-form";
import { PendingSubmitButton } from "@/components/ui/pending-submit-button";
import { addAdhocProposalLineAction } from "@/server/actions/proposals";
import type { SecurityActionResult } from "@/types/security-action";

type ProposalCustomItemFormProps = {
  inquiryId: string;
  revisionId: string;
  expectedVersion: number;
  disabled: boolean;
  onResult: (result: SecurityActionResult) => void;
};

const inputClass =
  "mt-1 block min-h-9 w-full rounded-[var(--radius-control)] border border-border bg-background px-2 py-1 text-sm font-normal text-foreground";

/**
 * Administrator-only custom line. The server re-checks `crm.proposals.custom_items.manage`;
 * this form is only rendered when the page loaded that permission.
 */
export function ProposalCustomItemForm({
  inquiryId,
  revisionId,
  expectedVersion,
  disabled,
  onResult,
}: ProposalCustomItemFormProps) {
  const formRef = useRef<HTMLFormElement>(null);

  return (
    <details className="group rounded-[var(--radius-control)] border border-border-subtle" data-proposal-custom-item-form>
      <summary className="flex cursor-pointer items-center justify-between gap-2 px-3 py-2 text-sm font-semibold text-foreground">
        <span>Add custom item</span>
        <span className="text-xs font-normal text-muted-foreground">Administrator only · audited</span>
      </summary>
      <div className="border-t border-border-subtle px-3 py-3">
        <p className="mb-3 text-xs text-muted-foreground">
          Custom items are priced by hand and shown separately from catalog lines. A reason is required and recorded.
        </p>
        <SecurityActionForm
          action={addAdhocProposalLineAction}
          formRef={formRef}
          className="grid gap-3 sm:grid-cols-6"
          onResult={(result) => {
            onResult(result);
            if (result.ok) {
              formRef.current?.reset();
            }
          }}
          notice={{ successTitle: "Custom item added", errorTitle: "Unable to add custom item" }}
        >
          <input type="hidden" name="inquiryId" value={inquiryId} />
          <input type="hidden" name="revisionId" value={revisionId} />
          <input type="hidden" name="expectedVersion" value={expectedVersion} />
          <label className="block text-xs font-semibold text-muted-foreground sm:col-span-3">
            Name
            <input name="name" required maxLength={160} disabled={disabled} className={inputClass} />
          </label>
          <label className="block text-xs font-semibold text-muted-foreground">
            Qty
            <input
              name="quantity"
              type="number"
              inputMode="numeric"
              min={1}
              step={1}
              defaultValue={1}
              required
              disabled={disabled}
              className={inputClass}
            />
          </label>
          <label className="block text-xs font-semibold text-muted-foreground sm:col-span-2">
            Unit price ($)
            <input
              name="unitPriceDollars"
              inputMode="decimal"
              placeholder="0.00"
              required
              disabled={disabled}
              className={inputClass}
            />
          </label>
          <label className="block text-xs font-semibold text-muted-foreground sm:col-span-6">
            Description (optional)
            <input name="description" maxLength={2000} disabled={disabled} className={inputClass} />
          </label>
          <label className="block text-xs font-semibold text-muted-foreground sm:col-span-6">
            Reason (required, audited)
            <input name="reason" required maxLength={500} disabled={disabled} className={inputClass} />
          </label>
          <div className="sm:col-span-6">
            <PendingSubmitButton pendingLabel="Adding…" variant="secondary" size="sm">
              Add custom item
            </PendingSubmitButton>
          </div>
        </SecurityActionForm>
      </div>
    </details>
  );
}
