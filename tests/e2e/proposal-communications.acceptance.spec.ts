import { expect, test } from "@playwright/test";

import {
  assertLocalhostBaseUrl,
  identityForRole,
  resolveE2EIdentities,
  resolveE2ERoleAuth,
} from "./helpers/e2e-auth";
import {
  addFirstCatalogItem,
  approveSelectedAlternative,
  createBlankProposal,
  ensureProposalCatalogSeeded,
  ensureProposalCommsInquiry,
  expectProposalWorkspaceDark,
  isProposalWorkspaceExpectedOff,
  openProposalWorkspace,
  readProposalDelivery,
  type ProposalCommsInquiryFixture,
} from "./helpers/proposal-acceptance";
import {
  confirmDialog,
  deliverPrepared,
  openCustomer,
  prepareProposal,
  selectAlternative,
  submitCustomerRequest,
  waitForDeliveryPanel,
} from "./helpers/proposal-delivery";
import { readClerkIdentity, switchToTestCenterB } from "./helpers/quote-acceptance";

/**
 * Phase 13F — employee prepare → email preview → synthetic deliver → captured email →
 * customer token experience → requests → employee response → revision → supersession →
 * revoke. Synthetic org only; nothing reaches a real mailbox.
 *
 * Synthetic delivery is fail-closed when NODE_ENV=production, so the full flow needs a
 * `next dev` server started with MAGICCRM_SYNTHETIC_PROPOSAL_EXPERIENCE=1,
 * MAGICCRM_SYNTHETIC_DELIVERY_ORGANIZATION_IDS=<synthetic org id>, and EMAIL_PROVIDER=capture.
 * Against a production build the suite asserts the blocked explanation and skips the rest.
 */

const auth = resolveE2ERoleAuth("administrator");
const identities = resolveE2EIdentities();

