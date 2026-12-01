"use client";

import { useId, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import {
  clockToItineraryOffset,
  formatItineraryDuration,
  itineraryClock,
  type ProposalItineraryEntryView,
  type ProposalLineView,
  type ProposalRevisionView,
} from "@/modules/proposals/workspace-model";
import { PROPOSAL_ITINERARY_KINDS, type ProposalItineraryKind } from "@/types/proposal";

export type ItineraryEntryDraft = {
  kind: ProposalItineraryKind;
  title: string;
  description: string;
  startOffsetMinutes: number;
  durationMinutes: number;
  proposalLineItemId: string;
  locationLabel: string;
  customerInstructions: string;
  internalNote: string;
};

type ProposalItineraryEditorProps = {
  revision: ProposalRevisionView;
  editable: boolean;
  busy: boolean;
  onAdd: (entry: ItineraryEntryDraft) => Promise<boolean>;
  onUpdate: (entryId: string, entry: ItineraryEntryDraft) => Promise<boolean>;
  onRemove: (entry: ProposalItineraryEntryView) => Promise<boolean>;
  onReorder: (orderedEntryIds: string[]) => Promise<boolean>;
};

const fieldClass =
  "mt-1 block w-full rounded-[var(--radius-control)] border border-border bg-background px-3 py-2 text-sm font-normal text-foreground";

function swap(ids: readonly string[], from: number, to: number): string[] {
  const next = [...ids];
  const [moved] = next.splice(from, 1);
  if (moved === undefined) {
    return [...ids];
  }
  next.splice(to, 0, moved);
  return next;
}

/**
 * Chronological event schedule. Independent of priced line order: moving an entry never changes
 * the proposal's lines or totals. Non-billable entries never create a financial line.
 */
export function ProposalItineraryEditor({
  revision,
  editable,
  busy,
  onAdd,
  onUpdate,
  onRemove,
  onReorder,
}: ProposalItineraryEditorProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const entries = revision.itinerary;
  const locked = !editable || busy;
  const lineById = new Map(revision.lines.map((line) => [line.id, line]));

  return (
    <details className="rounded-[var(--radius-control)] border border-border-subtle" data-proposal-itinerary>
      <summary className="cursor-pointer px-3 py-2 text-sm font-semibold text-foreground">
        Itinerary{entries.length > 0 ? ` (${entries.length})` : ""}
      </summary>
      <div className="space-y-3 border-t border-border-subtle px-3 py-3">
        <p className="text-xs text-muted-foreground">
          The schedule for the event. Reordering it does not change prices or the order of priced
          lines.{" "}
          {revision.startTime
            ? `Times are measured from the ${revision.startTime} start.`
            : "Add an event start time to see clock times."}
        </p>

        {entries.length === 0 ? (
          <p className="rounded-[var(--radius-control)] border border-dashed border-border px-3 py-4 text-center text-sm text-muted-foreground">
            No schedule yet.
          </p>
        ) : (
          <ol className="space-y-2" aria-label="Event itinerary">
            {entries.map((entry, index) => {
              const clock = itineraryClock(revision.startTime, entry.startOffsetMinutes);
              const linked = entry.proposalLineItemId ? lineById.get(entry.proposalLineItemId) : null;
              const ids = entries.map((row) => row.id);
              return (
                <li
                  key={entry.id}
                  className="rounded-[var(--radius-control)] border border-border-subtle bg-background p-2.5"
                  data-itinerary-entry={entry.id}
                  data-itinerary-kind={entry.kind}
                >
                  {editingId === entry.id ? (
                    <EntryForm
                      key={entry.id}
                      revision={revision}
                      initial={entry}
                      submitLabel="Save entry"
                      busy={busy}
                      onCancel={() => setEditingId(null)}
                      onSubmit={async (draft) => {
                        const saved = await onUpdate(entry.id, draft);
                        if (saved) {
                          setEditingId(null);
                        }
                        return saved;
                      }}
                    />
                  ) : (
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-foreground">
                          <span className="tabular-nums text-muted-foreground">
                            {clock ?? `+${entry.startOffsetMinutes} min`}
                          </span>{" "}
                          {entry.title}
                          {entry.kind === PROPOSAL_ITINERARY_KINDS.NON_BILLABLE ? (
                            <span className="ml-2 rounded-full bg-muted px-1.5 py-0.5 text-[length:var(--text-caption)] font-semibold text-muted-foreground">
                              Not billed
                            </span>
                          ) : null}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {formatItineraryDuration(entry.durationMinutes)}
                          {entry.locationLabel ? ` · ${entry.locationLabel}` : ""}
                          {linked ? ` · ${linked.name}` : ""}
                        </p>
                        {entry.customerInstructions ? (
                          <p className="mt-1 text-xs text-foreground/80">{entry.customerInstructions}</p>
                        ) : null}
                        {entry.internalNote ? (
                          <p className="mt-1 text-xs italic text-muted-foreground">
                            Internal: {entry.internalNote}
                          </p>
                        ) : null}
                      </div>
                      {editable ? (
                        <div className="flex flex-wrap gap-1">
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={locked || index === 0}
                            aria-label={`Move ${entry.title} earlier`}
                            onClick={() => void onReorder(swap(ids, index, index - 1))}
                          >
                            ↑
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={locked || index === entries.length - 1}
                            aria-label={`Move ${entry.title} later`}
                            onClick={() => void onReorder(swap(ids, index, index + 1))}
                          >
                            ↓
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={locked}
                            aria-label={`Edit ${entry.title}`}
                            onClick={() => setEditingId(entry.id)}
                          >
                            Edit
                          </Button>
                          <Button
                            size="sm"
                            variant="destructive"
                            disabled={locked}
                            aria-label={`Remove ${entry.title} from itinerary`}
                            onClick={() => void onRemove(entry)}
                          >
                            Remove
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        )}

        {editable ? (
          adding ? (
            <EntryForm
              revision={revision}
              initial={null}
              submitLabel="Add to itinerary"
              busy={busy}
              onCancel={() => setAdding(false)}
              onSubmit={async (draft) => {
                const saved = await onAdd(draft);
                if (saved) {
                  setAdding(false);
                }
                return saved;
              }}
            />
          ) : (
            <Button size="sm" variant="secondary" disabled={locked} onClick={() => setAdding(true)}>
              Add itinerary entry
            </Button>
          )
        ) : null}
      </div>
    </details>
  );
}

function EntryForm({
  revision,
  initial,
  submitLabel,
  busy,
  onSubmit,
  onCancel,
}: {
  revision: ProposalRevisionView;
  initial: ProposalItineraryEntryView | null;
  submitLabel: string;
  busy: boolean;
  onSubmit: (draft: ItineraryEntryDraft) => Promise<boolean>;
  onCancel: () => void;
}) {
  const formId = useId();
  const hasClock = revision.startTime != null && itineraryClock(revision.startTime, 0) != null;
  const [kind, setKind] = useState<ProposalItineraryKind>(initial?.kind ?? PROPOSAL_ITINERARY_KINDS.ACTIVITY);
  const [title, setTitle] = useState(initial?.title ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [clock, setClock] = useState(
    initial ? (itineraryClock(revision.startTime, initial.startOffsetMinutes) ?? "") : (revision.startTime ?? ""),
  );
  const [offset, setOffset] = useState(String(initial?.startOffsetMinutes ?? 0));
  const [duration, setDuration] = useState(String(initial?.durationMinutes ?? 30));
  const [lineId, setLineId] = useState(initial?.proposalLineItemId ?? "");
  const [locationLabel, setLocationLabel] = useState(initial?.locationLabel ?? "");
  const [customerInstructions, setCustomerInstructions] = useState(initial?.customerInstructions ?? "");
  const [internalNote, setInternalNote] = useState(initial?.internalNote ?? "");
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const durationMinutes = Number(duration);
    const startOffsetMinutes = hasClock
      ? clockToItineraryOffset(revision.startTime, clock)
      : Number(offset);
    if (startOffsetMinutes == null || !Number.isInteger(startOffsetMinutes)) {
      setError("Choose a valid start time.");
      return;
    }
    if (!Number.isInteger(durationMinutes) || durationMinutes < 1) {
      setError("Duration must be a positive number of minutes.");
      return;
    }
    setError(null);
    await onSubmit({
      kind,
      title: title.trim(),
      description: description.trim(),
      startOffsetMinutes,
      durationMinutes,
      proposalLineItemId: kind === PROPOSAL_ITINERARY_KINDS.ACTIVITY ? lineId : "",
      locationLabel: locationLabel.trim(),
      customerInstructions: customerInstructions.trim(),
      internalNote: internalNote.trim(),
    });
  }

  const linkable: ProposalLineView[] = revision.lines;

  return (
    <form
      onSubmit={(event) => void handleSubmit(event)}
      className="grid gap-3 sm:grid-cols-2"
      aria-label={initial ? `Edit ${initial.title}` : "Add itinerary entry"}
      data-itinerary-form
    >
      <label className="block text-xs font-semibold text-muted-foreground sm:col-span-2" htmlFor={`${formId}-title`}>
        Title
        <input
          id={`${formId}-title`}
          name="title"
          required
          maxLength={160}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          className={fieldClass}
        />
      </label>
      <label className="block text-xs font-semibold text-muted-foreground" htmlFor={`${formId}-kind`}>
        Type
        <select
          id={`${formId}-kind`}
          name="kind"
          value={kind}
          onChange={(event) => setKind(event.target.value as ProposalItineraryKind)}
          className={fieldClass}
        >
          <option value={PROPOSAL_ITINERARY_KINDS.ACTIVITY}>Activity</option>
          <option value={PROPOSAL_ITINERARY_KINDS.NON_BILLABLE}>Schedule only (not billed)</option>
        </select>
      </label>
      {kind === PROPOSAL_ITINERARY_KINDS.ACTIVITY ? (
        <label className="block text-xs font-semibold text-muted-foreground" htmlFor={`${formId}-line`}>
          Linked priced line (optional)
          <select
            id={`${formId}-line`}
            name="proposalLineItemId"
            value={lineId}
            onChange={(event) => setLineId(event.target.value)}
            className={fieldClass}
          >
            <option value="">None</option>
            {linkable.map((line) => (
              <option key={line.id} value={line.id}>
                {line.name}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <span aria-hidden className="hidden sm:block" />
      )}
      {hasClock ? (
        <label className="block text-xs font-semibold text-muted-foreground" htmlFor={`${formId}-start`}>
          Starts at
          <input
            id={`${formId}-start`}
            name="startClock"
            type="time"
            required
            value={clock}
            onChange={(event) => setClock(event.target.value)}
            className={fieldClass}
          />
        </label>
      ) : (
        <label className="block text-xs font-semibold text-muted-foreground" htmlFor={`${formId}-start`}>
          Minutes after event start
          <input
            id={`${formId}-start`}
            name="startOffsetMinutes"
            type="number"
            required
            step={1}
            min={-1440}
            value={offset}
            onChange={(event) => setOffset(event.target.value)}
            className={fieldClass}
          />
        </label>
      )}
      <label className="block text-xs font-semibold text-muted-foreground" htmlFor={`${formId}-duration`}>
        Duration (minutes)
        <input
          id={`${formId}-duration`}
          name="durationMinutes"
          type="number"
          required
          min={1}
          step={1}
          value={duration}
          onChange={(event) => setDuration(event.target.value)}
          className={fieldClass}
        />
      </label>
      <label className="block text-xs font-semibold text-muted-foreground" htmlFor={`${formId}-where`}>
        Where (optional)
        <input
          id={`${formId}-where`}
          name="locationLabel"
          maxLength={160}
          value={locationLabel}
          onChange={(event) => setLocationLabel(event.target.value)}
          className={fieldClass}
        />
      </label>
      <label className="block text-xs font-semibold text-muted-foreground sm:col-span-2" htmlFor={`${formId}-desc`}>
        Description for the customer (optional)
        <textarea
          id={`${formId}-desc`}
          name="description"
          rows={2}
          maxLength={2000}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          className={fieldClass}
        />
      </label>
      <label className="block text-xs font-semibold text-muted-foreground sm:col-span-2" htmlFor={`${formId}-instructions`}>
        Instructions for the customer (optional)
        <textarea
          id={`${formId}-instructions`}
          name="customerInstructions"
          rows={2}
          maxLength={2000}
          value={customerInstructions}
          onChange={(event) => setCustomerInstructions(event.target.value)}
          className={fieldClass}
        />
      </label>
      <label className="block text-xs font-semibold text-muted-foreground sm:col-span-2" htmlFor={`${formId}-note`}>
        Internal note (never shown to customers)
        <textarea
          id={`${formId}-note`}
          name="internalNote"
          rows={2}
          maxLength={2000}
          value={internalNote}
          onChange={(event) => setInternalNote(event.target.value)}
          className={fieldClass}
        />
      </label>
      {error ? (
        <p role="alert" className="text-xs text-destructive sm:col-span-2">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
        <Button type="submit" size="sm" variant="primary" disabled={busy || !title.trim()}>
          {submitLabel}
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
