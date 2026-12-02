"use client";

import { useMemo, useState } from "react";

import {
  CustomerProposalCheckoutPanel,
  type CustomerCheckoutQuoteAction,
  type CustomerCheckoutStartAction,
} from "@/components/layout/proposal/customer/customer-proposal-checkout";
import {
  CustomerProposalRequestForm,
  type CustomerProposalRequestAction,
} from "@/components/layout/proposal/customer/customer-proposal-request-form";
import { Button } from "@/components/ui/button";
import { formatMoneyFromCents } from "@/lib/event-planner/money";
import { formatEventLocalDateTime } from "@/lib/inquiries/tenant-datetime";
import { cn } from "@/lib/ui/cn";
import {
  PROPOSAL_PRESENTATION_CONTEXTS,
  formatItineraryDuration,
  type CustomerProposalAlternative,
  type CustomerProposalExperience,
  type CustomerProposalRequestDraft,
} from "@/modules/proposals/customer-contract";
import type { CustomerCheckoutState } from "@/server/services/proposal/checkout-service";
import { PROPOSAL_CHECKOUT_STATUSES } from "@/types/proposal";

export type CustomerProposalCheckoutProps = {
  state: CustomerCheckoutState;
  /** `/proposal/<token>/checkout` — attempt ids are appended. */
  attemptPathPrefix: string;
  quoteAction: CustomerCheckoutQuoteAction;
  startAction: CustomerCheckoutStartAction;
};

type CustomerProposalExperienceViewProps = {
  experience: CustomerProposalExperience;
  /** Compact dialog layout vs full-page synthetic experience. */
  layout?: "dialog" | "page";
  className?: string;
  /** Token-bound server action for issued manifests. Omitted: the request form is preview-only. */
  requestAction?: CustomerProposalRequestAction;
  /** Synthetic checkout for issued manifests. Omitted: the primary action stays disabled. */
  checkout?: CustomerProposalCheckoutProps;
};

/**
 * Shared branded customer proposal experience.
 * Browsing alternatives never books, holds, pays, or sends email.
 */
