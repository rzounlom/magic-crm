import { describe, expect, it } from "vitest";

import { toProposalSetView } from "@/modules/proposals/workspace-model";
import {
  chronologicalInsertIndex,
  detectItineraryOverlaps,
  validateItineraryEntry,
  type ItineraryOverlapEntry,
} from "@/server/services/proposal/itinerary";

const valid = { kind: "ACTIVITY", title: "Bowling", startOffsetMinutes: 0, durationMinutes: 60 };

describe("itinerary validation", () => {
  it("accepts a valid entry", () => {
    expect(() => validateItineraryEntry(valid)).not.toThrow();
  });

  it.each([
    ["zero duration", { durationMinutes: 0 }],
    ["negative duration", { durationMinutes: -5 }],
    ["fractional duration", { durationMinutes: 1.5 }],
    ["fractional offset", { startOffsetMinutes: 10.5 }],
    ["blank title", { title: "   " }],
    ["unknown kind", { kind: "MEAL" }],
    ["offset out of range", { startOffsetMinutes: 99_999 }],
  ])("rejects %s", (_name, patch) => {
    expect(() => validateItineraryEntry({ ...valid, ...patch })).toThrowError(
      expect.objectContaining({ code: "ITINERARY_INVALID" }),
    );
  });

  it("rejects linking a non-billable entry to a priced line", () => {
    expect(() =>
      validateItineraryEntry({ ...valid, kind: "NON_BILLABLE", proposalLineItemId: "line-1" }),
    ).toThrowError(expect.objectContaining({ code: "ITINERARY_INVALID" }));
    expect(() => validateItineraryEntry({ ...valid, kind: "NON_BILLABLE" })).not.toThrow();
  });
});

describe("itinerary ordering", () => {
  it("inserts after the last entry that starts at or before", () => {
    const ordered = [{ startOffsetMinutes: 0 }, { startOffsetMinutes: 60 }, { startOffsetMinutes: 120 }];
    expect(chronologicalInsertIndex(ordered, -10)).toBe(0);
    expect(chronologicalInsertIndex(ordered, 60)).toBe(2);
    expect(chronologicalInsertIndex(ordered, 90)).toBe(2);
    expect(chronologicalInsertIndex(ordered, 500)).toBe(3);
  });

  it("keeps itinerary order independent of priced line sortOrder", () => {
    const line = (id: string, sortOrder: number) => ({
      id,
      origin: "CATALOG",
      name: id,
      description: null,
      quantity: 1,
      durationMinutes: null,
      unitLabel: null,
      unitPriceCents: 100,
      extendedCents: 100,
      pricingSource: "catalog",
      overrideReason: null,
      adhocReason: null,
      sortOrder,
    });
    const entry = (id: string, sortOrder: number, start: number) => ({
      id,
      kind: "ACTIVITY",
      title: id,
      description: null,
      startOffsetMinutes: start,
      durationMinutes: 30,
      proposalLineItemId: null,
      locationLabel: null,
      customerInstructions: null,
      internalNote: null,
      sortOrder,
    });
    const view = toProposalSetView({
      id: "s",
      inquiryId: "i",
      recommendedOptionId: null,
      options: [
        {
          id: "o",
          title: "A",
          customerDescription: null,
          internalNote: null,
          displayOrder: 0,
          currentRevisionId: "r",
          revisions: [
            {
              id: "r",
              revisionNumber: 1,
              status: "DRAFT",
              version: 1,
              currency: "USD",
              guestCount: 10,
              eventDate: null,
              startTime: "16:00",
              subtotalCents: 200,
              taxCents: 0,
              totalCents: 200,
              depositPercentSnapshot: 30,
              depositPreviewCents: 60,
              pricingSource: "catalog",
              lineItems: [line("L2", 1), line("L1", 0)],
              itineraryEntries: [entry("E3", 2, 120), entry("E1", 0, 0), entry("E2", 1, 60)],
            },
          ],
        },
      ],
    });
    const revision = view.options[0]!.revision!;
    expect(revision.lines.map((row) => row.id)).toEqual(["L1", "L2"]);
    expect(revision.itinerary.map((row) => row.id)).toEqual(["E1", "E2", "E3"]);
  });
});

describe("itinerary overlap detection", () => {
  const entry = (overrides: Partial<ItineraryOverlapEntry>): ItineraryOverlapEntry => ({
    id: "a",
    title: "A",
    startOffsetMinutes: 0,
    durationMinutes: 60,
    exclusiveResourceIds: [],
    exclusiveResourceTypeIds: [],
    ...overrides,
  });

  it("allows parallel entries with no exclusive resources", () => {
    const result = detectItineraryOverlaps([entry({ id: "a" }), entry({ id: "b", startOffsetMinutes: 30 })]);
    expect(result.hard).toHaveLength(0);
    expect(result.soft).toHaveLength(0);
  });

  it("flags a hard conflict for the same exclusive specific resource", () => {
    const result = detectItineraryOverlaps([
      entry({ id: "a", exclusiveResourceIds: ["room-1"] }),
      entry({ id: "b", startOffsetMinutes: 30, exclusiveResourceIds: ["room-1"] }),
    ]);
    expect(result.hard).toHaveLength(1);
  });

  it("flags only a soft warning for a shared exclusive resource type", () => {
    const result = detectItineraryOverlaps([
      entry({ id: "a", exclusiveResourceTypeIds: ["rt-room"] }),
      entry({ id: "b", startOffsetMinutes: 30, exclusiveResourceTypeIds: ["rt-room"] }),
    ]);
    expect(result.hard).toHaveLength(0);
    expect(result.soft).toHaveLength(1);
  });

  it("does not flag back-to-back entries", () => {
    const result = detectItineraryOverlaps([
      entry({ id: "a", exclusiveResourceIds: ["room-1"] }),
      entry({ id: "b", startOffsetMinutes: 60, exclusiveResourceIds: ["room-1"] }),
    ]);
    expect(result.hard).toHaveLength(0);
  });
});
