import { describe, expect, it } from "vitest";

import {
  computeAvailabilityFingerprint,
  isAvailabilityCurrent,
  mutationInvalidatesAvailability,
  staleAvailabilityData,
} from "@/server/services/proposal/availability";
import {
  PROPOSAL_NON_RESOURCE_MUTATIONS,
  PROPOSAL_RESOURCE_MUTATIONS,
} from "@/types/proposal";

describe("availability staleness rules", () => {
  it.each(Object.values(PROPOSAL_RESOURCE_MUTATIONS))("invalidates on %s", (mutation) => {
    expect(mutationInvalidatesAvailability(mutation)).toBe(true);
  });

  it.each(Object.values(PROPOSAL_NON_RESOURCE_MUTATIONS))("does not invalidate on %s", (mutation) => {
    expect(mutationInvalidatesAvailability(mutation)).toBe(false);
  });

  it("marks a previously checked revision STALE but leaves unchecked ones alone", () => {
    expect(staleAvailabilityData("AVAILABLE")).toEqual({ availabilityStatus: "STALE" });
    expect(staleAvailabilityData("UNAVAILABLE")).toEqual({ availabilityStatus: "STALE" });
    expect(staleAvailabilityData(null)).toEqual({});
    expect(staleAvailabilityData("UNCHECKED")).toEqual({});
  });

  it("is current only when AVAILABLE/PARTIAL and the fingerprint matches", () => {
    const fingerprint = computeAvailabilityFingerprint({
      resourceFingerprint: "r",
      eventDate: "2027-01-09",
      startTime: "16:00",
      eventDurationMinutes: 60,
      guestCount: 10,
      locationId: "loc",
    });
    expect(isAvailabilityCurrent({ status: "AVAILABLE", storedFingerprint: fingerprint, currentFingerprint: fingerprint })).toBe(true);
    expect(isAvailabilityCurrent({ status: "PARTIAL", storedFingerprint: fingerprint, currentFingerprint: fingerprint })).toBe(true);
    expect(isAvailabilityCurrent({ status: "STALE", storedFingerprint: fingerprint, currentFingerprint: fingerprint })).toBe(false);
    expect(isAvailabilityCurrent({ status: "UNAVAILABLE", storedFingerprint: fingerprint, currentFingerprint: fingerprint })).toBe(false);
    expect(isAvailabilityCurrent({ status: "AVAILABLE", storedFingerprint: "old", currentFingerprint: fingerprint })).toBe(false);
  });

  it("changes the availability fingerprint when time or guests change", () => {
    const base = {
      resourceFingerprint: "r",
      eventDate: "2027-01-09",
      startTime: "16:00",
      eventDurationMinutes: 60,
      guestCount: 10,
      locationId: "loc",
    };
    const original = computeAvailabilityFingerprint(base);
    expect(computeAvailabilityFingerprint({ ...base })).toBe(original);
    expect(computeAvailabilityFingerprint({ ...base, startTime: "17:00" })).not.toBe(original);
    expect(computeAvailabilityFingerprint({ ...base, guestCount: 11 })).not.toBe(original);
  });
});
