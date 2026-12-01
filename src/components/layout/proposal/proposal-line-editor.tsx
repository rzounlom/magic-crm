"use client";

import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useId, useRef, useState } from "react";

import { SecurityActionForm } from "@/components/layout/security-action-form";
import { Button } from "@/components/ui/button";
import { PendingSubmitButton } from "@/components/ui/pending-submit-button";
import { centsToDollarInputValue, formatMoneyFromCents } from "@/lib/event-planner/money";
import { cn } from "@/lib/ui/cn";
import type { ProposalLineView, ProposalRevisionView } from "@/modules/proposals/workspace-model";
import { overrideProposalLinePriceAction } from "@/server/actions/proposals";
import { PROPOSAL_PRICING_SOURCES } from "@/types/proposal";
import type { SecurityActionResult } from "@/types/security-action";

type ProposalLineEditorProps = {
  inquiryId: string;
  revision: ProposalRevisionView;
  /** False for approved/sent/superseded revisions, or while another mutation is running. */
  editable: boolean;
  busy: boolean;
  canOverridePrice: boolean;
  onReorder: (orderedLineIds: string[]) => Promise<boolean>;
  onUpdateQuantity: (
    line: ProposalLineView,
    quantity: number,
    durationMinutes: number | null,
  ) => Promise<boolean>;
  onRemove: (line: ProposalLineView) => Promise<boolean>;
  onOverrideResult: (result: SecurityActionResult) => void;
};

function orderedByIds(lines: ProposalLineView[], ids: string[] | null): ProposalLineView[] {
  if (!ids) {
    return lines;
  }
  const byId = new Map(lines.map((line) => [line.id, line]));
  const ordered = ids.flatMap((id) => {
    const line = byId.get(id);
    return line ? [line] : [];
  });
  return ordered.length === lines.length ? ordered : lines;
}

export function ProposalLineEditor({
  inquiryId,
  revision,
  editable,
  busy,
  canOverridePrice,
  onReorder,
  onUpdateQuantity,
  onRemove,
  onOverrideResult,
}: ProposalLineEditorProps) {
  const dndId = useId();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  // Local order only lives until the server version changes (a successful reorder bumps it).
  const serverKey = `${revision.id}:${revision.version}`;
  const [local, setLocal] = useState<{ key: string; ids: string[] } | null>(null);
  const [overrideLineId, setOverrideLineId] = useState<string | null>(null);

  const lines = orderedByIds(revision.lines, local && local.key === serverKey ? local.ids : null);
  const locked = !editable || busy;

  async function commitOrder(next: string[]) {
    setLocal({ key: serverKey, ids: next });
    const saved = await onReorder(next);
    if (!saved) {
      setLocal(null);
    }
  }

  async function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) {
      return;
    }
    const ids = lines.map((line) => line.id);
    const from = ids.indexOf(String(active.id));
    const to = ids.indexOf(String(over.id));
    if (from < 0 || to < 0) {
      return;
    }
    await commitOrder(arrayMove(ids, from, to));
  }

  async function moveLine(lineId: string, direction: -1 | 1) {
    const ids = lines.map((line) => line.id);
    const from = ids.indexOf(lineId);
    const to = from + direction;
    if (from < 0 || to < 0 || to >= ids.length) {
      return;
    }
    await commitOrder(arrayMove(ids, from, to));
  }

  if (lines.length === 0) {
    return (
      <p className="rounded-[var(--radius-control)] border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
        No lines yet. Add items from the catalog to build this alternative.
      </p>
    );
  }

  return (
    <div data-proposal-line-editor>
      <div className="hidden items-center gap-3 px-2 pb-1 text-[length:var(--text-caption)] font-semibold text-muted-foreground sm:flex">
        <span className="w-6" aria-hidden />
        <span className="min-w-0 flex-1">Item</span>
        <span className="w-16 text-right">Qty</span>
        <span className="w-20 text-right">Minutes</span>
        <span className="w-24 text-right">Unit price</span>
        <span className="w-24 text-right">Total</span>
        <span className="w-28" aria-hidden />
      </div>
      <DndContext
        id={dndId}
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={(event) => {
          void handleDragEnd(event);
        }}
      >
        <SortableContext items={lines.map((line) => line.id)} strategy={verticalListSortingStrategy}>
          <ul className="divide-y divide-border-subtle rounded-[var(--radius-control)] border border-border-subtle">
            {lines.map((line, index) => (
              <SortableLine
                key={line.id}
                line={line}
                currency={revision.currency}
                inquiryId={inquiryId}
                revisionVersion={revision.version}
                locked={locked}
                canOverridePrice={canOverridePrice}
                canMoveUp={index > 0}
                canMoveDown={index < lines.length - 1}
                overrideOpen={overrideLineId === line.id}
                onToggleOverride={() =>
                  setOverrideLineId((current) => (current === line.id ? null : line.id))
                }
                onMove={(direction) => moveLine(line.id, direction)}
                onUpdateQuantity={onUpdateQuantity}
                onRemove={onRemove}
                onOverrideResult={(result) => {
                  onOverrideResult(result);
                  if (result.ok) {
                    setOverrideLineId(null);
                  }
                }}
              />
            ))}
          </ul>
        </SortableContext>
      </DndContext>
      {!canOverridePrice ? (
        <p className="mt-2 text-xs text-muted-foreground">
          Catalog prices are locked for your role. Changing a price needs the price-override
          permission; custom items need administrator authorization.
        </p>
      ) : null}
    </div>
  );
}

