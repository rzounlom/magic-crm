"use client";

import { useEffect, useId, useRef } from "react";

import { CustomerProposalExperienceView } from "@/components/layout/proposal/customer/customer-proposal-experience";
import { Button } from "@/components/ui/button";
import type { CustomerProposalExperience } from "@/modules/proposals/customer-contract";

type ProposalCustomerPreviewProps = {
  open: boolean;
  loading: boolean;
  error: string | null;
  /** Multi-alternative customer-safe experience (preferred). */
  experience: CustomerProposalExperience | null;
  onClose: () => void;
};

/**
 * Internal employee dialog wrapping the shared customer presentation.
 * Not sent, not shareable: no link, token, email, or delivery state is created.
 */
export function ProposalCustomerPreview({
  open,
  loading,
  error,
  experience,
  onClose,
}: ProposalCustomerPreviewProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) {
      return;
    }
    if (open) {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      className="fixed top-1/2 left-1/2 m-0 max-h-[min(92vh,100%)] w-[min(48rem,calc(100%-1.5rem))] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl border border-border bg-surface p-0 text-foreground shadow-xl backdrop:bg-foreground/45"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
      data-proposal-customer-preview
    >
      <div className="px-5 py-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id={titleId} className="text-lg font-semibold tracking-tight">
              Customer view preview
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Internal only. Not sent to the customer and no link is created.
            </p>
          </div>
          <Button size="sm" variant="ghost" onClick={onClose}>
            Close
          </Button>
        </div>

        {loading ? (
          <p className="mt-6 text-sm text-muted-foreground">Loading preview…</p>
        ) : error ? (
          <p className="mt-6 text-sm text-destructive">{error}</p>
        ) : experience ? (
          <div className="mt-4">
            <CustomerProposalExperienceView experience={experience} layout="dialog" />
          </div>
        ) : null}
      </div>
    </dialog>
  );
}
