import { describe, expect, it } from "vitest";

import {
  fingerprintProposalResources,
  resolveProposalEventDurationMinutes,
  stableHash,
  stableJson,
} from "@/server/services/proposal/resources";
import type { PlanResourceRequirement } from "@/types/resource-schedule";

function requirement(overrides: Partial<PlanResourceRequirement> = {}): PlanResourceRequirement {
  return {
    knowledgeItemId: "p1",
    knowledgeItemName: "Bowling",
    productId: "p1",
    resourceTypeId: "rt1",
    resourceTypeSlug: "lane",
    resourceTypeName: "Lane",
    quantityRule: "FIXED",
    quantity: 2,
    guestsPerUnit: null,
    durationMinutes: 60,
    inventoryConfigured: true,
    requiresStaffConfiguration: false,
    ...overrides,
  } as PlanResourceRequirement;
}

describe("proposal resource fingerprint", () => {
  it("serializes objects with sorted keys", () => {
    expect(stableJson({ b: 1, a: { d: 2, c: 3 } })).toBe(stableJson({ a: { c: 3, d: 2 }, b: 1 }));
    expect(stableHash({ a: 1, b: 2 })).toBe(stableHash({ b: 2, a: 1 }));
    expect(stableHash({ a: 1 })).not.toBe(stableHash({ a: 2 }));
  });

  it("is stable across requirement order and display names", () => {
    const a = requirement();
    const b = requirement({ resourceTypeId: "rt2", resourceTypeSlug: "room", quantity: 1 });
    const first = fingerprintProposalResources({ requirements: [a, b], unmappedLines: [] });
    const second = fingerprintProposalResources({
      requirements: [{ ...b, resourceTypeName: "Renamed" }, { ...a, knowledgeItemName: "Other label" }],
      unmappedLines: [],
    });
    expect(first).toBe(second);
  });

  it("changes when a requirement quantity, window, or unmapped line changes", () => {
    const base = fingerprintProposalResources({ requirements: [requirement()], unmappedLines: [] });
    expect(
      fingerprintProposalResources({ requirements: [requirement({ quantity: 3 })], unmappedLines: [] }),
    ).not.toBe(base);
    expect(
      fingerprintProposalResources({
        requirements: [requirement({ windowStartTime: "16:00", windowEndTime: "17:00" })],
        unmappedLines: [],
      }),
    ).not.toBe(base);
    expect(
      fingerprintProposalResources({
        requirements: [requirement()],
        unmappedLines: [{ lineId: "l1", name: "VIP host", reason: "ADHOC_NO_MAPPING" }],
      }),
    ).not.toBe(base);
  });
});

describe("proposal event duration", () => {
  it("never treats guest count as a duration", () => {
    const duration = resolveProposalEventDurationMinutes({
      startTime: "16:00",
      lineDurations: [null],
      fallbackDurationMinutes: null,
    });
    expect(duration).toBe(60);
  });

  it("uses the longest of end time, itinerary span, and line durations", () => {
    expect(
      resolveProposalEventDurationMinutes({
        startTime: "16:00",
        endTime: "18:00",
        lineDurations: [90],
        itineraryEntries: [{ proposalLineItemId: null, startOffsetMinutes: 60, durationMinutes: 120 }],
      }),
    ).toBe(180);
  });

  it("falls back to the inquiry duration when nothing else supplies one", () => {
    expect(
      resolveProposalEventDurationMinutes({
        startTime: null,
        lineDurations: [],
        fallbackDurationMinutes: 150,
      }),
    ).toBe(150);
  });
});
