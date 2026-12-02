"use client";

import { unstable_rethrow, useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { ProposalCustomerPreview } from "@/components/layout/proposal/proposal-customer-preview";
import { buildFormData } from "@/components/layout/proposal/use-proposal-mutation";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { formatMoneyFromCents } from "@/lib/event-planner/money";
import { notify } from "@/lib/ui/notify";
import {
  CUSTOMER_PROPOSAL_REQUEST_KIND_LABELS,
  type CustomerProposalExperience,
} from "@/modules/proposals/customer-contract";
import {
  createDraftFromIssuedProposalAction,
  getProposalDeliveryStateAction,
  issueSyntheticProposalDeliveryAction,
  prepareProposalDeliveryAction,
  previewProposalDeliveryEmailAction,
  resolveProposalRequestAction,
  respondToProposalRequestAction,
  retryProposalCheckoutConfirmationAction,
  revokeProposalDeliveryAction,
  type ProposalDeliveryStateResult,
} from "@/server/actions/proposal-delivery";
import { getProposalCustomerExperienceAction } from "@/server/actions/proposals";
import type {
  ProposalCustomerRequestView,
  ProposalDeliveryEmailPreview,
  ProposalDeliveryManifestView,
} from "@/server/services/proposal";
import type { SecurityActionResult } from "@/types/security-action";
import { PROPOSAL_CUSTOMER_REQUEST_KINDS, type ProposalCustomerRequestKind } from "@/types/proposal";

type ProposalDeliveryPanelProps = {
  inquiryId: string;
  proposalSetId: string;
  /** Changes whenever revisions change so eligibility reloads. */
  revisionKey: string;
};

type LoadedState = Extract<ProposalDeliveryStateResult, { ok: true }>;

const fieldClass =
  "mt-1 block w-full rounded-[var(--radius-control)] border border-border bg-background px-3 py-2 text-sm font-normal text-foreground";

function newKey(): string {
  return crypto.randomUUID();
}

function formatWhen(value: string | null): string {
  return value ? new Date(value).toLocaleString() : "—";
}

function requestKindLabel(kind: string): string {
  return (Object.values(PROPOSAL_CUSTOMER_REQUEST_KINDS) as string[]).includes(kind)
    ? CUSTOMER_PROPOSAL_REQUEST_KIND_LABELS[kind as ProposalCustomerRequestKind]
    : kind;
}

/**
 * Prepare, preview, and (synthetic environments only) deliver approved proposal alternatives.
 * Live customer email stays unavailable; synthetic delivery is captured locally.
 */
export function ProposalDeliveryPanel({ inquiryId, proposalSetId, revisionKey }: ProposalDeliveryPanelProps) {
  const router = useRouter();
  const [nonce, setNonce] = useState(0);
  const [loaded, setLoaded] = useState<{ key: string; state: ProposalDeliveryStateResult } | null>(null);
  const loadKey = `${proposalSetId}:${revisionKey}:${nonce}`;

  useEffect(() => {
    let cancelled = false;
    void getProposalDeliveryStateAction({ inquiryId, proposalSetId })
      .then((state) => {
        if (!cancelled) {
          setLoaded({ key: loadKey, state });
        }
      })
      .catch((error: unknown) => {
        unstable_rethrow(error);
        if (!cancelled) {
          setLoaded({ key: loadKey, state: { ok: false, message: "Unable to load delivery. Try again." } });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [inquiryId, proposalSetId, loadKey]);

  const current = loaded && loaded.key === loadKey ? loaded.state : null;
  const [busy, setBusy] = useState(false);
  const [prepareOpen, setPrepareOpen] = useState(false);
  const [selectedOptionIds, setSelectedOptionIds] = useState<string[] | null>(null);
  const [subject, setSubject] = useState("Your event proposal");
  const [introduction, setIntroduction] = useState("");
  const [prepareKey, setPrepareKey] = useState(newKey);
  const [emailPreview, setEmailPreview] = useState<ProposalDeliveryEmailPreview | null>(null);
  const [emailWidth, setEmailWidth] = useState<"desktop" | "mobile">("desktop");
  const [deliverTarget, setDeliverTarget] = useState<ProposalDeliveryManifestView | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<ProposalDeliveryManifestView | null>(null);
  const [lastAccessUrl, setLastAccessUrl] = useState<string | null>(null);
  const [customerPreview, setCustomerPreview] = useState<{
    open: boolean;
    loading: boolean;
    error: string | null;
    experience: CustomerProposalExperience | null;
  }>({ open: false, loading: false, error: null, experience: null });

  function refresh() {
    setNonce((value) => value + 1);
    router.refresh();
  }

  async function runAction<T extends SecurityActionResult | { ok: true; title: string; message: string }>(
    action: (formData: FormData) => Promise<T>,
    fields: Record<string, string | readonly string[] | null>,
  ): Promise<T | null> {
    if (busy) {
      return null;
    }
    setBusy(true);
    try {
      const result = await action(buildFormData({ inquiryId, ...fields }));
      if (result.ok) {
        notify.success({ title: result.title ?? "Done", description: result.message });
        refresh();
      } else {
        notify.error({ title: result.title ?? "Unable to save", description: result.message });
      }
      return result;
    } catch (error) {
      unstable_rethrow(error);
      notify.error({ title: "Something went wrong", description: "Try again." });
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function loadEmailPreview(manifestId: string) {
    const result = await previewProposalDeliveryEmailAction({ manifestId });
    if (result.ok) {
      setEmailPreview(result.preview);
    } else {
      notify.error({ title: "Unable to preview email", description: result.message });
    }
  }

  async function openCustomerPreview() {
    setCustomerPreview({ open: true, loading: true, error: null, experience: null });
    try {
      const result = await getProposalCustomerExperienceAction({ proposalSetId, approvedOnly: true });
      setCustomerPreview(
        result.ok
          ? { open: true, loading: false, error: null, experience: result.experience }
          : { open: true, loading: false, error: result.message, experience: null },
      );
    } catch (error) {
      unstable_rethrow(error);
      setCustomerPreview({ open: true, loading: false, error: "Unable to load the preview.", experience: null });
    }
  }

  if (!current) {
    return (
      <section className="rounded-[var(--radius-card)] border border-border bg-surface p-4" aria-label="Deliver proposal">
        <p className="text-sm text-muted-foreground">Loading delivery…</p>
      </section>
    );
  }
  if (!current.ok) {
    return (
      <section className="rounded-[var(--radius-card)] border border-border bg-surface p-4" aria-label="Deliver proposal">
        <p className="text-sm text-destructive">{current.message}</p>
      </section>
    );
  }

  const state: LoadedState = current;
  const { eligibility, approvedAlternatives, communications } = state;
  const chosen = selectedOptionIds ?? approvedAlternatives.map((row) => row.optionId);
  const prepared = communications.manifests.filter((row) => row.status === "PREPARED");
  const syntheticBlockers = eligibility.reasons.filter(
    (reason) => reason.blocks.includes("synthetic") && reason.code !== "NO_ALTERNATIVES_SELECTED",
  );
  const externalBlockers = eligibility.reasons.filter(
    (reason) => reason.blocks.length === 1 && reason.blocks[0] === "external",
  );

  return (
    <section
      className="space-y-4 rounded-[var(--radius-card)] border border-border bg-surface p-4"
      aria-label="Deliver proposal"
      data-proposal-delivery-panel
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-foreground">Deliver proposal</h3>
          <p className="text-xs text-muted-foreground">
            Only internally approved alternatives can be delivered. Live customer email is not available yet.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="ghost"
            disabled={approvedAlternatives.length === 0}
            onClick={() => void openCustomerPreview()}
          >
            Customer experience preview
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={busy || approvedAlternatives.length === 0}
            onClick={() => setPrepareOpen((open) => !open)}
          >
            Prepare proposal
          </Button>
        </div>
      </div>

      {approvedAlternatives.length === 0 ? (
        <p className="text-sm text-muted-foreground">Approve at least one alternative internally to prepare a delivery.</p>
      ) : null}

      <div
        role="note"
        className="rounded-[var(--radius-control)] border border-border-subtle bg-muted/30 px-3 py-2 text-xs text-muted-foreground"
        data-delivery-eligibility={eligibility.canIssueSynthetic ? "synthetic" : "blocked"}
      >
        {eligibility.canIssueSynthetic ? (
          <p>Synthetic delivery is available here. Messages are captured locally and never emailed.</p>
        ) : (
          <>
            <p className="font-semibold text-foreground">Delivery is blocked</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-4">
              {syntheticBlockers.map((reason, index) => (
                <li key={`${reason.code}-${reason.optionId ?? index}`}>{reason.message}</li>
              ))}
            </ul>
          </>
        )}
        {externalBlockers.length > 0 ? (
          <p className="mt-1">Customer email: {externalBlockers.map((reason) => reason.message).join(" ")}</p>
        ) : null}
      </div>

      {prepareOpen ? (
        <form
          className="space-y-3 rounded-[var(--radius-control)] border border-border-subtle bg-muted/20 p-3"
          onSubmit={(event) => {
            event.preventDefault();
            void runAction(prepareProposalDeliveryAction, {
              proposalSetId,
              optionId: chosen,
              subject,
              introduction,
              idempotencyKey: prepareKey,
            }).then((result) => {
              if (result?.ok && "manifestId" in result) {
                setPrepareOpen(false);
                setPrepareKey(newKey());
                void loadEmailPreview(result.manifestId);
              }
            });
          }}
          data-prepare-proposal-form
        >
          <fieldset>
            <legend className="text-xs font-semibold text-muted-foreground">Approved alternatives</legend>
            <div className="mt-1 space-y-1">
              {approvedAlternatives.map((row) => (
                <label key={row.optionId} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={chosen.includes(row.optionId)}
                    onChange={(event) =>
                      setSelectedOptionIds(
                        event.target.checked
                          ? [...chosen, row.optionId]
                          : chosen.filter((id) => id !== row.optionId),
                      )
                    }
                  />
                  <span>
                    {row.title} · Rev {row.revisionNumber} · {formatMoneyFromCents(row.totalCents, row.currency)}
                    {row.isRecommended ? " · Recommended" : ""}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="text-xs font-semibold text-muted-foreground">
            Recipient
            <p className="mt-1 text-sm font-normal text-foreground" data-delivery-recipient>
              {state.recipientEmail ?? "No customer email on this inquiry"}
            </p>
          </div>
          <label className="block text-xs font-semibold text-muted-foreground">
            Subject
            <input
              className={fieldClass}
              value={subject}
              maxLength={200}
              required
              onChange={(event) => setSubject(event.target.value)}
            />
          </label>
          <label className="block text-xs font-semibold text-muted-foreground">
            Introduction (optional)
            <textarea
              className={fieldClass}
              rows={4}
              maxLength={4000}
              value={introduction}
              onChange={(event) => setIntroduction(event.target.value)}
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm" variant="primary" loading={busy} disabled={chosen.length === 0}>
              Save prepared proposal
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setPrepareOpen(false)}>
              Cancel
            </Button>
          </div>
        </form>
      ) : null}

      {emailPreview ? (
        <div className="space-y-2" data-proposal-email-preview>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs text-muted-foreground">
              <p>
                <span className="font-semibold text-foreground">To:</span> {emailPreview.recipientEmail}
              </p>
              <p>
                <span className="font-semibold text-foreground">Subject:</span> {emailPreview.subject}
              </p>
              {emailPreview.replyTo ? (
                <p>
                  <span className="font-semibold text-foreground">Reply-To:</span> {emailPreview.replyTo}
                </p>
              ) : null}
            </div>
            <div className="flex gap-1" role="group" aria-label="Preview width">
              <Button
                size="sm"
                variant={emailWidth === "desktop" ? "secondary" : "ghost"}
                aria-pressed={emailWidth === "desktop"}
                onClick={() => setEmailWidth("desktop")}
              >
                Desktop
              </Button>
              <Button
                size="sm"
                variant={emailWidth === "mobile" ? "secondary" : "ghost"}
                aria-pressed={emailWidth === "mobile"}
                onClick={() => setEmailWidth("mobile")}
              >
                Mobile
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setEmailPreview(null)}>
                Close
              </Button>
            </div>
          </div>
          <iframe
            title="Proposal email preview"
            sandbox=""
            srcDoc={emailPreview.html}
            className="h-[32rem] rounded-[var(--radius-control)] border border-border bg-white"
            style={{ width: emailWidth === "desktop" ? "100%" : "375px", maxWidth: "100%" }}
          />
        </div>
      ) : null}

      {lastAccessUrl ? (
        <p className="text-xs text-muted-foreground" role="status" data-synthetic-access-url>
          Synthetic customer link (shown once):{" "}
          <a href={lastAccessUrl} target="_blank" rel="noreferrer noopener" className="font-semibold text-foreground underline">
            Open customer view
          </a>
        </p>
      ) : null}

      <div className="space-y-2">
        <h4 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Delivery history</h4>
        {communications.manifests.length === 0 ? (
          <p className="text-sm text-muted-foreground">No prepared or delivered proposals yet.</p>
        ) : (
          <ul className="space-y-2" data-delivery-manifests>
            {communications.manifests.map((manifest) => (
              <li
                key={manifest.id}
                className="rounded-[var(--radius-control)] border border-border-subtle p-3 text-sm"
                data-manifest-status={manifest.status}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-medium text-foreground">
                      {manifest.subject}{" "}
                      <span className="rounded-full bg-muted px-1.5 py-0.5 text-[length:var(--text-caption)] font-semibold">
                        {manifest.status}
                      </span>
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {manifest.alternatives.map((alt) => `${alt.title} (rev ${alt.revisionNumber})`).join(" · ")}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Prepared {formatWhen(manifest.createdAt)}
                      {manifest.issuedAt ? ` · Delivered ${formatWhen(manifest.issuedAt)}` : ""}
                      {manifest.revokedAt ? ` · Closed ${formatWhen(manifest.revokedAt)}` : ""}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    <Button size="sm" variant="ghost" disabled={busy} onClick={() => void loadEmailPreview(manifest.id)}>
                      Preview email
                    </Button>
                    {manifest.status === "PREPARED" && eligibility.canIssueSynthetic ? (
                      <Button size="sm" variant="primary" disabled={busy} onClick={() => setDeliverTarget(manifest)}>
                        Deliver (synthetic)
                      </Button>
                    ) : null}
                    {manifest.status === "PREPARED" || manifest.status === "ISSUED" ? (
                      <Button size="sm" variant="ghost" disabled={busy} onClick={() => setRevokeTarget(manifest)}>
                        {manifest.status === "ISSUED" ? "Revoke link" : "Discard"}
                      </Button>
                    ) : null}
                  </div>
                </div>
                {manifest.status === "ISSUED" ? (
                  <div className="mt-2 flex flex-wrap gap-1">
                    {manifest.alternatives.map((alt) => (
                      <Button
                        key={alt.optionId}
                        size="sm"
                        variant="ghost"
                        disabled={busy}
                        onClick={() =>
                          void runAction(createDraftFromIssuedProposalAction, {
                            manifestId: manifest.id,
                            optionId: alt.optionId,
                          })
                        }
                      >
                        New draft from {alt.title}
                      </Button>
                    ))}
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        {prepared.length > 1 ? (
          <p className="text-xs text-muted-foreground">
            Several prepared proposals are waiting. Delivering one supersedes any proposal already delivered.
          </p>
        ) : null}
      </div>

      <ProposalCommunicationTimeline
        communications={communications}
        busy={busy}
        onRespond={(request, message, markResolved) =>
          runAction(respondToProposalRequestAction, {
            requestId: request.id,
            message,
            markResolved: markResolved ? "true" : "false",
          }).then((result) => Boolean(result?.ok))
        }
        onResolve={(request) => void runAction(resolveProposalRequestAction, { requestId: request.id })}
        onRetryCheckout={(checkoutAttemptId) =>
          void runAction(retryProposalCheckoutConfirmationAction, { checkoutAttemptId })
        }
      />

      <ConfirmDialog
        open={deliverTarget != null}
        title="Deliver this proposal (synthetic)?"
        description="The email is captured locally and not sent to the customer. A customer link is created, and any previously delivered proposal for this inquiry is superseded."
        confirmLabel="Deliver"
        confirmPending={busy}
        confirmPendingLabel="Delivering…"
        onCancel={() => setDeliverTarget(null)}
        onConfirm={() => {
          if (!deliverTarget) {
            return;
          }
          void runAction(issueSyntheticProposalDeliveryAction, { manifestId: deliverTarget.id }).then((result) => {
            setDeliverTarget(null);
            if (result?.ok && "accessUrl" in result && result.accessUrl) {
              setLastAccessUrl(result.accessUrl);
            }
          });
        }}
      />

      <ConfirmDialog
        open={revokeTarget != null}
        title={revokeTarget?.status === "ISSUED" ? "Revoke the customer link?" : "Discard this prepared proposal?"}
        description={
          revokeTarget?.status === "ISSUED"
            ? "The customer link will stop opening this proposal. History is kept."
            : "This prepared proposal will not be delivered. History is kept."
        }
        confirmLabel={revokeTarget?.status === "ISSUED" ? "Revoke" : "Discard"}
        confirmPending={busy}
        confirmPendingLabel="Saving…"
        onCancel={() => setRevokeTarget(null)}
        onConfirm={() => {
          if (!revokeTarget) {
            return;
          }
          void runAction(revokeProposalDeliveryAction, { manifestId: revokeTarget.id }).then(() => setRevokeTarget(null));
        }}
      />

      {/* Mounted only while open so the workspace's own preview dialog stays the single closed instance. */}
      {customerPreview.open ? (
        <ProposalCustomerPreview
          open
          loading={customerPreview.loading}
          error={customerPreview.error}
          experience={customerPreview.experience}
          onClose={() => setCustomerPreview({ open: false, loading: false, error: null, experience: null })}
        />
      ) : null}
    </section>
  );
}

function ProposalCommunicationTimeline({
  communications,
  busy,
  onRespond,
  onResolve,
  onRetryCheckout,
}: {
  communications: LoadedState["communications"];
  busy: boolean;
  onRespond: (request: ProposalCustomerRequestView, message: string, markResolved: boolean) => Promise<boolean>;
  onResolve: (request: ProposalCustomerRequestView) => void;
  onRetryCheckout: (checkoutAttemptId: string) => void;
}) {
  const [replyFor, setReplyFor] = useState<string | null>(null);
  const [reply, setReply] = useState("");
  const [markResolved, setMarkResolved] = useState(false);

  const entries = [
    ...communications.events.map((event) => ({
      key: `event-${event.id}`,
      at: event.createdAt,
      node: (
        <p className="text-sm">
          <span className="font-medium">{event.kind.replaceAll("_", " ").toLowerCase()}</span>{" "}
          <span className="text-muted-foreground">
            · {event.status}
            {event.provider ? ` via ${event.provider}` : ""}
            {event.skipReason ? ` (${event.skipReason})` : ""} · {event.toAddress ?? "—"}
          </span>
        </p>
      ),
    })),
    ...communications.checkoutAttempts.map((attempt) => ({
      key: `checkout-${attempt.id}`,
      at: attempt.createdAt,
      node: (
        <p className="text-sm" data-checkout-attempt={attempt.status}>
          <span className="font-medium">Checkout · {attempt.status.replaceAll("_", " ").toLowerCase()}</span>{" "}
          <span className="text-muted-foreground">
            · {attempt.paymentOption === "FULL" ? "full payment" : "deposit"}{" "}
            {formatMoneyFromCents(attempt.amountDueCents, attempt.currency)}
            {attempt.verifiedPaymentAmountCents != null
              ? ` · paid ${formatMoneyFromCents(attempt.verifiedPaymentAmountCents, attempt.currency)} (synthetic)`
              : ""}
            {attempt.failureCode ? ` · ${attempt.failureCode}` : ""}
          </span>
          {attempt.bookingId && attempt.status === "CONFIRMED" ? (
            <>
              {" "}
              <a className="text-primary underline" href={`/app/bookings/${attempt.bookingId}`}>
                View booking
              </a>
            </>
          ) : null}
          {attempt.status === "PAYMENT_VERIFIED" ? (
            <>
              {" "}
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                data-checkout-retry={attempt.id}
                onClick={() => onRetryCheckout(attempt.id)}
              >
                Retry booking confirmation
              </Button>
            </>
          ) : null}
        </p>
      ),
    })),
    ...communications.inboundMessages.map((message) => ({
      key: `inbound-${message.id}`,
      at: message.createdAt,
      node: (
        <div className="text-sm">
          <p className="font-medium">
            Inbound reply <span className="text-muted-foreground">· {message.correlationStatus}</span>
          </p>
          <p className="whitespace-pre-wrap text-xs text-muted-foreground">{message.textExcerpt}</p>
        </div>
      ),
    })),
    ...communications.requests.map((request) => ({
      key: `request-${request.id}`,
      at: request.createdAt,
      node: (
        <div className="space-y-1 text-sm" data-customer-request={request.status}>
          <p className="font-medium">
            Customer request: {requestKindLabel(request.kind)}{" "}
            <span className="text-muted-foreground">· {request.status}</span>
          </p>
          <p className="whitespace-pre-wrap text-foreground/90">{request.message}</p>
          {request.employeeResponseMessage ? (
            <p className="whitespace-pre-wrap text-xs text-muted-foreground">Reply: {request.employeeResponseMessage}</p>
          ) : null}
          {request.status !== "RESOLVED" ? (
            <div className="flex flex-wrap gap-1">
              {request.status === "OPEN" ? (
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => setReplyFor(request.id)}>
                  Reply
                </Button>
              ) : null}
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => onResolve(request)}>
                Mark resolved
              </Button>
            </div>
          ) : null}
          {replyFor === request.id ? (
            <form
              className="space-y-2"
              onSubmit={(event) => {
                event.preventDefault();
                void onRespond(request, reply, markResolved).then((ok) => {
                  if (ok) {
                    setReplyFor(null);
                    setReply("");
                    setMarkResolved(false);
                  }
                });
              }}
            >
              <textarea
                className={fieldClass}
                rows={3}
                maxLength={4000}
                required
                value={reply}
                onChange={(event) => setReply(event.target.value)}
                aria-label="Reply message"
              />
              <label className="flex items-center gap-2 text-xs">
                <input type="checkbox" checked={markResolved} onChange={(event) => setMarkResolved(event.target.checked)} />
                Mark resolved after replying
              </label>
              <div className="flex gap-2">
                <Button type="submit" size="sm" variant="primary" loading={busy}>
                  Send synthetic reply
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => setReplyFor(null)}>
                  Cancel
                </Button>
              </div>
            </form>
          ) : null}
        </div>
      ),
    })),
  ].sort((a, b) => b.at.localeCompare(a.at));

  return (
    <div className="space-y-2" data-proposal-communication-timeline>
      <h4 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Communication timeline</h4>
      {entries.length === 0 ? (
        <p className="text-sm text-muted-foreground">No proposal communications yet.</p>
      ) : (
        <ol className="space-y-2">
          {entries.map((entry) => (
            <li key={entry.key} className="rounded-[var(--radius-control)] border border-border-subtle p-2">
              <p className="text-[length:var(--text-caption)] text-muted-foreground">{formatWhen(entry.at)}</p>
              {entry.node}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
