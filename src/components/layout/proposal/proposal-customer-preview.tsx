"use client";

import { useEffect, useId, useRef } from "react";

import { Button } from "@/components/ui/button";
import { formatMoneyFromCents } from "@/lib/event-planner/money";
import { formatEventLocalDateTime } from "@/lib/inquiries/tenant-datetime";
import {
  formatItineraryDuration,
  type ProposalCustomerPreviewView,
} from "@/modules/proposals/workspace-model";

type ProposalCustomerPreviewProps = {
  open: boolean;
  loading: boolean;
  error: string | null;
  preview: ProposalCustomerPreviewView | null;
  onClose: () => void;
};

/**
 * Internal, read-only rendering of what a customer-facing proposal would show.
 * Not sent, not shareable: no link, token, email, or delivery state is created.
 */
export function ProposalCustomerPreview({
  open,
  loading,
  error,
  preview,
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
      className="fixed top-1/2 left-1/2 m-0 max-h-[min(90vh,100%)] w-[min(40rem,calc(100%-2rem))] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl border border-border bg-surface p-0 text-foreground shadow-xl backdrop:bg-foreground/45"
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
        ) : preview ? (
          <PreviewBody preview={preview} />
        ) : null}
      </div>
    </dialog>
  );
}

function PreviewBody({ preview }: { preview: ProposalCustomerPreviewView }) {
  const { currency } = preview;
  const when = formatEventLocalDateTime({
    date: preview.event.eventDate,
    time: preview.event.startTime,
  });
  return (
    <div className="mt-4">
      <p className="text-xs font-semibold text-muted-foreground">{preview.businessName}</p>
      <h3 className="mt-1 text-xl font-semibold tracking-tight">{preview.proposalTitle}</h3>
      <p className="mt-1 text-sm text-muted-foreground">
        {[
          preview.event.customerName,
          preview.event.eventType,
          when,
          preview.event.guestCount ? `${preview.event.guestCount} guests` : null,
        ]
          .filter(Boolean)
          .join(" · ")}
      </p>
      {preview.customerDescription ? (
        <p className="mt-3 whitespace-pre-wrap text-sm text-foreground/90">
          {preview.customerDescription}
        </p>
      ) : null}

      {preview.lineItems.length === 0 ? (
        <p className="mt-4 text-sm text-muted-foreground">This alternative has no lines yet.</p>
      ) : (
        <table className="mt-4 w-full text-sm">
          <thead>
            <tr className="border-b border-border-subtle text-left text-xs text-muted-foreground">
              <th className="py-1.5 pr-2 font-semibold">Item</th>
              <th className="px-2 py-1.5 text-right font-semibold">Qty</th>
              <th className="py-1.5 pl-2 text-right font-semibold">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border-subtle">
            {preview.lineItems.map((line, index) => (
              <tr key={`${line.name}-${index}`}>
                <td className="py-2 pr-2">
                  <p className="font-medium text-foreground">{line.name}</p>
                  {line.description ? (
                    <p className="text-xs text-muted-foreground">{line.description}</p>
                  ) : null}
                </td>
                <td className="px-2 py-2 text-right tabular-nums">{line.quantity}</td>
                <td className="py-2 pl-2 text-right tabular-nums">
                  {formatMoneyFromCents(line.extendedCents, currency)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {preview.itinerary.length > 0 ? (
        <section className="mt-4" aria-label="Event schedule" data-proposal-preview-itinerary>
          <h4 className="text-sm font-semibold text-foreground">Event schedule</h4>
          <ol className="mt-2 space-y-2">
            {preview.itinerary.map((entry, index) => (
              <li key={`${entry.title}-${index}`} className="text-sm">
                <p className="font-medium text-foreground">
                  {entry.startsAt ? (
                    <span className="tabular-nums text-muted-foreground">{entry.startsAt} </span>
                  ) : null}
                  {entry.title}
                </p>
                <p className="text-xs text-muted-foreground">
                  {formatItineraryDuration(entry.durationMinutes)}
                  {entry.locationLabel ? ` · ${entry.locationLabel}` : ""}
                </p>
                {entry.description ? (
                  <p className="text-xs text-foreground/80">{entry.description}</p>
                ) : null}
                {entry.customerInstructions ? (
                  <p className="text-xs text-foreground/80">{entry.customerInstructions}</p>
                ) : null}
              </li>
            ))}
          </ol>
        </section>
      ) : null}

      <dl className="mt-4 space-y-1 border-t border-border-subtle pt-3 text-sm">
        <PreviewRow label="Subtotal" value={formatMoneyFromCents(preview.subtotalCents, currency)} />
        <PreviewRow
          label="Tax"
          value={
            preview.taxPricingIncomplete
              ? "To be calculated"
              : formatMoneyFromCents(preview.taxCents, currency)
          }
        />
        <PreviewRow label="Total" value={formatMoneyFromCents(preview.totalCents, currency)} strong />
        {preview.depositPreviewCents != null ? (
          <PreviewRow
            label={
              preview.depositPercent != null
                ? `Estimated deposit (${preview.depositPercent}%)`
                : "Estimated deposit"
            }
            value={formatMoneyFromCents(preview.depositPreviewCents, currency)}
          />
        ) : null}
      </dl>
      <p className="mt-3 text-xs text-muted-foreground">
        Revision {preview.revisionNumber} ({preview.revisionStatus.toLowerCase()}). Payment is not
        collected.
      </p>
    </div>
  );
}

function PreviewRow({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={strong ? "font-semibold tabular-nums" : "tabular-nums"}>{value}</dd>
    </div>
  );
}
