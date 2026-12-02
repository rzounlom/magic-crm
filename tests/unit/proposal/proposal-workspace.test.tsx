/** @vitest-environment jsdom */

import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { ProposalWorkspace } from "@/components/layout/proposal/proposal-workspace";
import type { ProposalSetView } from "@/modules/proposals/workspace-model";

const refresh = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh, push: vi.fn() }),
  unstable_rethrow: () => undefined,
}));

const ok = { ok: true as const };
vi.mock("@/server/actions/proposals", () => ({
  addCatalogLineItemAction: vi.fn(async () => ok),
  archiveProposalOptionAction: vi.fn(async () => ok),
  createProposalOptionAction: vi.fn(async () => ok),
  duplicateProposalOptionAction: vi.fn(async () => ok),
  getProposalCustomerPreviewAction: vi.fn(async () => ({ ok: false, message: "n/a" })),
  getProposalCustomerExperienceAction: vi.fn(async () => ({ ok: false, message: "n/a" })),
  removeProposalLineAction: vi.fn(async () => ok),
  reorderProposalLinesAction: vi.fn(async () => ok),
  reorderProposalOptionsAction: vi.fn(async () => ok),
  setRecommendedProposalOptionAction: vi.fn(async () => ok),
  startProposalAction: vi.fn(async () => ok),
  updateCatalogLineQuantityAction: vi.fn(async () => ok),
  updateProposalOptionAction: vi.fn(async () => ok),
  addItineraryEntryAction: vi.fn(async () => ok),
  updateItineraryEntryAction: vi.fn(async () => ok),
  removeItineraryEntryAction: vi.fn(async () => ok),
  reorderItineraryEntriesAction: vi.fn(async () => ok),
  checkProposalAvailabilityAction: vi.fn(async () => ok),
  approveProposalRevisionAction: vi.fn(async () => ok),
  recalculateProposalTotalsAction: vi.fn(async () => ok),
  getProposalOpsSummaryAction: vi.fn(async () => ({ ok: false, message: "n/a" })),
  addAdhocProposalLineAction: vi.fn(async () => ok),
  overrideProposalLinePriceAction: vi.fn(async () => ok),
  searchProposalCatalogAction: vi.fn(async () => ({
    ok: true,
    products: [],
    categories: [],
  })),
}));

vi.mock("@/server/actions/proposal-delivery", () => ({
  getProposalDeliveryStateAction: vi.fn(async () => ({ ok: false, message: "n/a" })),
  previewProposalDeliveryEmailAction: vi.fn(async () => ({ ok: false, message: "n/a" })),
  prepareProposalDeliveryAction: vi.fn(async () => ok),
  issueSyntheticProposalDeliveryAction: vi.fn(async () => ok),
  revokeProposalDeliveryAction: vi.fn(async () => ok),
  respondToProposalRequestAction: vi.fn(async () => ok),
  resolveProposalRequestAction: vi.fn(async () => ok),
  createDraftFromIssuedProposalAction: vi.fn(async () => ok),
}));

