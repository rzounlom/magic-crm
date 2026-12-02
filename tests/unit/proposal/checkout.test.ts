import { describe, expect, it } from "vitest";

import {
  SYNTHETIC_PAYMENT_OUTCOMES,
  SyntheticPaymentProvider,
  createPaymentProvider,
  signPaymentPayload,
} from "@/server/payments/payment-provider";
import { computeCheckoutFinancials, readFinancialSnapshot } from "@/server/services/proposal/checkout-pricing";
import {
  buildCheckoutConfirmationEmail,
  checkoutHoldMinutes,
  evaluateAlternativeCheckoutEligibility,
  evaluateCheckoutEnvironment,
  isFullPaymentAllowed,
  toCustomerFinancials,
} from "@/server/services/proposal/checkout-service";
import {
  readSnapshotEnhancements,
  validateEnhancementLimits,
  type OptionalEnhancementSnapshot,
} from "@/server/services/proposal/optional-enhancements";
import { PROPOSAL_PRICING_SOURCES } from "@/types/proposal";

import { ORG_ID, syntheticEnv } from "./delivery-fixtures";

const SECRET = "synthetic-test-secret-0123456789";

function checkoutEnv(overrides: Record<string, string | undefined> = {}) {
  return syntheticEnv({
    MAGICCRM_SYNTHETIC_CHECKOUT: "1",
    MAGICCRM_SYNTHETIC_PAYMENT_SECRET: SECRET,
    ...overrides,
  });
}

function enhancement(overrides: Partial<OptionalEnhancementSnapshot> = {}): OptionalEnhancementSnapshot {
  return {
    id: "enh_1",
    productId: "prod_socks",
    name: "Grip socks",
    description: null,
    unitLabel: "each",
    unitPriceCents: 500,
    unitTaxCents: 40,
    pricingMethod: "FLAT",
    currency: "USD",
    minQuantity: 0,
    maxQuantity: 10,
    defaultQuantity: 0,
    durationMinutes: null,
    displayOrder: 0,
    taxTreatment: null,
    ...overrides,
  };
}

const BASE = { subtotalCents: 40_000, taxCents: 3_200, totalCents: 43_200 };

describe("synthetic payment provider", () => {
  it("verifies signed events and rejects tampering", () => {
    const provider = new SyntheticPaymentProvider(SECRET);
    const signed = provider.buildSignedEvent({
      sessionId: "synpay_1",
      organizationId: ORG_ID,
      checkoutAttemptId: "att_1",
      outcome: SYNTHETIC_PAYMENT_OUTCOMES.SUCCESS,
      amountCents: 1000,
      currency: "USD",
    });
    expect(provider.verifyEvent(signed.rawBody, signed.signature)?.providerEventId).toBe(signed.event.providerEventId);
    const tampered = signed.rawBody.replace('"amountCents":1000', '"amountCents":1');
    expect(provider.verifyEvent(tampered, signed.signature)).toBeNull();
    expect(provider.verifyEvent(signed.rawBody, null)).toBeNull();
    expect(provider.verifyEvent(signed.rawBody, signPaymentPayload(signed.rawBody, "another-secret-0123456789"))).toBeNull();
  });

  it("rejects malformed events even when signed", () => {
    const provider = new SyntheticPaymentProvider(SECRET);
    const body = JSON.stringify({ providerEventId: "x", provider: "stripe" });
    expect(provider.verifyEvent(body, signPaymentPayload(body, SECRET))).toBeNull();
  });

  it("fails closed in production, without a secret, or for non-synthetic providers", () => {
    expect(() => createPaymentProvider(checkoutEnv({ NODE_ENV: "production" }))).toThrow();
    expect(() => createPaymentProvider(checkoutEnv({ VERCEL_ENV: "production" }))).toThrow();
    expect(() => createPaymentProvider(checkoutEnv({ MAGICCRM_SYNTHETIC_PAYMENT_SECRET: undefined }))).toThrow();
    expect(() => createPaymentProvider(checkoutEnv({ MAGICCRM_SYNTHETIC_PAYMENT_SECRET: "short" }))).toThrow();
    expect(() => createPaymentProvider(checkoutEnv({ MAGICCRM_PAYMENT_PROVIDER: "stripe" }))).toThrow();
    expect(createPaymentProvider(checkoutEnv()).name).toBe("synthetic");
  });

  it("rejects non-positive session amounts", async () => {
    const provider = new SyntheticPaymentProvider(SECRET);
    await expect(
      provider.createSession({ organizationId: ORG_ID, checkoutAttemptId: "a", amountCents: 0, currency: "USD", expiresAt: null }),
    ).rejects.toThrow();
  });
});

