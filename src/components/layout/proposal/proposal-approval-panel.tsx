"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import type {
  ProposalOpsSummaryView,
  ProposalRevisionView,
} from "@/modules/proposals/workspace-model";

type ProposalApprovalPanelProps = {
  revision: ProposalRevisionView;
  summary: ProposalOpsSummaryView | null;
  loading: boolean;
  error: string | null;
  /** Holds the approve-quotes permission and can manage inquiries. */
  canApprove: boolean;
  busy: boolean;
  onApprove: (acknowledgeAdvisoryResources: boolean) => Promise<boolean>;
  onRecalculate: () => Promise<boolean>;
  onRefresh: () => void;
};

/**
 * Internal approval checklist. Approving records sign-off and freezes a snapshot; it does not
 * send, hold, book, or collect anything.
 */
export function ProposalApprovalPanel({
  revision,
  summary,
  loading,
  error,
  canApprove,
  busy,
  onApprove,
  onRecalculate,
  onRefresh,
}: ProposalApprovalPanelProps) {
  const [acknowledged, setAcknowledged] = useState(false);
  const isDraft = revision.status === "DRAFT";
  const items = summary?.readiness.items ?? [];
  const resourcesBlocked = items.some((item) => item.key === "resources" && !item.ok);
  const effectiveBlockers = (summary?.readiness.blockers ?? []).filter(
    (item) => !(item.key === "resources" && acknowledged),
  );
  const taxNeedsRecalc = items.some(
    (item) => item.key === "tax" && !item.ok && summary?.tax.state !== "UNRESOLVED",
  );
  const ready = summary != null && effectiveBlockers.length === 0;

  return (
    <section
      aria-label="Internal approval"
      className="rounded-[var(--radius-card)] border border-border bg-surface p-4 text-sm"
      data-proposal-approval-panel
    >
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-xs font-semibold text-muted-foreground">Internal approval</h4>
        {isDraft ? (
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="cursor-pointer text-xs text-muted-foreground underline disabled:cursor-not-allowed"
          >
            Refresh checklist
          </button>
        ) : null}
      </div>

      {!isDraft ? (
        <p className="mt-2 text-xs text-muted-foreground" data-proposal-approved>
          {revision.status === "APPROVED"
            ? `Approved internally${revision.approvedAt ? ` on ${new Date(revision.approvedAt).toLocaleString()}` : ""}. Not sent to the customer.`
            : `This revision is ${revision.status.toLowerCase()}.`}
        </p>
      ) : error ? (
        <p className="mt-2 text-xs text-destructive" role="alert">
          {error}
        </p>
      ) : !summary ? (
        <p className="mt-2 text-xs text-muted-foreground" aria-live="polite">
          {loading ? "Checking readiness…" : "Readiness is not available yet."}
        </p>
      ) : (
        <ul className="mt-2 space-y-1.5" data-proposal-readiness>
          {items.map((item) => {
            const ok = item.ok || (item.key === "resources" && acknowledged);
            return (
              <li key={item.key} className="flex items-start gap-2 text-xs" data-readiness-item={item.key} data-ok={ok}>
                <span aria-hidden className={ok ? "text-success" : "text-warning"}>
                  {ok ? "✓" : "!"}
                </span>
                <span>
                  <span className="font-semibold text-foreground">{item.label}</span>
                  <span className="sr-only">{ok ? " — ready." : " — needs attention."}</span>{" "}
                  <span className="text-muted-foreground">{item.detail}</span>
                </span>
              </li>
            );
          })}
        </ul>
      )}

      {isDraft && summary && resourcesBlocked ? (
        <label className="mt-3 flex items-start gap-2 text-xs text-foreground">
          <input
            type="checkbox"
            checked={acknowledged}
            onChange={(event) => setAcknowledged(event.target.checked)}
            className="mt-0.5"
          />
          <span>Treat unmapped resource needs as advisory for this approval.</span>
        </label>
      ) : null}

      {isDraft && taxNeedsRecalc ? (
        <div className="mt-3">
          <Button size="sm" variant="secondary" disabled={busy || !canApprove} onClick={() => void onRecalculate()}>
            Recalculate totals
          </Button>
        </div>
      ) : null}

      {isDraft ? (
        <div className="mt-3">
          {canApprove ? (
            <>
              <Button
                size="sm"
                variant="primary"
                disabled={busy || !ready}
                onClick={() => void onApprove(acknowledged)}
              >
                Approve internally
              </Button>
              <p className="mt-1.5 text-[length:var(--text-caption)] text-muted-foreground">
                Records sign-off only. Nothing is sent, held, booked, or charged.
              </p>
            </>
          ) : (
            <p className="text-xs text-muted-foreground">
              Internal approval needs the approve quotes permission.
            </p>
          )}
        </div>
      ) : null}
    </section>
  );
}