type SortableLineProps = {
  line: ProposalLineView;
  currency: string;
  inquiryId: string;
  revisionVersion: number;
  locked: boolean;
  canOverridePrice: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  overrideOpen: boolean;
  onToggleOverride: () => void;
  onMove: (direction: -1 | 1) => void;
  onUpdateQuantity: ProposalLineEditorProps["onUpdateQuantity"];
  onRemove: ProposalLineEditorProps["onRemove"];
  onOverrideResult: (result: SecurityActionResult) => void;
};

function SortableLine({
  line,
  currency,
  inquiryId,
  revisionVersion,
  locked,
  canOverridePrice,
  canMoveUp,
  canMoveDown,
  overrideOpen,
  onToggleOverride,
  onMove,
  onUpdateQuantity,
  onRemove,
  onOverrideResult,
}: SortableLineProps) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } =
    useSortable({ id: line.id, disabled: locked });
  const qtyRef = useRef<HTMLInputElement>(null);
  const durationRef = useRef<HTMLInputElement>(null);

  const isCustom = line.origin === "ADHOC";
  const isOverride = line.pricingSource === PROPOSAL_PRICING_SOURCES.OVERRIDE;

  function commitQuantity() {
    const quantityInput = qtyRef.current;
    if (!quantityInput) {
      return;
    }
    const quantity = Number(quantityInput.value);
    const durationRaw = durationRef.current?.value.trim() ?? "";
    const duration = durationRaw ? Number(durationRaw) : null;
    const quantityValid = Number.isInteger(quantity) && quantity >= 1;
    const durationValid = duration == null || (Number.isInteger(duration) && duration >= 1);
    if (!quantityValid || !durationValid) {
      quantityInput.value = String(line.quantity);
      if (durationRef.current) {
        durationRef.current.value = line.durationMinutes != null ? String(line.durationMinutes) : "";
      }
      return;
    }
    if (quantity === line.quantity && (duration ?? null) === (line.durationMinutes ?? null)) {
      return;
    }
    void onUpdateQuantity(line, quantity, duration);
  }

  const inputClass =
    "min-h-9 w-full rounded-[var(--radius-control)] border border-border bg-background px-2 py-1 text-right text-sm tabular-nums disabled:bg-muted/40 disabled:text-muted-foreground";

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn("bg-surface", isDragging && "relative z-10 shadow-md")}
      data-proposal-line
      data-line-origin={isCustom ? "custom" : "catalog"}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-2 py-2 sm:flex-nowrap">
        <button
          type="button"
          ref={setActivatorNodeRef}
          {...attributes}
          {...listeners}
          disabled={locked}
          aria-label={`Reorder ${line.name}`}
          className="inline-flex size-6 shrink-0 cursor-grab touch-none items-center justify-center rounded text-muted-foreground hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)] disabled:cursor-not-allowed disabled:opacity-40"
        >
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden fill="currentColor">
            <circle cx="5" cy="3" r="1.3" />
            <circle cx="11" cy="3" r="1.3" />
            <circle cx="5" cy="8" r="1.3" />
            <circle cx="11" cy="8" r="1.3" />
            <circle cx="5" cy="13" r="1.3" />
            <circle cx="11" cy="13" r="1.3" />
          </svg>
        </button>

        <div className="min-w-0 flex-1 basis-40">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm font-semibold text-foreground">
            <span className="truncate">{line.name}</span>
            {isCustom ? (
              <span className="rounded-full bg-warning/15 px-1.5 py-0.5 text-[length:var(--text-caption)] font-semibold text-warning">
                Custom
              </span>
            ) : (
              <span className="rounded-full bg-muted px-1.5 py-0.5 text-[length:var(--text-caption)] font-semibold text-muted-foreground">
                Catalog
              </span>
            )}
            {isOverride ? (
              <span className="rounded-full bg-info/15 px-1.5 py-0.5 text-[length:var(--text-caption)] font-semibold text-info">
                Price override
              </span>
            ) : null}
          </p>
          {line.adhocReason || line.overrideReason ? (
            <p className="mt-0.5 truncate text-xs text-muted-foreground">
              Reason: {line.adhocReason ?? line.overrideReason}
            </p>
          ) : line.description ? (
            <p className="mt-0.5 truncate text-xs text-muted-foreground">{line.description}</p>
          ) : null}
        </div>

        <div className="w-16">
          {isCustom ? (
            <p className="text-right text-sm tabular-nums">{line.quantity}</p>
          ) : (
            <input
              ref={qtyRef}
              type="number"
              inputMode="numeric"
              min={1}
              step={1}
              defaultValue={line.quantity}
              key={`qty:${line.id}:${revisionVersion}:${line.quantity}`}
              disabled={locked}
              aria-label={`Quantity for ${line.name}`}
              className={inputClass}
              onBlur={commitQuantity}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  event.currentTarget.blur();
                }
              }}
            />
          )}
        </div>
        <div className="w-20">
          {!isCustom && line.durationMinutes != null ? (
            <input
              ref={durationRef}
              type="number"
              inputMode="numeric"
              min={1}
              step={1}
              defaultValue={line.durationMinutes}
              key={`dur:${line.id}:${revisionVersion}:${line.durationMinutes}`}
              disabled={locked}
              aria-label={`Duration in minutes for ${line.name}`}
              className={inputClass}
              onBlur={commitQuantity}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  event.currentTarget.blur();
                }
              }}
            />
          ) : (
            <p className="text-right text-sm text-muted-foreground tabular-nums">
              {line.durationMinutes ?? "—"}
            </p>
          )}
        </div>

        <p
          className="flex w-24 items-center justify-end gap-1 text-right text-sm tabular-nums"
          title={
            isCustom
              ? "Custom item price (administrator authorized)"
              : canOverridePrice
                ? "Catalog price. Use Override to change it with a reason."
                : "Catalog price is locked. Price overrides need extra permission."
          }
        >
          {!isCustom && !canOverridePrice ? (
            <svg viewBox="0 0 16 16" width="12" height="12" aria-label="Price locked" role="img" fill="currentColor" className="text-muted-foreground">
              <path d="M8 1a3 3 0 0 0-3 3v2H4a1 1 0 0 0-1 1v7a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V7a1 1 0 0 0-1-1h-1V4a3 3 0 0 0-3-3Zm-1.5 3a1.5 1.5 0 0 1 3 0v2h-3V4Z" />
            </svg>
          ) : null}
          {formatMoneyFromCents(line.unitPriceCents, currency)}
        </p>
        <p className="w-24 text-right text-sm font-semibold tabular-nums">
          {formatMoneyFromCents(line.extendedCents, currency)}
        </p>

        <div className="flex w-36 shrink-0 justify-end gap-1">
          <Button
            size="sm"
            variant="ghost"
            disabled={locked || !canMoveUp}
            onClick={() => {
              void onMove(-1);
            }}
            aria-label={`Move ${line.name} up`}
            className="min-h-8 px-1.5"
          >
            Up
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={locked || !canMoveDown}
            onClick={() => {
              void onMove(1);
            }}
            aria-label={`Move ${line.name} down`}
            className="min-h-8 px-1.5"
          >
            Down
          </Button>
          {!isCustom && canOverridePrice ? (
            <Button
              size="sm"
              variant="ghost"
              disabled={locked}
              aria-expanded={overrideOpen}
              onClick={onToggleOverride}
              className="min-h-8 px-2"
            >
              Override
            </Button>
          ) : null}
          <Button
            size="sm"
            variant="ghost"
            disabled={locked}
            onClick={() => {
              void onRemove(line);
            }}
            aria-label={`Remove ${line.name}`}
            className="min-h-8 px-2 text-destructive"
          >
            Remove
          </Button>
        </div>
      </div>

      {overrideOpen && canOverridePrice && !isCustom ? (
        <div className="border-t border-border-subtle bg-muted/30 px-3 py-3">
          <SecurityActionForm
            action={overrideProposalLinePriceAction}
            onResult={onOverrideResult}
            className="flex flex-wrap items-end gap-3"
            notice={{
              successTitle: "Price override saved",
              errorTitle: "Unable to override price",
            }}
          >
            <input type="hidden" name="inquiryId" value={inquiryId} />
            <input type="hidden" name="lineItemId" value={line.id} />
            <input type="hidden" name="expectedVersion" value={revisionVersion} />
            <label className="block text-xs text-muted-foreground">
              New unit price ($)
              <input
                name="unitPriceDollars"
                inputMode="decimal"
                required
                defaultValue={centsToDollarInputValue(line.unitPriceCents)}
                className="mt-1 block min-h-9 w-28 rounded-[var(--radius-control)] border border-border bg-background px-2 py-1 text-sm tabular-nums text-foreground"
              />
            </label>
            <label className="block min-w-48 flex-1 text-xs text-muted-foreground">
              Reason (audited)
              <input
                name="reason"
                required
                maxLength={500}
                className="mt-1 block min-h-9 w-full rounded-[var(--radius-control)] border border-border bg-background px-2 py-1 text-sm text-foreground"
              />
            </label>
            <PendingSubmitButton
              pendingLabel="Saving…"
              variant="primary"
              size="sm"
            >
              Save override
            </PendingSubmitButton>
            <Button size="sm" variant="ghost" onClick={onToggleOverride}>
              Cancel
            </Button>
          </SecurityActionForm>
        </div>
      ) : null}
    </li>
  );
}
