"use client";

import { unstable_rethrow } from "next/navigation";
import { useEffect, useState } from "react";

import { ProposalApprovalPanel } from "@/components/layout/proposal/proposal-approval-panel";
import { ProposalAvailabilityPanel } from "@/components/layout/proposal/proposal-availability-panel";
import { ProposalCatalogPicker } from "@/components/layout/proposal/proposal-catalog-picker";
import { ProposalEnhancementsPanel } from "@/components/layout/proposal/proposal-enhancements-panel";
import { ProposalCustomItemForm } from "@/components/layout/proposal/proposal-custom-item-form";
import { ProposalCustomerPreview } from "@/components/layout/proposal/proposal-customer-preview";
import { ProposalDeliveryPanel } from "@/components/layout/proposal/proposal-delivery-panel";
import { ProposalFinancialSummary } from "@/components/layout/proposal/proposal-financial-summary";
import {
  ProposalItineraryEditor,
  type ItineraryEntryDraft,
} from "@/components/layout/proposal/proposal-itinerary-editor";
import { ProposalLineEditor } from "@/components/layout/proposal/proposal-line-editor";
import { ProposalOptionSelector } from "@/components/layout/proposal/proposal-option-selector";
import { ProposalResourceSummary } from "@/components/layout/proposal/proposal-resource-summary";
import {
  useProposalMutation,
  type ProposalSaveState,
} from "@/components/layout/proposal/use-proposal-mutation";
import { SecurityActionForm } from "@/components/layout/security-action-form";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { PendingSubmitButton } from "@/components/ui/pending-submit-button";
import type { CustomerProposalExperience } from "@/modules/proposals/customer-contract";
import {
  isRevisionEditable,
  isWpBaselineRevision,
  moveItem,
  type ProposalCatalogProductView,
  type ProposalInquiryContext,
  type ProposalItineraryEntryView,
  type ProposalEnhancementView,
  type ProposalLineView,
  type ProposalOpsSummaryView,
  type ProposalSetView,
} from "@/modules/proposals/workspace-model";
import {
  addCatalogLineItemAction,
  addOptionalEnhancementAction,
  removeOptionalEnhancementAction,
  addItineraryEntryAction,
  approveProposalRevisionAction,
  archiveProposalOptionAction,
  checkProposalAvailabilityAction,
  createProposalOptionAction,
  duplicateProposalOptionAction,
  getProposalCustomerExperienceAction,
  getProposalOpsSummaryAction,
  recalculateProposalTotalsAction,
  removeItineraryEntryAction,
  removeProposalLineAction,
  reorderItineraryEntriesAction,
  reorderProposalLinesAction,
  reorderProposalOptionsAction,
  setRecommendedProposalOptionAction,
  startProposalAction,
  updateCatalogLineQuantityAction,
  updateItineraryEntryAction,
  updateProposalOptionAction,
} from "@/server/actions/proposals";
import type { SecurityActionResult } from "@/types/security-action";

export type ProposalWorkspaceProps = {
  inquiry: ProposalInquiryContext;
  /** Loaded with `getProposalSet` only when a set already exists. Never auto-created. */
  initialSet: ProposalSetView | null;
  canManage: boolean;
  canManageCustomItems: boolean;
  canOverridePrice: boolean;
  /** Holds crm.quotes.approve. Internal approval only; never send, pay, or book. */
  canApprove?: boolean;
};

type OpsState = {
  key: string;
  summary: ProposalOpsSummaryView | null;
  error: string | null;
};

type PreviewState = {
  open: boolean;
  loading: boolean;
  error: string | null;
  experience: CustomerProposalExperience | null;
};

const CLOSED_PREVIEW: PreviewState = {
  open: false,
  loading: false,
  error: null,
  experience: null,
};

const fieldClass =
  "mt-1 block w-full rounded-[var(--radius-control)] border border-border bg-background px-3 py-2 text-sm font-normal text-foreground";

