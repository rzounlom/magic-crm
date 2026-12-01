import { describe, expect, it } from "vitest";

import { recalculateProposalMoney, totalsEqual } from "@/server/services/proposal/recalc";

describe("proposal recalculateProposalMoney", () => {
  it("sums extended cents and applies tenant deposit percent", () => {
    const money = recalculateProposalMoney({
      lines: [{ extendedCents: 40000 }, { extendedCents: 20000 }],
      depositPercent: 25,
    });
    expect(money.subtotalCents).toBe(60000);
    expect(money.taxCents).toBe(0);
    expect(money.totalCents).toBe(60000);
    expect(money.depositPercentSnapshot).toBe(25);
    expect(money.depositPreviewCents).toBe(15000);
  });

  it("defaults invalid deposit percent to schema default 30", () => {
    const money = recalculateProposalMoney({
      lines: [{ extendedCents: 10000 }],
      depositPercent: null,
    });
    expect(money.depositPercentSnapshot).toBe(30);
    expect(money.depositPreviewCents).toBe(3000);
  });

  it("treats reorder as money-neutral via totalsEqual", () => {
    const a = { subtotalCents: 10, taxCents: 0, totalCents: 10 };
    expect(totalsEqual(a, { ...a })).toBe(true);
    expect(totalsEqual(a, { ...a, totalCents: 11 })).toBe(false);
  });
});
