import { expect, type Browser, type Locator, type Page } from "@playwright/test";

/** Phase 13F delivery-panel and customer-link helpers shared by proposal E2E suites. */

export function deliveryPanel(page: Page): Locator {
  return page.locator("[data-proposal-delivery-panel]");
}

export async function waitForDeliveryPanel(page: Page): Promise<Locator> {
  const panel = deliveryPanel(page);
  await expect(panel).toBeVisible({ timeout: 30_000 });
  await expect(panel.locator("[data-delivery-eligibility]")).toBeVisible({ timeout: 30_000 });
  return panel;
}

export async function isSyntheticDeliveryAvailable(page: Page): Promise<boolean> {
  const panel = await waitForDeliveryPanel(page);
  return (
    (await panel.locator("[data-delivery-eligibility]").getAttribute("data-delivery-eligibility")) === "synthetic"
  );
}

export async function selectAlternative(page: Page, titlePrefix: string) {
  const chip = page
    .locator("[data-proposal-workspace] [data-proposal-option-selector] button")
    .filter({ hasText: titlePrefix })
    .first();
  await chip.click();
  await expect(chip).toHaveAttribute("aria-pressed", "true", { timeout: 15_000 });
}

export async function confirmDialog(page: Page, label: RegExp) {
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible({ timeout: 10_000 });
  await dialog.getByRole("button", { name: label }).click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
}

/** Save a PREPARED manifest for every approved alternative and return the email preview. */
export async function prepareProposal(page: Page, subject: string, introduction: string): Promise<Locator> {
  const panel = deliveryPanel(page);
  await panel.getByRole("button", { name: /^Prepare proposal$/i }).click();
  const form = panel.locator("[data-prepare-proposal-form]");
  await expect(form).toBeVisible();
  await expect(form.locator("[data-delivery-recipient]")).toContainText(/@/);
  await form.getByLabel(/^Subject/i).fill(subject);
  await form.getByLabel(/^Introduction/i).fill(introduction);
  await form.getByRole("button", { name: /^Save prepared proposal$/i }).click();
  await expect(form).toBeHidden({ timeout: 30_000 });
  const preview = panel.locator("[data-proposal-email-preview]");
  await expect(preview).toBeVisible({ timeout: 30_000 });
  return preview;
}

/** Deliver the newest PREPARED manifest synthetically; returns the customer URL on `baseURL`. */
export async function deliverPrepared(page: Page, baseURL: string): Promise<string> {
  const panel = deliveryPanel(page);
  const prepared = panel.locator('[data-manifest-status="PREPARED"]').first();
  await expect(prepared).toBeVisible({ timeout: 30_000 });
  await prepared.getByRole("button", { name: /^Deliver \(synthetic\)$/i }).click();
  await confirmDialog(page, /^Deliver$/i);
  const link = panel.locator("[data-synthetic-access-url] a");
  await expect(link).toBeVisible({ timeout: 30_000 });
  const href = await link.getAttribute("href");
  if (!href) throw new Error("Synthetic access URL missing.");
  const url = new URL(href);
  expect(url.pathname).toMatch(/^\/proposal\/[A-Za-z0-9_-]+$/);
  // APP_URL may point at another local origin; always open on the server under test.
  return `${baseURL}${url.pathname}`;
}

/** Anonymous browser context — customers never carry an employee session. */
export async function openCustomer(browser: Browser, url: string, viewport = { width: 1280, height: 900 }) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  const response = await page.goto(url, { waitUntil: "domcontentloaded" });
  return { context, page, response };
}

export async function submitCustomerRequest(page: Page, kind: string, message: string) {
  const form = page.locator("[data-customer-proposal-request-form]");
  await expect(form).toBeVisible({ timeout: 20_000 });
  await form.locator('select[name="kind"]').selectOption(kind);
  const textarea = form.locator('textarea[name="message"]');
  await textarea.fill(message);
  await form.getByRole("button", { name: /^Send request$/i }).click();
  // The message field remounts empty only after an acknowledged submit; a prior ack may still be visible.
  await expect(textarea).toHaveValue("", { timeout: 30_000 });
  await expect(form.locator("[data-customer-request-ack]")).toBeVisible({ timeout: 30_000 });
}
