"use client";

import { useActionState, useEffect, useState, useTransition } from "react";

import { Button } from "@/components/ui/button";
import { formatMoneyFromCents } from "@/lib/event-planner/money";
import { SYNTHETIC_CHECKOUT_POLICY } from "@/modules/proposals/checkout-policy";
import type { CustomerOptionalEnhancement } from "@/modules/proposals/customer-contract";
import type {
  ProposalCheckoutQuoteResult,
  ProposalCheckoutStartState,
} from "@/server/actions/proposal-checkout";
import type { CheckoutEnhancementSelection } from "@/server/services/proposal/checkout-pricing";
import type { CheckoutEligibility } from "@/server/services/proposal/checkout-service";
import { PROPOSAL_CHECKOUT_PAYMENT_OPTIONS, type ProposalCheckoutPaymentOption } from "@/types/proposal";

export type CustomerCheckoutQuoteAction = (input: {
  optionId: string;
  selections: CheckoutEnhancementSelection[];
  paymentOption: string;
}) => Promise<ProposalCheckoutQuoteResult>;

export type CustomerCheckoutStartAction = (
  previous: ProposalCheckoutStartState,
  formData: FormData,
) => Promise<ProposalCheckoutStartState>;

export type CustomerCheckoutPanelProps = {
  optionId: string;
  eligibility: CheckoutEligibility;
  enhancements: CustomerOptionalEnhancement[];
  fullPaymentAllowed: boolean;
  holdMinutes: number;
  activeAttemptPath: string | null;
  quoteAction: CustomerCheckoutQuoteAction;
  startAction: CustomerCheckoutStartAction;
};

function newIdempotencyKey(): string {
  return crypto.randomUUID().replace(/-/g, "");
}

/**
 * Customer checkout panel. Quantities and payment choice are inputs only; every amount shown comes
 * from the server quote. Starting checkout reserves the selection and opens the synthetic payment page.
 */