export function CustomerProposalExperienceView({
  experience,
  layout = "page",
  className,
  requestAction,
  checkout,
}: CustomerProposalExperienceViewProps) {
  const [selectedId, setSelectedId] = useState(
    experience.selectedOptionId ?? experience.alternatives[0]?.optionId ?? null,
  );
  const [requestOpen, setRequestOpen] = useState(false);
  const [requestKind, setRequestKind] =
    useState<CustomerProposalRequestDraft["kind"]>("QUESTION");
  const [requestMessage, setRequestMessage] = useState("");
  const [requestAck, setRequestAck] = useState<string | null>(null);

  const selected =
    experience.alternatives.find((row) => row.optionId === selectedId) ??
    experience.alternatives[0] ??
    null;

  const selectedEnhancements = experience.optionalEnhancements.filter((item) =>
    selected ? item.compatibleOptionIds.includes(selected.optionId) : false,
  );

  const banner = useMemo(() => contextBanner(experience.context), [experience.context]);
  const when = formatEventLocalDateTime({
    date: experience.event.eventDate,
    time: experience.event.startTime,
  });

  return (
    <div
      className={cn("text-foreground", layout === "page" ? "space-y-8" : "space-y-5", className)}
      data-customer-proposal-experience
      data-presentation-context={experience.context}
    >
      {banner ? (
        <p
          className="rounded-[var(--radius-control)] border border-border-subtle bg-muted/40 px-3 py-2 text-xs text-muted-foreground"
          role="status"
          data-customer-proposal-banner
        >
          {banner}
        </p>
      ) : null}

      <header className="space-y-2" data-customer-proposal-header>
        <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
          {experience.branding.businessName}
        </p>
        <h1
          className={cn(
            "font-semibold tracking-tight text-foreground",
            layout === "page" ? "text-3xl sm:text-4xl" : "text-xl",
          )}
        >
          Event proposal for {experience.event.customerGreetingName}
        </h1>
        <p className="text-sm text-muted-foreground">
          {[experience.event.eventType, when, experience.event.guestCount ? `${experience.event.guestCount} guests` : null, experience.event.locationName]
            .filter(Boolean)
            .join(" · ")}
        </p>
        <p className="text-sm text-muted-foreground">{experience.policies.availabilityNote}</p>
        {experience.introduction ? (
          <p className="whitespace-pre-wrap text-sm text-foreground" data-customer-proposal-introduction>
            {experience.introduction}
          </p>
        ) : null}
      </header>

      {experience.alternatives.length === 0 ? (
        <p className="text-sm text-muted-foreground">No proposal alternatives are available to show.</p>
      ) : (
        <>
          <section aria-label="Proposal alternatives" data-customer-proposal-comparison>
            <h2 className="text-sm font-semibold text-foreground">Choose an experience</h2>
            <div
              className={cn(
                "mt-3 grid gap-3",
                experience.alternatives.length === 1
                  ? "grid-cols-1"
                  : "sm:grid-cols-2 xl:grid-cols-3",
              )}
              role="listbox"
              aria-label="Available proposal alternatives"
            >
              {experience.alternatives.map((option) => {
                const active = option.optionId === selected?.optionId;
                return (
                  <button
                    key={option.optionId}
                    type="button"
                    role="option"
                    aria-selected={active}
                    data-proposal-alternative={option.optionId}
                    data-recommended={option.isRecommended ? "true" : "false"}
                    onClick={() => setSelectedId(option.optionId)}
                    className={cn(
                      "rounded-[var(--radius-card)] border p-4 text-left transition",
                      "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]",
                      active
                        ? "border-primary bg-primary/5 shadow-sm"
                        : "border-border bg-surface hover:border-primary/40",
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-semibold text-foreground">{option.title}</p>
                      {option.isRecommended ? (
                        <span className="shrink-0 rounded-full bg-success/15 px-2 py-0.5 text-[length:var(--text-caption)] font-semibold text-success">
                          Recommended
                        </span>
                      ) : null}
                    </div>
                    {option.customerDescription ? (
                      <p className="mt-1 line-clamp-3 text-xs text-muted-foreground">
                        {option.customerDescription}
                      </p>
                    ) : null}
                    <p className="mt-3 text-lg font-semibold tabular-nums text-foreground">
                      {formatMoneyFromCents(option.money.totalCents, option.money.currency)}
                    </p>
                    {option.money.pricePerGuestCents != null ? (
                      <p className="text-xs text-muted-foreground">
                        {formatMoneyFromCents(option.money.pricePerGuestCents, option.money.currency)}{" "}
                        per guest
                      </p>
                    ) : null}
                    {option.highlightNames.length > 0 ? (
                      <ul className="mt-3 space-y-1 text-xs text-muted-foreground">
                        {option.highlightNames.map((name) => (
                          <li key={name}>• {name}</li>
                        ))}
                      </ul>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </section>

          {selected ? (
            <SelectedAlternativeDetail
              alternative={selected}
              depositNote={experience.policies.depositNote}
            />
          ) : null}
        </>
      )}

      <section
        className="rounded-[var(--radius-card)] border border-border bg-surface p-4"
        aria-label="Optional enhancements"
        data-customer-optional-enhancements
      >
        <h2 className="text-sm font-semibold text-foreground">Optional enhancements</h2>
        {selectedEnhancements.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">
            No optional enhancements are offered with this experience.
          </p>
        ) : (
          <ul className="mt-3 space-y-2">
            {selectedEnhancements.map((item) => (
              <li key={item.enhancementId} className="text-sm" data-customer-enhancement={item.enhancementId}>
                <span className="font-medium">{item.name}</span>
                <span className="text-muted-foreground">
                  {" "}
                  · {formatMoneyFromCents(item.unitPriceCents, item.currency)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section
        className="rounded-[var(--radius-card)] border border-border bg-surface p-4"
        aria-label="Questions and changes"
        data-customer-proposal-request
      >
        <h2 className="text-sm font-semibold text-foreground">Questions or changes</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {requestAction
            ? "Ask a question or request a change. Your current proposal stays the same until the event team sends an update."
            : "Ask a question or request a change. Messages are not emailed in this preview."}
        </p>
        {requestAction ? (
          <CustomerProposalRequestForm
            action={requestAction}
            selectedOptionId={selected?.optionId ?? null}
          />
        ) : requestOpen ? (
          <form
            className="mt-3 space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              setRequestAck(
                "Preview only — your request was not sent. Customer messaging opens in a later release.",
              );
              setRequestMessage("");
              setRequestOpen(false);
            }}
          >
            <label className="block text-xs font-semibold text-muted-foreground">
              Request type
              <select
                className="mt-1 block w-full rounded-[var(--radius-control)] border border-border bg-background px-3 py-2 text-sm"
                value={requestKind}
                onChange={(event) =>
                  setRequestKind(event.target.value as CustomerProposalRequestDraft["kind"])
                }
              >
                <option value="QUESTION">Ask a question</option>
                <option value="MODIFICATION">Request a modification</option>
                <option value="DATE_TIME">Different date or time</option>
                <option value="GUEST_COUNT">Different guest count</option>
                <option value="ACTIVITY">Different activity</option>
                <option value="OTHER_ITEM">Something not listed</option>
              </select>
            </label>
            <label className="block text-xs font-semibold text-muted-foreground">
              Message
              <textarea
                required
                rows={3}
                maxLength={2000}
                value={requestMessage}
                onChange={(event) => setRequestMessage(event.target.value)}
                className="mt-1 block w-full rounded-[var(--radius-control)] border border-border bg-background px-3 py-2 text-sm"
              />
            </label>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" size="sm" variant="secondary">
                Save preview request
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setRequestOpen(false)}>
                Cancel
              </Button>
            </div>
          </form>
        ) : (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            className="mt-3"
            onClick={() => {
              setRequestAck(null);
              setRequestOpen(true);
            }}
          >
            Start a request
          </Button>
        )}
        {!requestAction && requestAck ? (
          <p className="mt-3 text-xs text-muted-foreground" role="status">
            {requestAck}
          </p>
        ) : null}
      </section>

      {checkout && selected ? (
        <section
          className="rounded-[var(--radius-card)] border border-border bg-surface p-4"
          aria-label="Book this experience"
          data-customer-checkout
        >
          <h2 className="mb-3 text-sm font-semibold text-foreground">Book {selected.title}</h2>
          <CheckoutSlot checkout={checkout} optionId={selected.optionId} enhancements={selectedEnhancements} />
        </section>
      ) : (
        <section
          className="rounded-[var(--radius-card)] border border-dashed border-border bg-muted/20 p-4"
          aria-label="Confirm and pay deposit"
          data-customer-primary-action
        >
          <Button type="button" size="md" variant="primary" disabled aria-disabled="true">
            {experience.primaryAction.label}
          </Button>
          <p className="mt-2 text-xs text-muted-foreground">{experience.primaryAction.reason}</p>
          {experience.context !== PROPOSAL_PRESENTATION_CONTEXTS.ISSUED_CUSTOMER ? (
            <p className="mt-1 text-xs text-muted-foreground">
              Delivery eligible: no · Customer delivery remains gated (`canDeliver: false`).
            </p>
          ) : null}
        </section>
      )}
    </div>
  );
}

function CheckoutSlot({
  checkout,
  optionId,
  enhancements,
}: {
  checkout: CustomerProposalCheckoutProps;
  optionId: string;
  enhancements: CustomerProposalExperience["optionalEnhancements"];
}) {
  const latest = checkout.state.latestAttempt;
  if (latest?.status === PROPOSAL_CHECKOUT_STATUSES.CONFIRMED || latest?.status === PROPOSAL_CHECKOUT_STATUSES.RECONCILIATION_REQUIRED || latest?.status === PROPOSAL_CHECKOUT_STATUSES.PAYMENT_VERIFIED) {
    return (
      <p className="text-sm text-foreground" data-customer-checkout-complete={latest.status}>
        {latest.status === PROPOSAL_CHECKOUT_STATUSES.CONFIRMED
          ? `Your event is booked${latest.bookingNumber ? ` (${latest.bookingNumber})` : ""}.`
          : latest.message ?? "We received your payment."}{" "}
        <a className="font-semibold text-primary underline" href={`${checkout.attemptPathPrefix}/${latest.id}`}>
          View details
        </a>
      </p>
    );
  }
  const active =
    latest &&
    (latest.status === PROPOSAL_CHECKOUT_STATUSES.RESERVED || latest.status === PROPOSAL_CHECKOUT_STATUSES.PAYMENT_PENDING)
      ? `${checkout.attemptPathPrefix}/${latest.id}`
      : null;
  return (
    <CustomerProposalCheckoutPanel
      key={optionId}
      optionId={optionId}
      eligibility={
        checkout.state.alternatives[optionId] ?? {
          eligible: false,
          code: "NOT_APPROVED",
          message: "This experience is not available for online booking.",
        }
      }
      enhancements={enhancements}
      fullPaymentAllowed={checkout.state.fullPaymentAllowed}
      holdMinutes={checkout.state.holdMinutes}
      activeAttemptPath={active}
      quoteAction={checkout.quoteAction}
      startAction={checkout.startAction}
    />
  );
}

function SelectedAlternativeDetail({
  alternative,
  depositNote,
}: {
  alternative: CustomerProposalAlternative;
  depositNote: string | null;
}) {
  const { money } = alternative;
  return (
    <section
      className="space-y-5 rounded-[var(--radius-card)] border border-border bg-surface p-4 sm:p-5"
      aria-label={`${alternative.title} details`}
      data-customer-proposal-detail={alternative.optionId}
    >
      <div>
        <h2 className="text-xl font-semibold tracking-tight text-foreground">{alternative.title}</h2>
        {alternative.customerDescription ? (
          <p className="mt-2 whitespace-pre-wrap text-sm text-foreground/90">
            {alternative.customerDescription}
          </p>
        ) : null}
      </div>

      {alternative.lineItems.length === 0 ? (
        <p className="text-sm text-muted-foreground">This experience has no listed inclusions yet.</p>
      ) : (
        <table className="w-full text-sm" data-customer-proposal-lines>
          <thead>
            <tr className="border-b border-border-subtle text-left text-xs text-muted-foreground">
              <th className="py-1.5 pr-2 font-semibold">Included</th>
              <th className="px-2 py-1.5 text-right font-semibold">Qty</th>
              <th className="hidden px-2 py-1.5 text-right font-semibold sm:table-cell">Time</th>
              <th className="py-1.5 pl-2 text-right font-semibold">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border-subtle">
            {alternative.lineItems.map((line, index) => (
              <tr key={`${line.name}-${index}`}>
                <td className="py-2.5 pr-2">
                  <p className="font-medium text-foreground">{line.name}</p>
                  {line.description ? (
                    <p className="text-xs text-muted-foreground">{line.description}</p>
                  ) : null}
                </td>
                <td className="px-2 py-2.5 text-right tabular-nums">{line.quantity}</td>
                <td className="hidden px-2 py-2.5 text-right text-xs text-muted-foreground sm:table-cell">
                  {line.durationMinutes != null ? formatItineraryDuration(line.durationMinutes) : "—"}
                </td>
                <td className="py-2.5 pl-2 text-right tabular-nums">
                  {formatMoneyFromCents(line.extendedCents, money.currency)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {alternative.itinerary.length > 0 ? (
        <div data-customer-proposal-itinerary>
          <h3 className="text-sm font-semibold text-foreground">Event schedule</h3>
          <ol className="mt-2 space-y-2">
            {alternative.itinerary.map((entry, index) => (
              <li key={`${entry.title}-${index}`} className="text-sm">
                <p className="font-medium text-foreground">
                  {entry.startsAt ? (
                    <span className="tabular-nums text-muted-foreground">
                      {entry.startsAt}
                      {entry.endsAt ? `–${entry.endsAt}` : ""}{" "}
                    </span>
                  ) : null}
                  {entry.title}
                </p>
                <p className="text-xs text-muted-foreground">
                  {formatItineraryDuration(entry.durationMinutes)}
                  {entry.locationLabel ? ` · ${entry.locationLabel}` : ""}
                </p>
                {entry.description ? (
                  <p className="text-xs text-foreground/80">{entry.description}</p>
                ) : null}
                {entry.customerInstructions ? (
                  <p className="text-xs text-foreground/80">{entry.customerInstructions}</p>
                ) : null}
              </li>
            ))}
          </ol>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground" data-customer-proposal-itinerary-empty>
          No detailed schedule is included with this experience.
        </p>
      )}

      <dl className="space-y-1 border-t border-border-subtle pt-3 text-sm" data-customer-proposal-money>
        <MoneyRow label="Subtotal" value={formatMoneyFromCents(money.subtotalCents, money.currency)} />
        {money.discountCents > 0 ? (
          <MoneyRow
            label="Discounts"
            value={`−${formatMoneyFromCents(money.discountCents, money.currency)}`}
          />
        ) : null}
        <MoneyRow
          label="Tax"
          value={
            money.taxPricingIncomplete
              ? "To be calculated"
              : formatMoneyFromCents(money.taxCents, money.currency)
          }
        />
        {money.feesSupported ? (
          <MoneyRow label="Fees" value={formatMoneyFromCents(money.feeCents, money.currency)} />
        ) : null}
        <MoneyRow
          label="Event total"
          value={formatMoneyFromCents(money.totalCents, money.currency)}
          strong
        />
        {money.pricePerGuestCents != null ? (
          <MoneyRow
            label="Per guest"
            value={formatMoneyFromCents(money.pricePerGuestCents, money.currency)}
          />
        ) : null}
        {money.depositRequiredCents != null ? (
          <MoneyRow
            label={
              money.depositPercent != null
                ? `Deposit required (${money.depositPercent}%)`
                : "Deposit required"
            }
            value={formatMoneyFromCents(money.depositRequiredCents, money.currency)}
          />
        ) : null}
        {money.remainingBalanceCents != null ? (
          <MoneyRow
            label="Balance after deposit"
            value={formatMoneyFromCents(money.remainingBalanceCents, money.currency)}
          />
        ) : null}
        <MoneyRow label="Deposit received" value="Not paid" />
      </dl>
      {depositNote ? <p className="text-xs text-muted-foreground">{depositNote}</p> : null}
      {money.taxPricingIncomplete ? (
        <p className="text-xs text-warning" role="status">
          Tax is not finalized for this organization. This total is not a finalized payable amount.
        </p>
      ) : null}
    </section>
  );
}

function MoneyRow({
  label,
  value,
  strong = false,
}: {
  label: string;
  value: string;
  strong?: boolean;
}) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={strong ? "font-semibold tabular-nums" : "tabular-nums"}>{value}</dd>
    </div>
  );
}

function contextBanner(context: CustomerProposalExperience["context"]): string | null {
  switch (context) {
    case PROPOSAL_PRESENTATION_CONTEXTS.INTERNAL_DRAFT:
      return "Internal draft preview — not sent to the customer. Incomplete pricing may appear.";
    case PROPOSAL_PRESENTATION_CONTEXTS.INTERNAL_APPROVED:
      return "Internal approved preview — exact approved content. No customer link or delivery.";
    case PROPOSAL_PRESENTATION_CONTEXTS.SYNTHETIC_CUSTOMER:
      return "Synthetic customer experience — local/test only. No booking, payment, or email.";
    default:
      return null;
  }
}
