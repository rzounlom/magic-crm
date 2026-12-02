import { Button } from "@/components/ui/button";
import { formatMoneyFromCents } from "@/lib/event-planner/money";
import type { CustomerCheckoutAttemptView } from "@/server/services/proposal/checkout-service";
import { SYNTHETIC_PAYMENT_OUTCOMES } from "@/server/payments/payment-provider";
import { PROPOSAL_CHECKOUT_STATUSES } from "@/types/proposal";

type FormAction = (formData: FormData) => Promise<void>;

const HEADLINES: Record<string, string> = {
  [PROPOSAL_CHECKOUT_STATUSES.PAYMENT_PENDING]: "Complete your payment",
  [PROPOSAL_CHECKOUT_STATUSES.RESERVED]: "Your selection is reserved",
  [PROPOSAL_CHECKOUT_STATUSES.PAYMENT_VERIFIED]: "Payment received — finishing your booking",
  [PROPOSAL_CHECKOUT_STATUSES.CONFIRMED]: "Your event is booked",
  [PROPOSAL_CHECKOUT_STATUSES.RECONCILIATION_REQUIRED]: "Payment received — the venue will confirm",
  [PROPOSAL_CHECKOUT_STATUSES.FAILED]: "Checkout did not complete",
  [PROPOSAL_CHECKOUT_STATUSES.CANCELED]: "Checkout canceled",
  [PROPOSAL_CHECKOUT_STATUSES.EXPIRED]: "Reservation expired",
};

/**
 * Synthetic payment + checkout status page body. There are no card fields: the buttons post an
 * outcome choice and the server signs, verifies, and applies the event.
 */
export function CustomerCheckoutStatus({
  attempt,
  proposalPath,
  paymentAction,
  cancelAction,
}: {
  attempt: CustomerCheckoutAttemptView;
  proposalPath: string;
  paymentAction: FormAction;
  cancelAction: FormAction;
}) {
  const financials = attempt.financials;
  const money = (cents: number) => formatMoneyFromCents(cents, financials?.currency ?? "USD");
  const payable = attempt.status === PROPOSAL_CHECKOUT_STATUSES.PAYMENT_PENDING;
  const restartable =
    attempt.status === PROPOSAL_CHECKOUT_STATUSES.FAILED ||
    attempt.status === PROPOSAL_CHECKOUT_STATUSES.CANCELED ||
    attempt.status === PROPOSAL_CHECKOUT_STATUSES.EXPIRED;

  return (
    <div className="space-y-6" data-customer-checkout-status={attempt.status}>
      <p
        className="rounded-[var(--radius-control)] border border-border-subtle bg-muted/40 px-3 py-2 text-xs text-muted-foreground"
        role="status"
      >
        Synthetic test checkout — no real card is charged and no real payment is collected.
      </p>
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">
          {HEADLINES[attempt.status] ?? "Checkout"}
        </h1>
        {attempt.status === PROPOSAL_CHECKOUT_STATUSES.CONFIRMED && attempt.bookingNumber ? (
          <p className="text-sm text-foreground" data-customer-booking-number>
            Booking number {attempt.bookingNumber}. A confirmation was recorded for your email.
          </p>
        ) : null}
        {attempt.message ? <p className="text-sm text-muted-foreground">{attempt.message}</p> : null}
        {payable && attempt.holdExpiresAt ? (
          <p className="text-xs text-muted-foreground">
            Reserved until {new Date(attempt.holdExpiresAt).toLocaleTimeString()}.
          </p>
        ) : null}
      </header>

      {financials ? (
        <dl className="space-y-1 rounded-[var(--radius-card)] border border-border bg-surface p-4 text-sm" data-customer-checkout-summary>
          <Row label="Experience" value={money(financials.baseSubtotalCents)} />
          {financials.enhancements.map((row) => (
            <Row key={row.enhancementId} label={`${row.name} × ${row.quantity}`} value={money(row.extendedCents)} />
          ))}
          <Row label="Tax" value={money(financials.taxCents)} />
          <Row label="Event total" value={money(financials.totalCents)} strong />
          <Row
            label={attempt.status === PROPOSAL_CHECKOUT_STATUSES.CONFIRMED ? "Paid" : "Due today"}
            value={money(financials.amountDueTodayCents)}
            strong
          />
          <Row label="Remaining balance" value={money(financials.remainingBalanceCents)} />
        </dl>
      ) : null}

      {payable ? (
        <section className="space-y-3 rounded-[var(--radius-card)] border border-dashed border-border p-4" data-synthetic-payment>
          <h2 className="text-sm font-semibold text-foreground">Synthetic payment</h2>
          <p className="text-xs text-muted-foreground">Choose a test outcome. No payment details are collected.</p>
          <form action={paymentAction} className="flex flex-wrap gap-2">
            <Button type="submit" name="outcome" value={SYNTHETIC_PAYMENT_OUTCOMES.SUCCESS} variant="primary" size="md">
              Simulate successful payment
            </Button>
            <Button type="submit" name="outcome" value={SYNTHETIC_PAYMENT_OUTCOMES.FAILURE} variant="secondary" size="md">
              Simulate failed payment
            </Button>
            <Button type="submit" name="outcome" value={SYNTHETIC_PAYMENT_OUTCOMES.CANCEL} variant="ghost" size="md">
              Cancel payment
            </Button>
          </form>
        </section>
      ) : null}

      {attempt.status === PROPOSAL_CHECKOUT_STATUSES.RESERVED ? (
        <form action={cancelAction}>
          <Button type="submit" variant="ghost" size="sm">
            Release reservation
          </Button>
        </form>
      ) : null}

      <p className="text-sm">
        <a className="font-semibold text-primary underline" href={proposalPath}>
          {restartable ? "Back to proposal to try again" : "Back to proposal"}
        </a>
      </p>
    </div>
  );
}

function Row({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={strong ? "font-semibold tabular-nums" : "tabular-nums"}>{value}</dd>
    </div>
  );
}