export function CustomerProposalCheckoutPanel(props: CustomerCheckoutPanelProps) {
  const { optionId, eligibility, enhancements, fullPaymentAllowed, holdMinutes, quoteAction, startAction } = props;
  const [quantities, setQuantities] = useState<Record<string, number>>(() =>
    Object.fromEntries(enhancements.map((row) => [row.enhancementId, row.defaultQuantity])),
  );
  const [paymentOption, setPaymentOption] = useState<ProposalCheckoutPaymentOption>(
    PROPOSAL_CHECKOUT_PAYMENT_OPTIONS.DEPOSIT,
  );
  const [quote, setQuote] = useState<ProposalCheckoutQuoteResult | null>(null);
  const [quoting, startQuote] = useTransition();
  const [state, formAction, starting] = useActionState(startAction, { status: "idle" });
  const [idempotencyKey, setIdempotencyKey] = useState(newIdempotencyKey);
  const [lastState, setLastState] = useState(state);

  if (state !== lastState) {
    setLastState(state);
    if (state.status === "error") {
      setIdempotencyKey(newIdempotencyKey());
    }
  }

  const selections: CheckoutEnhancementSelection[] = enhancements.map((row) => ({
    enhancementId: row.enhancementId,
    quantity: quantities[row.enhancementId] ?? row.defaultQuantity,
  }));
  const selectionKey = JSON.stringify(selections);

  useEffect(() => {
    if (!eligibility.eligible) {
      return;
    }
    startQuote(async () => {
      const parsed = JSON.parse(selectionKey) as CheckoutEnhancementSelection[];
      setQuote(await quoteAction({ optionId, selections: parsed, paymentOption }));
    });
  }, [eligibility.eligible, optionId, paymentOption, quoteAction, selectionKey]);

  if (!eligibility.eligible) {
    return (
      <p className="text-sm text-muted-foreground" data-customer-checkout-ineligible={eligibility.code}>
        {eligibility.message}
      </p>
    );
  }

  if (props.activeAttemptPath) {
    return (
      <p className="text-sm text-foreground" data-customer-checkout-active>
        You already have a checkout in progress.{" "}
        <a className="font-semibold text-primary underline" href={props.activeAttemptPath}>
          Continue checkout
        </a>
      </p>
    );
  }

  const financials = quote?.status === "ok" ? quote.financials : null;

  return (
    <form action={formAction} className="space-y-4" data-customer-checkout-form>
      <input type="hidden" name="optionId" value={optionId} />
      <input type="hidden" name="idempotencyKey" value={idempotencyKey} />
      <input type="hidden" name="policyVersion" value={SYNTHETIC_CHECKOUT_POLICY.version} />

      {enhancements.length > 0 ? (
        <fieldset className="space-y-2" data-customer-checkout-enhancements>
          <legend className="text-sm font-semibold text-foreground">Add optional enhancements</legend>
          {enhancements.map((row) => (
            <label key={row.enhancementId} className="flex items-center justify-between gap-3 text-sm">
              <span>
                <span className="font-medium">{row.name}</span>
                <span className="text-muted-foreground">
                  {" "}
                  · {formatMoneyFromCents(row.unitPriceCents, row.currency)}
                  {row.unitLabel ? ` ${row.unitLabel}` : ""}
                </span>
              </span>
              <select
                name={`enhancement:${row.enhancementId}`}
                value={quantities[row.enhancementId] ?? row.defaultQuantity}
                onChange={(event) =>
                  setQuantities((current) => ({ ...current, [row.enhancementId]: Number(event.target.value) }))
                }
                className="rounded-[var(--radius-control)] border border-border bg-background px-2 py-1 text-sm"
                data-enhancement-quantity={row.enhancementId}
              >
                {Array.from({ length: row.maxQuantity - row.minQuantity + 1 }, (_, index) => row.minQuantity + index).map(
                  (quantity) => (
                    <option key={quantity} value={quantity}>
                      {quantity}
                    </option>
                  ),
                )}
              </select>
            </label>
          ))}
        </fieldset>
      ) : null}

      <fieldset className="space-y-1 text-sm" data-customer-checkout-payment-option>
        <legend className="text-sm font-semibold text-foreground">Payment today</legend>
        <label className="flex items-center gap-2">
          <input
            type="radio"
            name="paymentOption"
            value={PROPOSAL_CHECKOUT_PAYMENT_OPTIONS.DEPOSIT}
            checked={paymentOption === PROPOSAL_CHECKOUT_PAYMENT_OPTIONS.DEPOSIT}
            onChange={() => setPaymentOption(PROPOSAL_CHECKOUT_PAYMENT_OPTIONS.DEPOSIT)}
          />
          Pay the deposit
        </label>
        {fullPaymentAllowed ? (
          <label className="flex items-center gap-2">
            <input
              type="radio"
              name="paymentOption"
              value={PROPOSAL_CHECKOUT_PAYMENT_OPTIONS.FULL}
              checked={paymentOption === PROPOSAL_CHECKOUT_PAYMENT_OPTIONS.FULL}
              onChange={() => setPaymentOption(PROPOSAL_CHECKOUT_PAYMENT_OPTIONS.FULL)}
            />
            Pay in full
          </label>
        ) : null}
      </fieldset>

      <dl className="space-y-1 border-t border-border-subtle pt-3 text-sm" data-customer-checkout-summary aria-busy={quoting}>
        {financials ? (
          <>
            <SummaryRow label="Experience" value={formatMoneyFromCents(financials.baseSubtotalCents, financials.currency)} />
            {financials.enhancements.map((row) => (
              <SummaryRow
                key={row.enhancementId}
                label={`${row.name} × ${row.quantity}`}
                value={formatMoneyFromCents(row.extendedCents, financials.currency)}
              />
            ))}
            <SummaryRow label="Tax" value={formatMoneyFromCents(financials.taxCents, financials.currency)} />
            <SummaryRow label="Event total" value={formatMoneyFromCents(financials.totalCents, financials.currency)} strong />
            <SummaryRow
              label="Due today"
              value={formatMoneyFromCents(financials.amountDueTodayCents, financials.currency)}
              strong
            />
            <SummaryRow
              label="Remaining balance"
              value={formatMoneyFromCents(financials.remainingBalanceCents, financials.currency)}
            />
          </>
        ) : quote?.status === "error" ? (
          <p className="text-sm text-destructive" role="alert">
            {quote.message}
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">Calculating…</p>
        )}
      </dl>

      <div className="rounded-[var(--radius-control)] border border-border-subtle bg-muted/30 p-3 text-xs" data-customer-checkout-policy>
        <p className="font-semibold text-foreground">{SYNTHETIC_CHECKOUT_POLICY.title}</p>
        {SYNTHETIC_CHECKOUT_POLICY.paragraphs.map((paragraph) => (
          <p key={paragraph} className="mt-1 text-muted-foreground">
            {paragraph}
          </p>
        ))}
        <label className="mt-2 flex items-center gap-2 text-sm text-foreground">
          <input type="checkbox" name="policyAccepted" required />I have read and accept these test terms
        </label>
      </div>

      <Button type="submit" variant="primary" size="md" disabled={!financials || quoting || starting}>
        {starting ? "Reserving…" : "Reserve and continue to payment"}
      </Button>
      <p className="text-xs text-muted-foreground">
        Your selection is held for {holdMinutes} minutes while you complete payment.
      </p>
      {state.status === "error" ? (
        <p className="text-sm text-destructive" role="alert" data-customer-checkout-error>
          {state.message}
        </p>
      ) : null}
    </form>
  );
}

function SummaryRow({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={strong ? "font-semibold tabular-nums" : "tabular-nums"}>{value}</dd>
    </div>
  );
}