describe("checkout environment", () => {
  it("is eligible only with every synthetic gate satisfied", () => {
    expect(evaluateCheckoutEnvironment(ORG_ID, checkoutEnv())).toEqual({ eligible: true });
  });

  it.each([
    [{ NODE_ENV: "production" }, "PRODUCTION_FORBIDDEN"],
    [{ MAGICCRM_RUNTIME_IDENTITY: "production" }, "PRODUCTION_FORBIDDEN"],
    [{ MAGICCRM_SYNTHETIC_PROPOSAL_EXPERIENCE: undefined }, "SYNTHETIC_DISABLED"],
    [{ MAGICCRM_SYNTHETIC_DELIVERY_ORGANIZATION_IDS: "org_other" }, "ORGANIZATION_NOT_IN_SYNTHETIC_SCOPE"],
    [{ MAGICCRM_SYNTHETIC_CHECKOUT: undefined }, "CHECKOUT_DISABLED"],
    [{ MAGICCRM_SYNTHETIC_PAYMENT_SECRET: undefined }, "PAYMENT_NOT_CONFIGURED"],
    [{ EMAIL_PROVIDER: "resend" }, "TRANSPORT_NOT_SYNTHETIC"],
  ])("blocks %o with %s", (overrides, code) => {
    const result = evaluateCheckoutEnvironment(ORG_ID, checkoutEnv(overrides));
    expect(result.eligible).toBe(false);
    expect(result.eligible ? null : result.code).toBe(code);
  });

  it("reads hold minutes and the full-payment allowlist from config", () => {
    expect(checkoutHoldMinutes({})).toBe(15);
    expect(checkoutHoldMinutes({ MAGICCRM_SYNTHETIC_CHECKOUT_HOLD_MINUTES: "5" })).toBe(5);
    expect(checkoutHoldMinutes({ MAGICCRM_SYNTHETIC_CHECKOUT_HOLD_MINUTES: "nope" })).toBe(15);
    expect(checkoutHoldMinutes({ MAGICCRM_SYNTHETIC_CHECKOUT_HOLD_MINUTES: "9999" })).toBe(120);
    expect(isFullPaymentAllowed(ORG_ID, {})).toBe(false);
    expect(isFullPaymentAllowed(ORG_ID, { MAGICCRM_SYNTHETIC_FULL_PAYMENT_ORGANIZATION_IDS: `x, ${ORG_ID}` })).toBe(true);
  });
});

describe("alternative checkout eligibility", () => {
  const ok = {
    revisionStatus: "SENT",
    hasApprovalSnapshot: true,
    pricingSource: PROPOSAL_PRICING_SOURCES.CATALOG,
    taxPricingIncomplete: false,
    requirementCount: 1,
  };

  it("allows approved live-catalog revisions with scheduled resources", () => {
    expect(evaluateAlternativeCheckoutEligibility(ok)).toEqual({ eligible: true });
  });

  it("blocks the approved plugin baseline", () => {
    const result = evaluateAlternativeCheckoutEligibility({
      ...ok,
      pricingSource: PROPOSAL_PRICING_SOURCES.APPROVED_PLUGIN_BASELINE,
    });
    expect(result.eligible ? null : result.code).toBe("APPROVED_BASELINE_BLOCKED");
  });

  it.each([
    [{ taxPricingIncomplete: true }, "PRICING_INCOMPLETE"],
    [{ pricingSource: PROPOSAL_PRICING_SOURCES.INCOMPLETE }, "PRICING_INCOMPLETE"],
    [{ requirementCount: 0 }, "NO_SCHEDULED_RESOURCES"],
    [{ hasApprovalSnapshot: false }, "NOT_APPROVED"],
    [{ revisionStatus: "DRAFT" }, "NOT_APPROVED"],
  ])("blocks %o with %s", (overrides, code) => {
    const result = evaluateAlternativeCheckoutEligibility({ ...ok, ...overrides });
    expect(result.eligible ? null : result.code).toBe(code);
  });
});