beforeAll(() => {
  // jsdom does not implement <dialog> modal APIs.
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function close() {
    this.removeAttribute("open");
  };
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const inquiry = {
  inquiryId: "inq1",
  guestCount: 20,
  eventDateLabel: "Jan 9, 2027 at 4:00 PM",
  currency: "USD",
};

function setWithLines(): ProposalSetView {
  return {
    id: "set1",
    inquiryId: "inq1",
    recommendedOptionId: "o1",
    options: [
      {
        id: "o1",
        title: "Party package",
        customerDescription: null,
        internalNote: null,
        displayOrder: 0,
        isRecommended: true,
        revision: {
          id: "r1",
          revisionNumber: 1,
          status: "DRAFT",
          version: 4,
          currency: "USD",
          guestCount: 20,
          eventDate: "2027-01-09",
          startTime: "16:00",
          subtotalCents: 35_000,
          taxCents: 0,
          totalCents: 35_000,
          depositPercentSnapshot: 50,
          depositPreviewCents: 17_500,
          pricingSource: "catalog",
          taxPricingIncomplete: false,
          taxState: null,
          taxChargeable: false,
          approvedAt: null,
          availability: { status: "UNCHECKED", checkedAt: null, reasons: [], note: null },
          itinerary: [],
          enhancements: [],
          lines: [
            {
              id: "l1",
              origin: "CATALOG",
              name: "Bowling lane",
              description: null,
              quantity: 2,
              durationMinutes: 60,
              unitLabel: null,
              unitPriceCents: 10_000,
              extendedCents: 20_000,
              pricingSource: "catalog",
              overrideReason: null,
              adhocReason: null,
              sortOrder: 0,
            },
            {
              id: "l2",
              origin: "ADHOC",
              name: "Custom cake",
              description: null,
              quantity: 1,
              durationMinutes: null,
              unitLabel: null,
              unitPriceCents: 15_000,
              extendedCents: 15_000,
              pricingSource: "adhoc",
              overrideReason: null,
              adhocReason: "Customer requested",
              sortOrder: 1,
            },
          ],
        },
      },
      {
        id: "o2",
        title: "Premium",
        customerDescription: null,
        internalNote: null,
        displayOrder: 1,
        isRecommended: false,
        revision: null,
      },
    ],
  };
}

describe("ProposalWorkspace", () => {
  it("shows an explicit empty state and never creates a set on render", () => {
    render(
      <ProposalWorkspace
        inquiry={inquiry}
        initialSet={null}
        canManage
        canManageCustomItems={false}
        canOverridePrice={false}
      />,
    );
    expect(screen.getByText(/No proposals yet/i)).toBeTruthy();
    expect(screen.getByRole("button", { name: /New proposal/i })).toBeTruthy();
  });

  it("states that approval, delivery, booking, and payment are not available here", () => {
    render(
      <ProposalWorkspace
        inquiry={inquiry}
        initialSet={setWithLines()}
        canManage
        canManageCustomItems={false}
        canOverridePrice={false}
      />,
    );
    expect(screen.getByText(/Internal drafts only/i)).toBeTruthy();
    expect(screen.getByText(/delivery remains gated/i)).toBeTruthy();
    for (const name of [/approve/i, /send/i, /book/i, /pay/i]) {
      expect(screen.queryByRole("button", { name })).toBeNull();
    }
  });

  it("distinguishes custom from catalog lines and shows dollar totals with the saved deposit", () => {
    render(
      <ProposalWorkspace
        inquiry={inquiry}
        initialSet={setWithLines()}
        canManage
        canManageCustomItems
        canOverridePrice={false}
      />,
    );
    const lines = document.querySelectorAll("[data-proposal-line]");
    expect(lines).toHaveLength(2);
    expect(lines[0]?.getAttribute("data-line-origin")).toBe("catalog");
    expect(lines[1]?.getAttribute("data-line-origin")).toBe("custom");
    expect(within(lines[1] as HTMLElement).getByText("Custom")).toBeTruthy();

    const summary = screen.getByLabelText("Proposal financial summary");
    expect(within(summary).getAllByText("$350").length).toBeGreaterThan(0);
    expect(within(summary).getByText(/Deposit \(50%\)/)).toBeTruthy();
    expect(within(summary).getAllByText("$175")).toHaveLength(2);
  });

  it("locks catalog prices and explains why when the user cannot override", () => {
    render(
      <ProposalWorkspace
        inquiry={inquiry}
        initialSet={setWithLines()}
        canManage
        canManageCustomItems={false}
        canOverridePrice={false}
      />,
    );
    expect(screen.getByText(/Catalog prices are locked for your role/i)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Override$/ })).toBeNull();
    expect(screen.queryByText(/Add custom item/i)).toBeNull();
  });

  it("offers custom items and price overrides only with the matching permissions", () => {
    render(
      <ProposalWorkspace
        inquiry={inquiry}
        initialSet={setWithLines()}
        canManage
        canManageCustomItems
        canOverridePrice
      />,
    );
    expect(screen.getAllByText(/Add custom item/i).length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: /^Override$/ })).toBeTruthy();
  });

  it("saves structural edits immediately with the revision version", async () => {
    const user = userEvent.setup();
    const actions = await import("@/server/actions/proposals");
    render(
      <ProposalWorkspace
        inquiry={inquiry}
        initialSet={setWithLines()}
        canManage
        canManageCustomItems={false}
        canOverridePrice={false}
      />,
    );
    await user.click(screen.getByRole("button", { name: "Remove Bowling lane" }));
    expect(actions.removeProposalLineAction).toHaveBeenCalledTimes(1);
    const formData = vi.mocked(actions.removeProposalLineAction).mock.calls[0]![0];
    expect(formData.get("lineItemId")).toBe("l1");
    expect(formData.get("expectedVersion")).toBe("4");
    expect(formData.get("inquiryId")).toBe("inq1");
    expect(refresh).toHaveBeenCalled();
  });

  it("renders nothing actionable without manage permission", () => {
    render(
      <ProposalWorkspace
        inquiry={inquiry}
        initialSet={setWithLines()}
        canManage={false}
        canManageCustomItems={false}
        canOverridePrice={false}
      />,
    );
    expect(screen.queryByRole("button", { name: /Add from catalog/i })).toBeNull();
    expect(screen.getByText(/do not have permission/i)).toBeTruthy();
  });
});
