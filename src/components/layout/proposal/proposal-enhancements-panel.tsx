"use client";

import { Button } from "@/components/ui/button";
import { formatMoneyFromCents } from "@/lib/event-planner/money";
import type { ProposalEnhancementView, ProposalRevisionView } from "@/modules/proposals/workspace-model";

/**
 * Optional enhancements on a draft revision. Customers may add these during checkout; they never
 * change the base proposal totals. Prices are frozen into the approval snapshot.
 */
export function ProposalEnhancementsPanel({
  revision,
  editable,
  busy,
  onAdd,
  onRemove,
}: {
  revision: ProposalRevisionView;
  editable: boolean;
  busy: boolean;
  onAdd: () => void;
  onRemove: (enhancement: ProposalEnhancementView) => Promise<boolean>;
}) {
  const items = revision.enhancements;
  return (
    <section className="space-y-2" aria-label="Optional enhancements" data-proposal-enhancements>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-foreground">Optional enhancements</h3>
        {editable ? (
          <Button size="sm" variant="secondary" disabled={busy} onClick={onAdd}>
            Add enhancement
          </Button>
        ) : null}
      </div>
      {items.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          None. Customers can only choose enhancements you add here.
        </p>
      ) : (
        <ul className="divide-y divide-border-subtle text-sm">
          {items.map((item) => (
            <li key={item.id} className="flex items-center justify-between gap-2 py-1.5" data-proposal-enhancement={item.id}>
              <span>
                <span className="font-medium">{item.name}</span>
                <span className="text-muted-foreground">
                  {" "}
                  · {formatMoneyFromCents(item.unitPriceCents, revision.currency)}
                  {item.unitLabel ? ` ${item.unitLabel}` : ""} · customer max qty {item.maxQuantity}
                </span>
              </span>
              {editable ? (
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => void onRemove(item)}>
                  Remove
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
