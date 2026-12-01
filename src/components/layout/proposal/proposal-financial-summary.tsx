import { PriceBreakdown } from "@/components/ui/price-breakdown";
import { formatMoneyFromCents, perPersonCents } from "@/lib/event-planner/money";
import {
  revisionBalanceCents,
  taxDisplay,
  type ProposalRevisionView,
} from "@/modules/proposals/workspace-model";

type ProposalFinancialSummaryProps = {
  revision: ProposalRevisionView | null;
  optionTitle?: string;
};

/**
 * Sticky internal summary. All amounts are authoritative server values stored on the revision and
 * are never computed in the browser. Tax that is unresolved or disabled is described in words and
 * is never shown as a verified $0.
 */
export function ProposalFinancialSummary({ revision, optionTitle }: ProposalFinancialSummaryProps) {
  if (!revision) {
    return (
      <aside
        aria-label="Proposal financial summary"
        className="rounded-[var(--radius-card)] border border-border bg-surface p-4 text-sm text-muted-foreground lg:sticky lg:top-4"
      >
        Select an alternative to see its totals.
      </aside>
    );
  }

  const currency = revision.currency;
  const hasLines = revision.lines.length > 0;
  const guestCount = revision.guestCount;
  const balance = revisionBalanceCents(revision);
  const tax = taxDisplay(revision);

  return (
    <aside
      aria-label="Proposal financial summary"
      className="rounded-[var(--radius-card)] border border-border bg-surface p-4 lg:sticky lg:top-4"
      data-proposal-financial-summary
    >
      {optionTitle ? (
        <p className="mb-2 truncate text-xs font-semibold text-muted-foreground">{optionTitle}</p>
      ) : null}
      <PriceBreakdown
        density="compact"
        currency={currency}
        totalCents={revision.totalCents}
        pricingComplete={hasLines}
        guestCount={guestCount}
        perPersonCents={guestCount ? perPersonCents(revision.totalCents, guestCount) : null}
      />
      <dl className="mt-3 space-y-1.5 border-t border-border-subtle pt-3 text-sm">
        <SummaryRow label="Subtotal" value={formatMoneyFromCents(revision.subtotalCents, currency)} />
        <SummaryRow
          label="Tax"
          value={
            tax.kind === "amount" ? formatMoneyFromCents(revision.taxCents, currency) : tax.value
          }
        />
        <SummaryRow
          label={
            revision.depositPercentSnapshot != null
              ? `Deposit (${revision.depositPercentSnapshot}%)`
              : "Deposit"
          }
          value={
            revision.depositPreviewCents != null
              ? formatMoneyFromCents(revision.depositPreviewCents, currency)
              : "—"
          }
        />
        <SummaryRow
          label="Balance after deposit"
          value={balance != null ? formatMoneyFromCents(balance, currency) : "—"}
        />
      </dl>
      {tax.kind === "text" ? (
        <p
          role="note"
          className={`mt-2 text-xs ${revision.taxPricingIncomplete ? "font-semibold text-warning" : "text-muted-foreground"}`}
          data-proposal-tax-note
        >
          {tax.note}
        </p>
      ) : null}
      <p className="mt-3 text-xs text-muted-foreground">
        Revision {revision.revisionNumber} ({revision.status.toLowerCase()}). Deposit uses the percentage saved on this revision. Preview only —
        no payment or invoice is created.
      </p>
    </aside>
  );
}

function SummaryRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="tabular-nums text-foreground">{value}</dd>
    </div>
  );
}