const baseURL = assertLocalhostBaseUrl(process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000");

test.describe("Proposal delivery & customer communications", { tag: ["@proposal-communications"] }, () => {
  test.skip(!auth.ok, auth.ok ? "" : auth.reason);
  test.skip(!identities.ok, identities.ok ? "" : identities.reason);
  test.use({ storageState: auth.ok ? auth.storageStatePath : undefined });

  let fixture: ProposalCommsInquiryFixture | null = null;

  test.beforeAll(() => {
    const result = ensureProposalCommsInquiry();
    if (result.ok) fixture = result.fixture;
    else console.warn(`[proposal-communications] ${result.reason}`);
  });

  test("prepare, preview, synthetic deliver, customer requests, revise, supersede, revoke", async ({
    page,
    browser,
  }) => {
    test.setTimeout(600_000);
    test.skip(!fixture, "Proposal-communications inquiry fixture could not be created.");
    if (!fixture || !identities.ok) throw new Error("Fixture resolution failed.");
    const inquiry = fixture;
    const expected = identityForRole(identities.fixture, "administrator");
    if (!expected) throw new Error("Missing Administrator identity.");

    await test.step("sign-in and open isolated inquiry", async () => {
      await page.goto(`${baseURL}/app`, { waitUntil: "domcontentloaded" });
      if (page.url().includes("sign-in")) {
        throw new Error("Administrator storage expired — re-run pnpm test:e2e:auth");
      }
      const identity = await readClerkIdentity(page);
      expect(identity.clerkUserId).toBe(expected.clerkUserId);
      await switchToTestCenterB(page, baseURL);
    });

    if (isProposalWorkspaceExpectedOff()) {
      await test.step("dark build: no workspace, preview 404, no proposal communications", async () => {
        await expectProposalWorkspaceDark(page, baseURL, {
          inquiryPath: inquiry.inquiryPath,
          inquiryId: inquiry.inquiryId,
        });
        const dark = readProposalDelivery(inquiry);
        expect(dark.manifests).toHaveLength(0);
        expect(dark.events).toHaveLength(0);
        expect(dark.requests).toHaveLength(0);
        expect(dark.reservationCount).toBe(0);
      });
      return;
    }

    await test.step("open proposal workspace", async () => {
      ensureProposalCatalogSeeded();
      await openProposalWorkspace(page, baseURL, inquiry.inquiryPath);
    });

    const panel = await test.step("no approved alternatives: prepare is unavailable", async () => {
      await createBlankProposal(page, "Comms Alt A");
      await addFirstCatalogItem(page);
      const loaded = await waitForDeliveryPanel(page);
      await expect(loaded).toContainText(/Approve at least one alternative internally/i);
      await expect(loaded.getByRole("button", { name: /^Prepare proposal$/i })).toBeDisabled();
      // External delivery is always explained as unavailable in 13F.
      await expect(loaded.locator("[data-delivery-eligibility]")).toContainText(
        /Live customer email delivery is not available yet/i,
      );
      return loaded;
    });

    await test.step("approve first alternative; blocked servers explain why", async () => {
      await approveSelectedAlternative(page);
      await waitForDeliveryPanel(page);
      await expect(panel.getByRole("button", { name: /^Prepare proposal$/i })).toBeEnabled({ timeout: 30_000 });
    });

    const eligibility = panel.locator("[data-delivery-eligibility]");
    if ((await eligibility.getAttribute("data-delivery-eligibility")) !== "synthetic") {
      await expect(eligibility).toContainText(/Delivery is blocked/i);
      await expect(eligibility).toContainText(
        /never available in Production|not enabled in this environment|not configured for synthetic/i,
      );
      await expect(panel.getByRole("button", { name: /^Deliver \(synthetic\)$/i })).toHaveCount(0);
      test.skip(
        true,
        "Synthetic delivery is fail-closed on this server (production build or flags unset). Blocked explanation verified; run against `next dev` with synthetic flags for the full flow.",
      );
      return;
    }

    await test.step("approve second alternative internally", async () => {
      await createBlankProposal(page, "Comms Alt B");
      await addFirstCatalogItem(page);
      await approveSelectedAlternative(page);
      await waitForDeliveryPanel(page);
      await expect(panel.getByRole("button", { name: /^Prepare proposal$/i })).toBeEnabled({ timeout: 30_000 });
    });

    await test.step("prepare + email preview (nothing sent)", async () => {
      const preview = await prepareProposal(page, "Your Phase 13F proposal", "Here are two options for your team event.");
      await expect(preview).toContainText(/Subject:\s*Your Phase 13F proposal/);
      const frame = preview.locator('iframe[title="Proposal email preview"]');
      await expect(frame).toBeVisible();
      await expect(frame).toHaveAttribute("sandbox", "");
      await preview.getByRole("button", { name: /^Mobile$/i }).click();
      await expect(preview.getByRole("button", { name: /^Mobile$/i })).toHaveAttribute("aria-pressed", "true");
      const db = readProposalDelivery(inquiry);
      expect(db.manifests).toHaveLength(1);
      expect(db.manifests[0]?.status).toBe("PREPARED");
      expect(db.manifests[0]?.hasAccessToken).toBe(false);
      expect(db.events.filter((event) => event.kind === "PROPOSAL_DELIVERY")).toHaveLength(0);
    });

    const firstUrl = await test.step("synthetic deliver → captured email", async () => {
      const url = await deliverPrepared(page, baseURL);
      await expect(panel.locator('[data-manifest-status="ISSUED"]')).toHaveCount(1, { timeout: 30_000 });
      const db = readProposalDelivery(inquiry);
      const issued = db.manifests.find((row) => row.status === "ISSUED");
      expect(issued?.hasAccessToken).toBe(true);
      const event = db.events.find((row) => row.id === issued?.communicationEventId);
      expect(event).toMatchObject({ kind: "PROPOSAL_DELIVERY", status: "SENT", provider: "capture" });
      expect(event?.providerMessageIdPrefix).toBe("capture");
      await expect(panel.locator("[data-proposal-communication-timeline]")).toContainText(/proposal delivery/i);
      await expect(panel.locator("[data-proposal-communication-timeline]")).toContainText(/via capture/i);
      return url;
    });

    await test.step("customer experience: issued snapshot, both alternatives, no CRM chrome", async () => {
      const { context, page: customer } = await openCustomer(browser, firstUrl);
      try {
        await expect(customer.locator("[data-issued-customer-proposal]")).toBeVisible({ timeout: 45_000 });
        const experience = customer.locator("[data-customer-proposal-experience]");
        await expect(experience).toHaveAttribute("data-presentation-context", "ISSUED_CUSTOMER");
        await expect(experience.locator("[data-proposal-alternative]")).toHaveCount(2);
        await expect(experience.locator("[data-customer-proposal-introduction]")).toHaveText(
          "Here are two options for your team event.",
        );
        await expect(customer.getByRole("navigation", { name: /Modules/i })).toHaveCount(0);
        await expect(customer.getByText(/overrideReason|adhocReason|fingerprint|approvedBy/i)).toHaveCount(0);
        await experience.locator("[data-proposal-alternative]").nth(1).click();
        await expect(experience.locator("[data-customer-proposal-detail]")).toBeVisible();

        await submitCustomerRequest(customer, "QUESTION", "Can we start 30 minutes earlier?");
        await submitCustomerRequest(customer, "MODIFICATION", "Please add a second lane for the kids.");
      } finally {
        await context.close();
      }
      const db = readProposalDelivery(inquiry);
      expect(db.requests.map((row) => `${row.kind}:${row.status}`).sort()).toEqual([
        "MODIFICATION:OPEN",
        "QUESTION:OPEN",
      ]);
    });

    await test.step("employee sees requests, replies, and Home shows the open count", async () => {
      await openProposalWorkspace(page, baseURL, inquiry.inquiryPath);
      await waitForDeliveryPanel(page);
      const timeline = panel.locator("[data-proposal-communication-timeline]");
      await expect(timeline.locator('[data-customer-request="OPEN"]')).toHaveCount(2, { timeout: 30_000 });
      const question = timeline.locator('[data-customer-request="OPEN"]').filter({ hasText: /30 minutes earlier/ });
      await question.getByRole("button", { name: /^Reply$/i }).click();
      await question.getByLabel(/Reply message/i).fill("Yes — we can start at 2:30 PM.");
      await question.getByLabel(/Mark resolved after replying/i).check();
      await question.getByRole("button", { name: /^Send synthetic reply$/i }).click();
      await expect(timeline.locator('[data-customer-request="RESOLVED"]')).toHaveCount(1, { timeout: 30_000 });
      await expect(timeline.locator('[data-customer-request="OPEN"]')).toHaveCount(1);

      await page.goto(`${baseURL}/app`, { waitUntil: "domcontentloaded" });
      const tile = page.locator(".attention-tile").filter({ hasText: /Proposal requests/i });
      await expect(tile).toBeVisible({ timeout: 30_000 });
      await openProposalWorkspace(page, baseURL, inquiry.inquiryPath);
      await waitForDeliveryPanel(page);
    });

    await test.step("revise: new draft keeps the issued link unchanged", async () => {
      const issued = panel.locator('[data-manifest-status="ISSUED"]').first();
      await issued.getByRole("button", { name: /^New draft from Comms Alt A/i }).click();
      await expect(panel.locator('[data-manifest-status="ISSUED"]')).toHaveCount(1);
      await selectAlternative(page, "Comms Alt A");
      await addFirstCatalogItem(page);

      const { context, page: customer } = await openCustomer(browser, firstUrl);
      try {
        await expect(customer.locator("[data-issued-customer-proposal]")).toBeVisible({ timeout: 45_000 });
      } finally {
        await context.close();
      }
      await approveSelectedAlternative(page);
    });

    const secondUrl = await test.step("resend replacement supersedes the first link", async () => {
      await waitForDeliveryPanel(page);
      await prepareProposal(page, "Your updated Phase 13F proposal", "Updated with an extra lane.");
      const url = await deliverPrepared(page, baseURL);
      expect(url).not.toBe(firstUrl);
      await expect(panel.locator('[data-manifest-status="SUPERSEDED"]')).toHaveCount(1, { timeout: 30_000 });
      await expect(panel.locator('[data-manifest-status="ISSUED"]')).toHaveCount(1);

      const { context, page: customer } = await openCustomer(browser, firstUrl);
      try {
        await expect(customer.locator('[data-customer-proposal-unavailable="superseded"]')).toBeVisible({
          timeout: 45_000,
        });
        await expect(customer.locator("[data-customer-proposal-request-form]")).toHaveCount(0);
      } finally {
        await context.close();
      }
      const db = readProposalDelivery(inquiry);
      const superseded = db.manifests.find((row) => row.status === "SUPERSEDED");
      const current = db.manifests.find((row) => row.status === "ISSUED");
      expect(superseded?.supersededByManifestId).toBe(current?.id);
      expect(current?.supersedesManifestId).toBe(superseded?.id);
      return url;
    });

    await test.step("revoke closes the replacement link", async () => {
      const issued = panel.locator('[data-manifest-status="ISSUED"]').first();
      await issued.getByRole("button", { name: /^Revoke link$/i }).click();
      await confirmDialog(page, /^Revoke$/i);
      await expect(panel.locator('[data-manifest-status="REVOKED"]')).toHaveCount(1, { timeout: 30_000 });

      const { context, page: customer } = await openCustomer(browser, secondUrl);
      try {
        await expect(customer.locator('[data-customer-proposal-unavailable="revoked"]')).toBeVisible({
          timeout: 45_000,
        });
      } finally {
        await context.close();
      }
    });

    await test.step("no inventory or booking side effects", async () => {
      const db = readProposalDelivery(inquiry);
      expect(db.reservationCount).toBe(0);
      expect(db.events.every((row) => row.provider === null || row.provider === "capture")).toBe(true);
    });
  });
});
