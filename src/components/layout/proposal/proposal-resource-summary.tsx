import type { ProposalOpsSummaryView } from "@/modules/proposals/workspace-model";

type ProposalResourceSummaryProps = {
  summary: ProposalOpsSummaryView | null;
  loading: boolean;
};

/**
 * Compact, plain-language resource needs derived from catalog mappings.
 * Advisory only: it never reserves or holds anything.
 */
export function ProposalResourceSummary({ summary, loading }: ProposalResourceSummaryProps) {
  return (
    <section
      aria-label="Resources needed"
      className="rounded-[var(--radius-card)] border border-border bg-surface p-4 text-sm"
      data-proposal-resource-summary
    >
      <h4 className="text-xs font-semibold text-muted-foreground">Resources needed</h4>
      {!summary ? (
        <p className="mt-2 text-xs text-muted-foreground" aria-live="polite">
          {loading ? "Working out what this proposal needs…" : "Resource needs are not available yet."}
        </p>
      ) : (
        <>
          {summary.resources.lines.length === 0 && !summary.resources.incomplete ? (
            <p className="mt-2 text-xs text-muted-foreground">
              No finite resources are needed for these lines.
            </p>
          ) : (
            <ul className="mt-2 list-disc space-y-1 pl-4 text-foreground">
              {summary.resources.lines.map((line, index) => (
                <li key={`${line}-${index}`}>{line}</li>
              ))}
            </ul>
          )}
          {summary.resources.incomplete ? (
            <div
              role="note"
              className="mt-3 rounded-[var(--radius-control)] border border-warning/40 bg-warning/10 px-2.5 py-2 text-xs"
              data-proposal-resources-incomplete
            >
              <p className="font-semibold text-foreground">Not fully mapped</p>
              <p className="mt-0.5 text-muted-foreground">
                These lines have no resource mapping, so their needs are not checked:
              </p>
              <ul className="mt-1 list-disc pl-4">
                {summary.resources.unmappedLines.map((row) => (
                  <li key={row.lineId}>{row.name}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {summary.resources.needsInventoryConfiguration ? (
            <p className="mt-2 text-xs text-muted-foreground">
              Some resource types do not have configured inventory yet.
            </p>
          ) : null}
        </>
      )}
    </section>
  );
}
