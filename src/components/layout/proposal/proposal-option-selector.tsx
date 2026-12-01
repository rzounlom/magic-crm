"use client";

import { formatMoneyFromCents } from "@/lib/event-planner/money";
import { cn } from "@/lib/ui/cn";
import type { ProposalOptionView } from "@/modules/proposals/workspace-model";

type ProposalOptionSelectorProps = {
  options: ProposalOptionView[];
  selectedOptionId: string | null;
  onSelect: (optionId: string) => void;
  onAdd: () => void;
  addDisabled?: boolean;
};

/** Horizontal list of proposal alternatives. Labels are free text, not fixed tiers. */
export function ProposalOptionSelector({
  options,
  selectedOptionId,
  onSelect,
  onAdd,
  addDisabled = false,
}: ProposalOptionSelectorProps) {
  return (
    <div
      role="group"
      aria-label="Proposal alternatives"
      className="flex items-stretch gap-2 overflow-x-auto pb-1"
      data-proposal-option-selector
    >
      {options.map((option) => {
        const selected = option.id === selectedOptionId;
        const revision = option.revision;
        return (
          <button
            key={option.id}
            type="button"
            aria-pressed={selected}
            onClick={() => onSelect(option.id)}
            className={cn(
              "flex min-w-40 max-w-64 shrink-0 cursor-pointer flex-col items-start rounded-[var(--radius-control)] border px-3 py-2 text-left transition",
              "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]",
              selected
                ? "border-primary bg-primary/5 shadow-sm"
                : "border-border bg-surface hover:border-primary/40",
            )}
          >
            <span className="flex w-full items-center gap-2">
              <span className="truncate text-sm font-semibold text-foreground">{option.title}</span>
              {option.isRecommended ? (
                <span className="shrink-0 rounded-full bg-success/15 px-1.5 py-0.5 text-[length:var(--text-caption)] font-semibold text-success">
                  Recommended
                </span>
              ) : null}
            </span>
            <span className="mt-0.5 text-xs text-muted-foreground">
              {revision
                ? `${formatMoneyFromCents(revision.totalCents, revision.currency)} · ${revision.lines.length} ${
                    revision.lines.length === 1 ? "line" : "lines"
                  }`
                : "No draft"}
            </span>
          </button>
        );
      })}
      <button
        type="button"
        onClick={onAdd}
        disabled={addDisabled}
        className={cn(
          "inline-flex min-w-32 shrink-0 cursor-pointer items-center justify-center rounded-[var(--radius-control)] border border-dashed border-border px-3 py-2 text-sm font-semibold text-muted-foreground transition",
          "hover:border-primary/40 hover:text-foreground disabled:cursor-not-allowed disabled:opacity-60",
          "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]",
        )}
      >
        + New alternative
      </button>
    </div>
  );
}