describe("checkout pricing", () => {
  it("adds selected enhancements and computes the deposit server-side", () => {
    const result = computeCheckoutFinancials({
      currency: "USD",
      base: BASE,
      depositPercent: 25,
      authorizedEnhancements: [enhancement()],
      selections: [{ enhancementId: "enh_1", quantity: 4 }],
      paymentOption: "DEPOSIT",
      fullPaymentAllowed: false,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.snapshot.enhancementsSubtotalCents).toBe(2_000);
    expect(result.snapshot.enhancementsTaxCents).toBe(160);
    expect(result.snapshot.totalCents).toBe(45_360);
    expect(result.snapshot.depositRequiredCents).toBe(11_340);
    expect(result.snapshot.amountDueTodayCents).toBe(11_340);
    expect(result.snapshot.remainingBalanceCents).toBe(34_020);
    expect(readFinancialSnapshot(JSON.parse(JSON.stringify(result.snapshot)))).toEqual(result.snapshot);
  });

  it("charges the full total only when allowed", () => {
    const input = {
      currency: "USD",
      base: BASE,
      depositPercent: 25,
      authorizedEnhancements: [],
      selections: [],
      paymentOption: "FULL" as const,
    };
    expect(computeCheckoutFinancials({ ...input, fullPaymentAllowed: false }).ok).toBe(false);
    const allowed = computeCheckoutFinancials({ ...input, fullPaymentAllowed: true });
    expect(allowed.ok && allowed.snapshot.amountDueTodayCents).toBe(43_200);
  });

  it.each([
    [[{ enhancementId: "enh_unknown", quantity: 1 }]],
    [[{ enhancementId: "enh_1", quantity: 11 }]],
    [[{ enhancementId: "enh_1", quantity: -1 }]],
    [[{ enhancementId: "enh_1", quantity: 1.5 }]],
    [[{ enhancementId: "enh_1", quantity: 1 }, { enhancementId: "enh_1", quantity: 2 }]],
  ])("rejects invalid selections %o", (selections) => {
    const result = computeCheckoutFinancials({
      currency: "USD",
      base: BASE,
      depositPercent: 25,
      authorizedEnhancements: [enhancement()],
      selections,
      paymentOption: "DEPOSIT",
      fullPaymentAllowed: false,
    });
    expect(result.ok).toBe(false);
  });

  it("rejects totals that do not reconcile or mixed currencies", () => {
    const common = {
      depositPercent: 25,
      selections: [],
      paymentOption: "DEPOSIT" as const,
      fullPaymentAllowed: false,
    };
    expect(
      computeCheckoutFinancials({ ...common, currency: "USD", base: { ...BASE, totalCents: 1 }, authorizedEnhancements: [] }).ok,
    ).toBe(false);
    expect(
      computeCheckoutFinancials({
        ...common,
        currency: "USD",
        base: BASE,
        authorizedEnhancements: [enhancement({ currency: "CAD" })],
      }).ok,
    ).toBe(false);
  });

  it("strips product ids from the customer financial view", () => {
    const result = computeCheckoutFinancials({
      currency: "USD",
      base: BASE,
      depositPercent: 25,
      authorizedEnhancements: [enhancement()],
      selections: [{ enhancementId: "enh_1", quantity: 1 }],
      paymentOption: "DEPOSIT",
      fullPaymentAllowed: false,
    });
    if (!result.ok) throw new Error(result.reason);
    expect(JSON.stringify(toCustomerFinancials(result.snapshot))).not.toContain("productId");
  });
});

describe("optional enhancement snapshot", () => {
  it("validates quantity limits", () => {
    expect(validateEnhancementLimits({ minQuantity: 0, maxQuantity: 5, defaultQuantity: 0 })).toBeNull();
    expect(validateEnhancementLimits({ minQuantity: 3, maxQuantity: 2, defaultQuantity: 2 })).not.toBeNull();
    expect(validateEnhancementLimits({ minQuantity: 0, maxQuantity: 5, defaultQuantity: 6 })).not.toBeNull();
    expect(validateEnhancementLimits({ minQuantity: 0, maxQuantity: 0, defaultQuantity: 0 })).not.toBeNull();
    expect(validateEnhancementLimits({ minQuantity: 0, maxQuantity: 51, defaultQuantity: 0 })).not.toBeNull();
  });

  it("reads frozen enhancements and drops malformed rows", () => {
    const rows = readSnapshotEnhancements({
      optionalEnhancements: [enhancement(), { id: "bad", unitPriceCents: "free" }],
    });
    expect(rows).toEqual([enhancement()]);
    expect(readSnapshotEnhancements(null)).toEqual([]);
    expect(readSnapshotEnhancements({ optionalEnhancements: "nope" })).toEqual([]);
  });
});

describe("confirmation email", () => {
  it("escapes customer-controlled content and labels the booking synthetic", () => {
    const email = buildCheckoutConfirmationEmail({
      businessName: "Venue <script>",
      greetingName: "Ana & Co",
      bookingNumber: "BK-1001",
      eventDate: "2027-03-01",
      startTime: "14:00",
      financials: {
        schemaVersion: 1,
        currency: "USD",
        baseSubtotalCents: 1000,
        baseTaxCents: 0,
        baseTotalCents: 1000,
        enhancementsSubtotalCents: 0,
        enhancementsTaxCents: 0,
        subtotalCents: 1000,
        taxCents: 0,
        feeCents: 0,
        totalCents: 1000,
        depositPercent: 25,
        depositRequiredCents: 250,
        paymentOption: "DEPOSIT",
        amountDueTodayCents: 250,
        remainingBalanceCents: 750,
        enhancements: [],
      },
    });
    expect(email.subject).toContain("BK-1001");
    expect(email.text).toContain("synthetic");
    expect(email.html).not.toContain("<script>");
    expect(email.html).toContain("Ana &amp; Co");
  });
});