export function ProposalWorkspace({
  inquiry,
  initialSet,
  canManage,
  canManageCustomItems,
  canOverridePrice,
  canApprove = false,
}: ProposalWorkspaceProps) {
  const mutation = useProposalMutation();
  const { busy, run, reportResult } = mutation;
  const set = initialSet;
  const options = set?.options ?? [];

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectNewOnArrival, setSelectNewOnArrival] = useState(false);
  const [knownKey, setKnownKey] = useState(() => options.map((option) => option.id).join(","));
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerMode, setPickerMode] = useState<"line" | "enhancement">("line");
  const [newAlternativeOpen, setNewAlternativeOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [preview, setPreview] = useState<PreviewState>(CLOSED_PREVIEW);

  // When a create/duplicate lands, move selection to the option that did not exist before.
  const optionsKey = options.map((option) => option.id).join(",");
  if (optionsKey !== knownKey) {
    setKnownKey(optionsKey);
    if (selectNewOnArrival) {
      const known = new Set(knownKey.split(",").filter(Boolean));
      const arrived = options.find((option) => !known.has(option.id));
      if (arrived) {
        setSelectedId(arrived.id);
        setSelectNewOnArrival(false);
      }
    }
  }

  const selected =
    options.find((option) => option.id === selectedId) ??
    options.find((option) => option.isRecommended) ??
    options[0] ??
    null;
  const revision = selected?.revision ?? null;
  const draftEditable = isRevisionEditable(revision);
  const wpBaseline = isWpBaselineRevision(revision);
  const selectedIndex = selected ? options.findIndex((option) => option.id === selected.id) : -1;

  // Resource needs + approval readiness are derived server-side per revision version.
  const [opsNonce, setOpsNonce] = useState(0);
  const [ops, setOps] = useState<OpsState | null>(null);
  const opsRevisionId = revision?.id ?? null;
  const opsKey = revision ? `${revision.id}:${revision.version}:${opsNonce}` : null;
  useEffect(() => {
    if (!opsRevisionId || !opsKey) {
      return;
    }
    let cancelled = false;
    void getProposalOpsSummaryAction({ revisionId: opsRevisionId })
      .then((result) => {
        if (!cancelled) {
          setOps({
            key: opsKey,
            summary: result.ok ? result.summary : null,
            error: result.ok ? null : result.message,
          });
        }
      })
      .catch((error: unknown) => {
        unstable_rethrow(error);
        if (!cancelled) {
          setOps({ key: opsKey, summary: null, error: "Unable to load readiness. Try again." });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [opsRevisionId, opsKey]);
  const opsCurrent = ops && ops.key === opsKey ? ops : null;
  const opsLoading = opsKey != null && opsCurrent == null;

  if (!canManage) {
    return (
      <p className="text-sm text-muted-foreground">
        You do not have permission to build proposals on this inquiry.
      </p>
    );
  }

  async function addCatalogLine(product: ProposalCatalogProductView, quantity: number) {
    if (!revision) {
      return false;
    }
    return run(addCatalogLineItemAction, {
      inquiryId: inquiry.inquiryId,
      revisionId: revision.id,
      productId: product.id,
      quantity,
      expectedVersion: revision.version,
    });
  }

  async function addEnhancement(product: ProposalCatalogProductView, maxQuantity: number) {
    if (!revision) {
      return false;
    }
    return run(addOptionalEnhancementAction, {
      inquiryId: inquiry.inquiryId,
      revisionId: revision.id,
      productId: product.id,
      minQuantity: 0,
      maxQuantity,
      defaultQuantity: 0,
      expectedVersion: revision.version,
    });
  }

  async function removeEnhancement(enhancement: ProposalEnhancementView) {
    if (!revision) {
      return false;
    }
    return run(removeOptionalEnhancementAction, {
      inquiryId: inquiry.inquiryId,
      enhancementId: enhancement.id,
      expectedVersion: revision.version,
    });
  }

  async function updateQuantity(
    line: ProposalLineView,
    quantity: number,
    durationMinutes: number | null,
  ) {
    if (!revision) {
      return false;
    }
    return run(updateCatalogLineQuantityAction, {
      inquiryId: inquiry.inquiryId,
      lineItemId: line.id,
      quantity,
      durationMinutes,
      expectedVersion: revision.version,
    });
  }

  async function removeLine(line: ProposalLineView) {
    if (!revision) {
      return false;
    }
    return run(removeProposalLineAction, {
      inquiryId: inquiry.inquiryId,
      lineItemId: line.id,
      expectedVersion: revision.version,
    });
  }

  async function reorderLines(orderedLineIds: string[]) {
    if (!revision) {
      return false;
    }
    return run(reorderProposalLinesAction, {
      inquiryId: inquiry.inquiryId,
      revisionId: revision.id,
      orderedLineItemId: orderedLineIds,
      expectedVersion: revision.version,
    });
  }

  function itineraryFields(draft: ItineraryEntryDraft) {
    return {
      kind: draft.kind,
      title: draft.title,
      description: draft.description,
      startOffsetMinutes: draft.startOffsetMinutes,
      durationMinutes: draft.durationMinutes,
      proposalLineItemId: draft.proposalLineItemId,
      locationLabel: draft.locationLabel,
      customerInstructions: draft.customerInstructions,
      internalNote: draft.internalNote,
    };
  }

  async function addItineraryEntry(draft: ItineraryEntryDraft) {
    if (!revision) {
      return false;
    }
    return run(addItineraryEntryAction, {
      inquiryId: inquiry.inquiryId,
      revisionId: revision.id,
      expectedVersion: revision.version,
      ...itineraryFields(draft),
    });
  }

  async function updateItineraryEntry(entryId: string, draft: ItineraryEntryDraft) {
    if (!revision) {
      return false;
    }
    return run(updateItineraryEntryAction, {
      inquiryId: inquiry.inquiryId,
      entryId,
      expectedVersion: revision.version,
      ...itineraryFields(draft),
    });
  }

  async function removeItineraryEntry(entry: ProposalItineraryEntryView) {
    if (!revision) {
      return false;
    }
    return run(removeItineraryEntryAction, {
      inquiryId: inquiry.inquiryId,
      entryId: entry.id,
      expectedVersion: revision.version,
    });
  }

  async function reorderItinerary(orderedEntryIds: string[]) {
    if (!revision) {
      return false;
    }
    return run(reorderItineraryEntriesAction, {
      inquiryId: inquiry.inquiryId,
      revisionId: revision.id,
      orderedEntryId: orderedEntryIds,
      expectedVersion: revision.version,
    });
  }

  async function checkAvailability() {
    if (!revision) {
      return false;
    }
    return run(
      checkProposalAvailabilityAction,
      {
        inquiryId: inquiry.inquiryId,
        revisionId: revision.id,
        expectedVersion: revision.version,
      },
      { successToast: true },
    );
  }

  async function approveInternally(acknowledgeAdvisoryResources: boolean) {
    if (!revision) {
      return false;
    }
    return run(
      approveProposalRevisionAction,
      {
        inquiryId: inquiry.inquiryId,
        revisionId: revision.id,
        expectedVersion: revision.version,
        acknowledgeAdvisoryResources: acknowledgeAdvisoryResources ? "true" : "false",
      },
      { successToast: true },
    );
  }

  async function recalculateTotals() {
    if (!revision) {
      return false;
    }
    return run(
      recalculateProposalTotalsAction,
      {
        inquiryId: inquiry.inquiryId,
        revisionId: revision.id,
        expectedVersion: revision.version,
      },
      { successToast: true },
    );
  }

  async function moveSelectedOption(direction: -1 | 1) {
    if (!set || !selected) {
      return;
    }
    const ordered = moveItem(
      options.map((option) => option.id),
      selectedIndex,
      selectedIndex + direction,
    );
    await run(reorderProposalOptionsAction, {
      inquiryId: inquiry.inquiryId,
      proposalSetId: set.id,
      orderedOptionId: ordered,
    });
  }

  async function openPreview() {
    if (!selected || !set) {
      return;
    }
    setPreview({ open: true, loading: true, error: null, experience: null });
    try {
      const result = await getProposalCustomerExperienceAction({
        proposalSetId: set.id,
        selectedOptionId: selected.id,
        approvedOnly: false,
      });
      setPreview(
        result.ok
          ? { open: true, loading: false, error: null, experience: result.experience }
          : { open: true, loading: false, error: result.message, experience: null },
      );
    } catch (error) {
      unstable_rethrow(error);
      setPreview({
        open: true,
        loading: false,
        error: "Unable to load the preview. Try again.",
        experience: null,
      });
    }
  }

  function onCreateResult(result: SecurityActionResult) {
    reportResult(result);
    if (result.ok) {
      setSelectNewOnArrival(true);
      setNewAlternativeOpen(false);
    }
  }

  return (
    <div className="space-y-4" data-proposal-workspace>
      <div
        role="note"
        className="rounded-[var(--radius-control)] border border-info/30 bg-info/5 px-3 py-2 text-sm text-foreground"
      >
        <span className="font-semibold">Internal drafts only.</span>{" "}
        <span className="text-muted-foreground">
          Nothing here is booked, held, or charged. Internal approval only records sign-off, and
          customer delivery remains gated: approved alternatives can be prepared below, and test
          environments can capture a synthetic delivery that is never emailed.
        </span>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-foreground">Proposals</h2>
          <p className="text-xs text-muted-foreground">
            {[inquiry.eventDateLabel, inquiry.guestCount ? `${inquiry.guestCount} guests` : null]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
        <SaveIndicator state={mutation.state} busy={busy} onReload={mutation.reload} />
      </div>

      {mutation.state.kind === "conflict" ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-control)] border border-warning/40 bg-warning/10 px-3 py-2 text-sm"
        >
          <span>{mutation.state.message}</span>
          <Button size="sm" variant="secondary" onClick={mutation.reload} loading={busy}>
            Reload latest
          </Button>
        </div>
      ) : null}

      {options.length === 0 ? (
        <EmptyProposals
          inquiryId={inquiry.inquiryId}
          proposalSetId={set?.id ?? null}
          onResult={onCreateResult}
        />
      ) : (
        <>
          <ProposalOptionSelector
            options={options}
            selectedOptionId={selected?.id ?? null}
            onSelect={setSelectedId}
            onAdd={() => setNewAlternativeOpen((open) => !open)}
            addDisabled={busy}
          />

          {newAlternativeOpen && set ? (
            <SecurityActionForm
              action={createProposalOptionAction}
              onResult={onCreateResult}
              className="grid gap-3 rounded-[var(--radius-control)] border border-border-subtle bg-muted/30 p-3 sm:grid-cols-[1fr_2fr_auto] sm:items-end"
              notice={{ successTitle: "Alternative added", errorTitle: "Unable to add alternative" }}
            >
              <input type="hidden" name="inquiryId" value={inquiry.inquiryId} />
              <input type="hidden" name="proposalSetId" value={set.id} />
              <label className="block text-xs font-semibold text-muted-foreground">
                Title
                <input name="title" required maxLength={160} className={fieldClass} placeholder="e.g. Party package" />
              </label>
              <label className="block text-xs font-semibold text-muted-foreground">
                Customer description (optional)
                <input name="customerDescription" maxLength={4000} className={fieldClass} />
              </label>
              <PendingSubmitButton pendingLabel="Adding…" variant="primary" size="sm">
                Add alternative
              </PendingSubmitButton>
            </SecurityActionForm>
          ) : null}

          {selected && set ? (
            <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_17rem]">
              <section
                aria-label={`Edit ${selected.title}`}
                className="min-w-0 space-y-4 rounded-[var(--radius-card)] border border-border bg-surface p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="truncate text-sm font-semibold text-foreground">
                      {selected.title}
                      {selected.isRecommended ? (
                        <span className="ml-2 rounded-full bg-success/15 px-1.5 py-0.5 text-[length:var(--text-caption)] font-semibold text-success">
                          Recommended
                        </span>
                      ) : null}
                    </h3>
                    {revision && !draftEditable ? (
                      <p className="text-xs text-muted-foreground">
                        Revision {revision.revisionNumber} is {revision.status.toLowerCase()} and read-only.
                      </p>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap gap-1">
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy || selected.isRecommended}
                      onClick={() => {
                        void run(
                          setRecommendedProposalOptionAction,
                          {
                            inquiryId: inquiry.inquiryId,
                            proposalSetId: set.id,
                            proposalOptionId: selected.id,
                          },
                          { successToast: true },
                        );
                      }}
                    >
                      Mark recommended
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      onClick={() => {
                        setSelectNewOnArrival(true);
                        void run(
                          duplicateProposalOptionAction,
                          { inquiryId: inquiry.inquiryId, proposalOptionId: selected.id },
                          { successToast: true },
                        ).then((ok) => {
                          if (!ok) setSelectNewOnArrival(false);
                        });
                      }}
                    >
                      Duplicate
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy || selectedIndex <= 0}
                      aria-label="Move alternative earlier"
                      onClick={() => {
                        void moveSelectedOption(-1);
                      }}
                    >
                      ←
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy || selectedIndex < 0 || selectedIndex >= options.length - 1}
                      aria-label="Move alternative later"
                      onClick={() => {
                        void moveSelectedOption(1);
                      }}
                    >
                      →
                    </Button>
                    <Button size="sm" variant="secondary" onClick={() => void openPreview()}>
                      Preview customer view
                    </Button>
                    <a
                      href={`/proposal-preview/${inquiry.inquiryId}`}
                      className="inline-flex min-h-9 items-center rounded-[var(--radius-control)] border border-border bg-surface px-3 text-sm font-semibold text-foreground hover:border-primary/40"
                      data-proposal-full-experience-link
                    >
                      Full customer page
                    </a>
                    <Button
                      size="sm"
                      variant="destructive"
                      disabled={busy || !draftEditable}
                      onClick={() => setArchiveOpen(true)}
                    >
                      Archive
                    </Button>
                  </div>
                </div>

                <details className="rounded-[var(--radius-control)] border border-border-subtle">
                  <summary className="cursor-pointer px-3 py-2 text-sm font-semibold text-foreground">
                    Proposal details
                  </summary>
                  <SecurityActionForm
                    key={selected.id}
                    action={updateProposalOptionAction}
                    onResult={reportResult}
                    className="space-y-3 border-t border-border-subtle px-3 py-3"
                    notice={{
                      successTitle: "Proposal details saved",
                      errorTitle: "Unable to save proposal details",
                    }}
                  >
                    <input type="hidden" name="inquiryId" value={inquiry.inquiryId} />
                    <input type="hidden" name="proposalOptionId" value={selected.id} />
                    <label className="block text-xs font-semibold text-muted-foreground">
                      Title
                      <input name="title" required maxLength={160} defaultValue={selected.title} className={fieldClass} />
                    </label>
                    <label className="block text-xs font-semibold text-muted-foreground">
                      Customer description
                      <textarea
                        name="customerDescription"
                        rows={3}
                        maxLength={4000}
                        defaultValue={selected.customerDescription ?? ""}
                        className={fieldClass}
                      />
                    </label>
                    <label className="block text-xs font-semibold text-muted-foreground">
                      Internal note (never shown to customers)
                      <textarea
                        name="internalNote"
                        rows={2}
                        maxLength={2000}
                        defaultValue={selected.internalNote ?? ""}
                        className={fieldClass}
                      />
                    </label>
                    <div className="flex items-center gap-3">
                      <PendingSubmitButton pendingLabel="Saving…" variant="secondary" size="sm">
                        Save details
                      </PendingSubmitButton>
                      <span className="text-xs text-muted-foreground">
                        Details are saved only when you press Save. Line changes save immediately.
                      </span>
                    </div>
                  </SecurityActionForm>
                </details>

                {revision ? (
                  <>
                    <ProposalLineEditor
                      inquiryId={inquiry.inquiryId}
                      revision={revision}
                      editable={draftEditable}
                      busy={busy}
                      canOverridePrice={canOverridePrice}
                      onReorder={reorderLines}
                      onUpdateQuantity={updateQuantity}
                      onRemove={removeLine}
                      onOverrideResult={reportResult}
                    />
                    {draftEditable ? (
                      <div className="space-y-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <Button
                            size="sm"
                            variant="primary"
                            disabled={busy}
                            onClick={() => {
                              setPickerMode("line");
                              setPickerOpen(true);
                            }}
                          >
                            Add from catalog
                          </Button>
                          {wpBaseline ? (
                            <span className="text-xs text-muted-foreground">
                              Uses the approved WordPress pricing baseline; catalog lines cannot be mixed in.
                            </span>
                          ) : null}
                        </div>
                        {canManageCustomItems ? (
                          <ProposalCustomItemForm
                            inquiryId={inquiry.inquiryId}
                            revisionId={revision.id}
                            expectedVersion={revision.version}
                            disabled={busy}
                            onResult={reportResult}
                          />
                        ) : null}
                      </div>
                    ) : null}
                    <ProposalEnhancementsPanel
                      revision={revision}
                      editable={draftEditable && !wpBaseline}
                      busy={busy}
                      onAdd={() => {
                        setPickerMode("enhancement");
                        setPickerOpen(true);
                      }}
                      onRemove={removeEnhancement}
                    />
                    <ProposalItineraryEditor
                      key={revision.id}
                      revision={revision}
                      editable={draftEditable}
                      busy={busy}
                      onAdd={addItineraryEntry}
                      onUpdate={updateItineraryEntry}
                      onRemove={removeItineraryEntry}
                      onReorder={reorderItinerary}
                    />
                  </>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    This alternative has no draft revision to edit.
                  </p>
                )}
              </section>

              <div className="min-w-0 space-y-4">
                <ProposalFinancialSummary revision={revision} optionTitle={selected.title} />
                {revision ? (
                  <>
                    <ProposalResourceSummary summary={opsCurrent?.summary ?? null} loading={opsLoading} />
                    <ProposalAvailabilityPanel
                      revision={revision}
                      editable={draftEditable}
                      busy={busy}
                      onCheck={checkAvailability}
                    />
                    <ProposalApprovalPanel
                      key={revision.id}
                      revision={revision}
                      summary={opsCurrent?.summary ?? null}
                      loading={opsLoading}
                      error={opsCurrent?.error ?? null}
                      canApprove={canApprove}
                      busy={busy}
                      onApprove={approveInternally}
                      onRecalculate={recalculateTotals}
                      onRefresh={() => setOpsNonce((value) => value + 1)}
                    />
                  </>
                ) : null}
              </div>
            </div>
          ) : null}

          {set ? (
            <ProposalDeliveryPanel
              inquiryId={inquiry.inquiryId}
              proposalSetId={set.id}
              revisionKey={options
                .map((option) => `${option.revision?.id ?? ""}:${option.revision?.status ?? ""}`)
                .join(",")}
            />
          ) : null}
        </>
      )}

      {set && revision ? (
        <ProposalCatalogPicker
          open={pickerOpen}
          onClose={() => setPickerOpen(false)}
          proposalSetId={set.id}
          currency={revision.currency || inquiry.currency}
          disabled={busy || !draftEditable || wpBaseline}
          disabledReason={
            wpBaseline
              ? "This revision uses the approved WordPress pricing baseline. Catalog prices cannot be mixed in silently."
              : !draftEditable
                ? "This revision is read-only."
                : null
          }
          mode={pickerMode === "enhancement" ? "enhancement" : "line"}
          onAdd={pickerMode === "enhancement" ? addEnhancement : addCatalogLine}
        />
      ) : null}

      <ProposalCustomerPreview
        open={preview.open}
        loading={preview.loading}
        error={preview.error}
        experience={preview.experience}
        onClose={() => setPreview(CLOSED_PREVIEW)}
      />

      <ConfirmDialog
        open={archiveOpen}
        title="Archive this alternative?"
        description={`"${selected?.title ?? "This alternative"}" will be hidden from the proposal list. Its history is kept.`}
        confirmLabel="Archive"
        confirmPending={busy}
        confirmPendingLabel="Archiving…"
        onCancel={() => setArchiveOpen(false)}
        onConfirm={() => {
          if (!selected) {
            return;
          }
          void run(
            archiveProposalOptionAction,
            { inquiryId: inquiry.inquiryId, proposalOptionId: selected.id },
            { successToast: true },
          ).then((ok) => {
            if (ok) {
              setArchiveOpen(false);
              setSelectedId(null);
            } else {
              setArchiveOpen(false);
            }
          });
        }}
      />
    </div>
  );
}

