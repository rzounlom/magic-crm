import { describe, expect, it } from "vitest";

import {
  isRevisionEditable,
  isWpBaselineRevision,
  moveItem,
  revisionBalanceCents,
  toCatalogProductView,
  toProposalSetView,
} from "@/modules/proposals/workspace-model";

function line(id: string, sortOrder: number, origin = "CATALOG") {
  return {
    id,
    origin,
    name: `Line ${id}`,
    description: null,
    quantity: 1,
    durationMinutes: null,
    unitLabel: null,
    unitPriceCents: 1000,
    extendedCents: 1000,
    pricingSource: "catalog",
    overrideReason: null,
    adhocReason: null,
    sortOrder,
  };
}

function revision(id: string, lines: ReturnType<typeof line>[]) {
  return {
    id,
    revisionNumber: 1,
    status: "DRAFT",
    version: 3,
    currency: "USD",
    guestCount: 20,
    eventDate: new Date("2027-01-09T00:00:00.000Z"),
    startTime: "16:00",
    subtotalCents: 2000,
    taxCents: 0,
    totalCents: 2000,
    depositPercentSnapshot: 50,
    depositPreviewCents: 1000,
    pricingSource: "catalog",
    lineItems: lines,
  };
}

describe("proposal workspace model", () => {
  it("serializes sets with ordered options, lines, ISO dates, and the recommended flag", () => {
    const view = toProposalSetView({
      id: "set1",
      inquiryId: "inq1",
      recommendedOptionId: "o2",
      options: [
        {
          id: "o2",
          title: "Second",
          customerDescription: null,
          internalNote: null,
          displayOrder: 1,
          currentRevisionId: "r2",
          revisions: [revision("r2", [line("b", 1), line("a", 0, "ADHOC")])],
        },
        {
          id: "o1",
          title: "First",
          customerDescription: "desc",
          internalNote: null,
          displayOrder: 0,
          currentRevisionId: null,
          revisions: [revision("r1", [])],
        },
      ],
    });

    expect(view.options.map((option) => option.id)).toEqual(["o1", "o2"]);
    expect(view.options[1]?.isRecommended).toBe(true);
    expect(view.options[0]?.isRecommended).toBe(false);
    // Falls back to the newest revision when currentRevisionId is not set.
    expect(view.options[0]?.revision?.id).toBe("r1");
    const second = view.options[1]?.revision;
    expect(second?.eventDate).toBe("2027-01-09");
    expect(second?.lines.map((entry) => entry.id)).toEqual(["a", "b"]);
    expect(second?.lines[0]?.origin).toBe("ADHOC");
    expect(JSON.parse(JSON.stringify(view))).toEqual(view);
  });

  it("derives balance from the saved deposit preview, never inventing one", () => {
    const view = toProposalSetView({
      id: "s",
      inquiryId: "i",
      recommendedOptionId: null,
      options: [
        {
          id: "o",
          title: "T",
          customerDescription: null,
          internalNote: null,
          displayOrder: 0,
          currentRevisionId: "r",
          revisions: [revision("r", [])],
        },
      ],
    });
    const rev = view.options[0]!.revision!;
    expect(revisionBalanceCents(rev)).toBe(1000);
    expect(revisionBalanceCents({ ...rev, depositPreviewCents: null })).toBeNull();
    expect(isRevisionEditable(rev)).toBe(true);
    expect(isRevisionEditable({ ...rev, status: "APPROVED" })).toBe(false);
    expect(isWpBaselineRevision({ ...rev, pricingSource: "approved_plugin_baseline" })).toBe(true);
  });

  it("moves items without mutating input and ignores out-of-range moves", () => {
    const input = ["a", "b", "c"];
    expect(moveItem(input, 0, 2)).toEqual(["b", "c", "a"]);
    expect(moveItem(input, 2, 0)).toEqual(["c", "a", "b"]);
    expect(moveItem(input, 1, 5)).toEqual(["a", "b", "c"]);
    expect(input).toEqual(["a", "b", "c"]);
  });

  it("maps catalog products to a reference rate without pricing them", () => {
    const view = toCatalogProductView({
      id: "p",
      slug: "pizza",
      name: "Pizza",
      kind: "FOOD",
      shortDescription: null,
      durationMinutes: null,
      category: { id: "c", name: "Food" },
      prices: [
        { strategy: "FOOD_PER_PERSON", amountCents: 1299, unitLabel: null, active: true },
      ],
    });
    expect(view.referenceCents).toBe(1299);
    expect(view.referenceUnit).toBe("per person");
    expect(
      toCatalogProductView({
        id: "p",
        slug: "x",
        name: "X",
        kind: "ADD_ON",
        shortDescription: null,
        durationMinutes: null,
        category: { id: "c", name: "Food" },
        prices: [],
      }).referenceCents,
    ).toBeNull();
  });
});

describe("tax display and itinerary clock helpers", () => {
  it("never shows unresolved or disabled tax as a dollar amount", async () => {
    const { taxDisplay } = await import("@/modules/proposals/workspace-model");
    expect(taxDisplay({ taxState: "UNRESOLVED", taxPricingIncomplete: true, taxChargeable: false })).toMatchObject({
      kind: "text",
      value: "Not calculated",
    });
    expect(taxDisplay({ taxState: "DISABLED", taxPricingIncomplete: false, taxChargeable: false })).toMatchObject({
      kind: "text",
      value: "Not included",
    });
    expect(taxDisplay({ taxState: "RESOLVED", taxPricingIncomplete: false, taxChargeable: false })).toMatchObject({
      kind: "text",
      value: "Not collected",
    });
    expect(taxDisplay({ taxState: "RESOLVED", taxPricingIncomplete: false, taxChargeable: true })).toEqual({
      kind: "amount",
    });
    expect(taxDisplay({ taxState: null, taxPricingIncomplete: false, taxChargeable: false })).toEqual({
      kind: "amount",
    });
  });

  it("converts between wall clock and offsets", async () => {
    const { clockToItineraryOffset, itineraryClock } = await import("@/modules/proposals/workspace-model");
    expect(itineraryClock("16:00", 90)).toBe("17:30");
    expect(itineraryClock(null, 90)).toBeNull();
    expect(clockToItineraryOffset("16:00", "17:30")).toBe(90);
    expect(clockToItineraryOffset("23:00", "00:30")).toBe(90);
    expect(clockToItineraryOffset(null, "17:30")).toBeNull();
  });

  it("maps stored availability JSON safely", async () => {
    const { mapAvailability } = await import("@/modules/proposals/workspace-model");
    const view = mapAvailability({
      availabilityStatus: "STALE",
      availabilityCheckedAt: new Date("2027-01-01T00:00:00Z"),
      availabilityResult: { reasons: ["a", 5, "b"], note: "n" },
    });
    expect(view).toEqual({
      status: "STALE",
      checkedAt: "2027-01-01T00:00:00.000Z",
      reasons: ["a", "b"],
      note: "n",
    });
    expect(mapAvailability({ availabilityStatus: "bogus" }).status).toBe("UNCHECKED");
  });
});
