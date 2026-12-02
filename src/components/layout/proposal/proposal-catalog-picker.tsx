"use client";

import { unstable_rethrow } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { formatMoneyFromCents } from "@/lib/event-planner/money";
import type {
  ProposalCatalogCategoryView,
  ProposalCatalogProductView,
} from "@/modules/proposals/workspace-model";
import { searchProposalCatalogAction } from "@/server/actions/proposals";

type ProposalCatalogPickerProps = {
  open: boolean;
  onClose: () => void;
  proposalSetId: string;
  currency: string;
  /** Disable adding while another mutation runs or when the revision cannot take catalog lines. */
  disabled: boolean;
  disabledReason?: string | null;
  /** In enhancement mode the number input is the customer's maximum quantity, not a line quantity. */
  mode?: "line" | "enhancement";
  onAdd: (product: ProposalCatalogProductView, quantity: number) => Promise<boolean>;
};

const SEARCH_DEBOUNCE_MS = 250;

type PickerState = {
  loading: boolean;
  error: string | null;
  products: ProposalCatalogProductView[];
  categories: ProposalCatalogCategoryView[];
};

const INITIAL_STATE: PickerState = { loading: true, error: null, products: [], categories: [] };

/** Searchable catalog drawer. Catalog reads go through a typed server action; the server prices lines on add. */
export function ProposalCatalogPicker({
  open,
  onClose,
  proposalSetId,
  currency,
  disabled,
  disabledReason,
  mode = "line",
  onAdd,
}: ProposalCatalogPickerProps) {
  const enhancementMode = mode === "enhancement";
  const dialogRef = useRef<HTMLDialogElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const requestId = useRef(0);
  const titleId = useId();
  const [search, setSearch] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [state, setState] = useState<PickerState>(INITIAL_STATE);
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const [addingId, setAddingId] = useState<string | null>(null);

  const load = useCallback(
    async (nextSearch: string, nextCategoryId: string) => {
      const current = ++requestId.current;
      try {
        const result = await searchProposalCatalogAction({
          proposalSetId,
          search: nextSearch,
          categoryId: nextCategoryId || undefined,
        });
        if (current !== requestId.current) {
          return;
        }
        setState((previous) =>
          result.ok
            ? { loading: false, error: null, products: result.products, categories: result.categories }
            : { ...previous, loading: false, error: result.message, products: [] },
        );
      } catch (error) {
        unstable_rethrow(error);
        if (current === requestId.current) {
          setState((previous) => ({
            ...previous,
            loading: false,
            error: "Unable to load the catalog. Try again.",
          }));
        }
      }
    },
    [proposalSetId],
  );

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) {
      return;
    }
    if (open) {
      if (!dialog.open) {
        dialog.showModal();
      }
      searchRef.current?.focus();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  // Debounced fetch on open / filter change. Results are applied asynchronously after the await.
  useEffect(() => {
    if (!open) {
      return;
    }
    const timer = window.setTimeout(() => {
      void load(search, categoryId);
    }, SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [open, search, categoryId, load]);

  async function handleAdd(product: ProposalCatalogProductView) {
    const quantity = Number(quantities[product.id] ?? "1");
    if (!Number.isInteger(quantity) || quantity < 1) {
      return;
    }
    setAddingId(product.id);
    try {
      const saved = await onAdd(product, quantity);
      if (saved) {
        onClose();
      }
    } finally {
      setAddingId(null);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      className="fixed top-0 right-0 left-auto m-0 h-dvh max-h-none w-[min(30rem,100%)] overflow-hidden border-l border-border bg-surface p-0 text-foreground shadow-xl backdrop:bg-foreground/45"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
      data-proposal-catalog-picker
    >
      <div className="flex h-full flex-col">
        <header className="flex items-start justify-between gap-3 border-b border-border-subtle px-4 py-3">
          <div className="min-w-0">
            <h2 id={titleId} className="text-base font-semibold tracking-tight">
              {enhancementMode ? "Add optional enhancement" : "Add from catalog"}
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {enhancementMode
                ? "Set the most a customer may add at checkout (Max qty). Base totals do not change."
                : "Prices are resolved by the server when you add a line. Rates below are references."}
            </p>
          </div>
          <Button size="sm" variant="ghost" onClick={onClose} aria-label="Close catalog">
            Close
          </Button>
        </header>

        <div className="space-y-2 border-b border-border-subtle px-4 py-3">
          <label className="block text-xs font-semibold text-muted-foreground">
            Search
            <input
              ref={searchRef}
              type="search"
              value={search}
              onChange={(event) => {
                setState((previous) => ({ ...previous, loading: true }));
                setSearch(event.target.value);
              }}
              placeholder="Name or description"
              className="mt-1 block min-h-10 w-full rounded-[var(--radius-control)] border border-border bg-background px-3 py-2 text-sm font-normal text-foreground"
            />
          </label>
          <label className="block text-xs font-semibold text-muted-foreground">
            Category
            <select
              value={categoryId}
              onChange={(event) => {
                setState((previous) => ({ ...previous, loading: true }));
                setCategoryId(event.target.value);
              }}
              className="mt-1 block min-h-10 w-full rounded-[var(--radius-control)] border border-border bg-background px-3 py-2 text-sm font-normal text-foreground"
            >
              <option value="">All categories</option>
              {state.categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
          </label>
          {disabledReason ? (
            <p className="rounded-[var(--radius-control)] border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-foreground">
              {disabledReason}
            </p>
          ) : null}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto" aria-live="polite" aria-busy={state.loading}>
          {state.error ? (
            <p className="px-4 py-6 text-sm text-destructive">{state.error}</p>
          ) : state.loading && state.products.length === 0 ? (
            <p className="px-4 py-6 text-sm text-muted-foreground">Loading catalog…</p>
          ) : state.products.length === 0 ? (
            <p className="px-4 py-6 text-sm text-muted-foreground">
              No catalog items match. Try a different search or category.
            </p>
          ) : (
            <ul className="divide-y divide-border-subtle">
              {state.products.map((product) => (
                <li key={product.id} className="flex items-start gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-foreground">{product.name}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {product.categoryName} · {product.kind.replaceAll("_", " ").toLowerCase()}
                      {product.durationMinutes ? ` · ${product.durationMinutes} min` : ""}
                    </p>
                    {product.shortDescription ? (
                      <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                        {product.shortDescription}
                      </p>
                    ) : null}
                    <p className="mt-1 text-xs text-foreground/80">
                      {product.referenceCents != null
                        ? `Catalog rate ${formatMoneyFromCents(product.referenceCents, currency)}${
                            product.referenceUnit ? ` ${product.referenceUnit}` : ""
                          }`
                        : "Rate resolved when added"}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {enhancementMode ? (
                      <span className="text-xs font-semibold text-muted-foreground" aria-hidden>
                        Max qty
                      </span>
                    ) : null}
                    <input
                      type="number"
                      inputMode="numeric"
                      min={1}
                      step={1}
                      value={quantities[product.id] ?? "1"}
                      onChange={(event) =>
                        setQuantities((previous) => ({
                          ...previous,
                          [product.id]: event.target.value,
                        }))
                      }
                      aria-label={
                        enhancementMode
                          ? `Customer max quantity for ${product.name}`
                          : `Quantity for ${product.name}`
                      }
                      className="min-h-9 w-14 rounded-[var(--radius-control)] border border-border bg-background px-2 py-1 text-right text-sm tabular-nums"
                    />
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={disabled || addingId !== null}
                      loading={addingId === product.id}
                      loadingLabel="Adding…"
                      onClick={() => {
                        void handleAdd(product);
                      }}
                    >
                      Add
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </dialog>
  );
}