function SaveIndicator({
  state,
  busy,
  onReload,
}: {
  state: ProposalSaveState;
  busy: boolean;
  onReload: () => void;
}) {
  let label: string;
  let tone = "text-muted-foreground";
  if (busy) {
    label = "Saving…";
  } else if (state.kind === "saved") {
    label = "Saved";
    tone = "text-success";
  } else if (state.kind === "conflict") {
    label = "Conflict — reload to continue";
    tone = "text-warning";
  } else if (state.kind === "error") {
    label = "Not saved";
    tone = "text-destructive";
  } else {
    label = "Line edits save immediately";
  }
  return (
    <p
      role="status"
      aria-live="polite"
      className={`flex items-center gap-2 text-xs font-semibold ${tone}`}
      data-proposal-save-state={busy ? "saving" : state.kind}
    >
      {label}
      {state.kind === "error" ? (
        <button type="button" onClick={onReload} className="cursor-pointer underline">
          Reload
        </button>
      ) : null}
    </p>
  );
}

function EmptyProposals({
  inquiryId,
  proposalSetId,
  onResult,
}: {
  inquiryId: string;
  proposalSetId: string | null;
  onResult: (result: SecurityActionResult) => void;
}) {
  return (
    <div className="rounded-[var(--radius-card)] border border-dashed border-border px-4 py-6">
      <h3 className="text-sm font-semibold text-foreground">No proposals yet</h3>
      <p className="mt-1 max-w-prose text-sm text-muted-foreground">
        Start a draft to build one or more alternatives from the catalog. Nothing is created until you
        click New proposal, and nothing is sent to the customer.
      </p>
      <SecurityActionForm
        action={proposalSetId ? createProposalOptionAction : startProposalAction}
        onResult={onResult}
        className="mt-4 flex flex-wrap items-end gap-3"
        notice={{ successTitle: "Proposal created", errorTitle: "Unable to create proposal" }}
      >
        <input type="hidden" name="inquiryId" value={inquiryId} />
        {proposalSetId ? <input type="hidden" name="proposalSetId" value={proposalSetId} /> : null}
        <label className="block min-w-56 flex-1 text-xs font-semibold text-muted-foreground">
          Proposal title
          <input
            name="title"
            required
            maxLength={160}
            defaultValue="Proposal"
            className={fieldClass}
          />
        </label>
        <PendingSubmitButton pendingLabel="Creating…" variant="primary">
          New proposal
        </PendingSubmitButton>
      </SecurityActionForm>
    </div>
  );
}
