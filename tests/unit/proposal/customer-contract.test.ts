import { describe, expect, it } from "vitest";

import {
  CUSTOMER_PROPOSAL_FORBIDDEN_KEYS,
  assertCustomerSafePayload,
  buildMoney,
  comparisonHighlights,
  isApprovedRevisionStatus,
  mapItineraryForCustomer,
  pricePerGuestCents,
  remainingBalanceCents,
} from "@/modules/proposals/customer-contract";
import { isSyntheticProposalExperienceEnabled } from "@/server/services/proposal/customer-presentation";

describe("customer proposal contract", () => {
  it("computes per-guest and remaining balance in cents", () => {
    expect(pricePerGuestCents(10_000, 10)).toBe(1_000);
    expect(pricePerGuestCents(10_000, null)).toBeNull();
    expect(remainingBalanceCents(10_000, 2_500)).toBe(7_500);
  });

  it("builds money without inventing fees or deposit received", () => {
    const money = buildMoney({
      currency: "USD",
      subtotalCents: 10_000,
      taxCents: 0,
      totalCents: 10_000,
      depositPercent: 25,
      depositPreviewCents: 2_500,
      guestCount: 10,
      taxPricingIncomplete: false,
    });
    expect(money.depositReceived).toBe(false);
    expect(money.feesSupported).toBe(false);
    expect(money.pricePerGuestCents).toBe(1_000);
    expect(money.remainingBalanceCents).toBe(7_500);
  });

  it("maps itinerary without accepting internal notes", () => {
    const rows = mapItineraryForCustomer({
      startTime: "14:00",
      entries: [
        {
          kind: "NON_BILLABLE",
          title: "Arrival",
          description: null,
          startOffsetMinutes: 0,
          durationMinutes: 15,
          locationLabel: "Lobby",
          customerInstructions: "Check in at the desk",
        },
      ],
    });
    expect(rows[0]?.startsAt).toBe("14:00");
    expect(rows[0]?.endsAt).toBe("14:15");
    expect(JSON.stringify(rows)).not.toMatch(/internalNote/);
  });

  it("detects forbidden keys in nested payloads", () => {
    const violations = assertCustomerSafePayload({
      title: "ok",
      nested: { overrideReason: "secret", lines: [{ productId: "p1" }] },
    });
    expect(violations.some((path) => path.includes("overrideReason"))).toBe(true);
    expect(violations.some((path) => path.includes("productId"))).toBe(true);
    for (const key of CUSTOMER_PROPOSAL_FORBIDDEN_KEYS) {
      expect(assertCustomerSafePayload({ [key]: true }).length).toBeGreaterThan(0);
    }
  });

  it("recognizes approved statuses and comparison highlights", () => {
    expect(isApprovedRevisionStatus("APPROVED")).toBe(true);
    expect(isApprovedRevisionStatus("DRAFT")).toBe(false);
    expect(
      comparisonHighlights(
        [
          {
            name: "Bowling",
            description: null,
            quantity: 1,
            durationMinutes: 60,
            unitPriceCents: 100,
            extendedCents: 100,
            origin: "catalog",
          },
          {
            name: "Pizza",
            description: null,
            quantity: 2,
            durationMinutes: null,
            unitPriceCents: 50,
            extendedCents: 100,
            origin: "catalog",
          },
        ],
        1,
      ),
    ).toEqual(["Bowling"]);
  });

  it("fail-closes synthetic experience in production", () => {
    expect(
      isSyntheticProposalExperienceEnabled({
        NODE_ENV: "production",
        MAGICCRM_SYNTHETIC_PROPOSAL_EXPERIENCE: "1",
      }),
    ).toBe(false);
    expect(
      isSyntheticProposalExperienceEnabled({
        VERCEL_ENV: "production",
        MAGICCRM_SYNTHETIC_PROPOSAL_EXPERIENCE: "1",
      }),
    ).toBe(false);
    expect(
      isSyntheticProposalExperienceEnabled({
        NODE_ENV: "development",
        MAGICCRM_SYNTHETIC_PROPOSAL_EXPERIENCE: "1",
      }),
    ).toBe(true);
    expect(
      isSyntheticProposalExperienceEnabled({
        NODE_ENV: "development",
      }),
    ).toBe(false);
  });
});
