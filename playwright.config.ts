import { config } from "dotenv";
import { defineConfig, devices } from "@playwright/test";

import { E2E_ROLE_STORAGE } from "./tests/e2e/helpers/e2e-auth";

config({ quiet: true });
config({ path: ".env.local", override: true, quiet: true });
config({ path: ".env.e2e", override: true, quiet: true });

/**
 * Browser smoke + authenticated staff / quote (12I) / employee regression (12J).
 * Base URL from PLAYWRIGHT_BASE_URL (default http://localhost:3000 — never 127.0.0.1).
 * Role sessions: Playwright setup projects + @clerk/testing ticket sign-in.
 */

const EMPLOYEE_AND_QUOTE_IGNORE =
  /clerk\.setup\.ts|auth\.setup\.ts|quote-.*\.acceptance\.spec\.ts|proposal-.*\.acceptance\.spec\.ts|employee-.*\.spec\.ts/;
const rawBase = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000";
if (rawBase.includes("127.0.0.1")) {
  throw new Error(
    "PLAYWRIGHT_BASE_URL must use http://localhost:3000 — never 127.0.0.1 (self-proxy 500).",
  );
}
const baseURL = rawBase.replace(/\/$/, "");

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 10_000 },
  reporter: [["list"], ["html", { open: "never", outputFolder: "playwright-report" }]],
  outputDir: "test-results/playwright",
  use: {
    baseURL,
    navigationTimeout: 45_000,
    actionTimeout: 20_000,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
  },
  projects: [
    {
      name: "setup-clerk",
      testMatch: /clerk\.setup\.ts/,
    },
    {
      name: "setup-auth",
      testMatch: /auth\.setup\.ts/,
      dependencies: ["setup-clerk"],
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
    },
    {
      name: "chromium-desktop",
      testIgnore: [EMPLOYEE_AND_QUOTE_IGNORE],
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
    },
    {
      name: "chromium-mobile",
      testIgnore: [EMPLOYEE_AND_QUOTE_IGNORE],
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
      },
    },
    {
      name: "quote-admin",
      dependencies: ["setup-auth"],
      testMatch: /quote-admin\.acceptance\.spec\.ts/,
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 900 },
        storageState: E2E_ROLE_STORAGE.administrator,
      },
    },
    {
      name: "quote-event-sales",
      dependencies: ["setup-auth"],
      testMatch: /quote-event-sales\.acceptance\.spec\.ts/,
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 900 },
        storageState: E2E_ROLE_STORAGE.event_sales,
      },
    },
    {
      name: "quote-front-desk",
      dependencies: ["setup-auth"],
      testMatch: /quote-front-desk\.acceptance\.spec\.ts/,
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 900 },
        storageState: E2E_ROLE_STORAGE.front_desk,
      },
    },
    {
      name: "proposal-admin",
      dependencies: ["setup-auth"],
      testMatch: /proposal-admin\.acceptance\.spec\.ts/,
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 900 },
        storageState: E2E_ROLE_STORAGE.administrator,
      },
    },
    {
      name: "proposal-event-sales",
      dependencies: ["setup-auth"],
      testMatch: /proposal-event-sales\.acceptance\.spec\.ts/,
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 900 },
        storageState: E2E_ROLE_STORAGE.event_sales,
      },
    },
    {
      name: "proposal-front-desk",
      dependencies: ["setup-auth"],
      testMatch: /proposal-front-desk\.acceptance\.spec\.ts/,
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 900 },
        storageState: E2E_ROLE_STORAGE.front_desk,
      },
    },
    {
      name: "customer-proposals",
      // Reuses existing administrator storage from a prior `pnpm test:e2e:auth` run.
      // Declaring setup-auth as a hard dependency re-hits Clerk setup on every suite
      // and amplifies intermittent Clerk API fetch failures during stacked Phase 13 gates.
      testMatch: /customer-proposal\.acceptance\.spec\.ts/,
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 900 },
        storageState: E2E_ROLE_STORAGE.administrator,
      },
    },
    {
      name: "proposal-communications",
      // Like customer-proposals: reuses administrator storage from a prior `pnpm test:e2e:auth`.
      // Synthetic delivery needs a non-production server (`next dev`); see the Phase 13F report.
      testMatch: /proposal-communications\.acceptance\.spec\.ts/,
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 900 },
        storageState: E2E_ROLE_STORAGE.administrator,
      },
    },
    {
      name: "proposal-checkout",
      // Like proposal-communications: reuses administrator storage; the happy path needs `next dev`
      // with synthetic checkout flags, and a production build must fail closed (Phase 13G report).
      testMatch: /proposal-checkout\.acceptance\.spec\.ts/,
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 900 },
        storageState: E2E_ROLE_STORAGE.administrator,
      },
    },
    {
      name: "proposal-dark",
      // Production build with the proposal workspace capability off; reuses administrator storage.
      testMatch: /proposal-capability-dark\.acceptance\.spec\.ts/,
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 900 },
        storageState: E2E_ROLE_STORAGE.administrator,
      },
    },
    {
      name: "employee-admin",
      dependencies: ["setup-auth"],
      testMatch: /employee-.*\.spec\.ts/,
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 900 },
        storageState: E2E_ROLE_STORAGE.administrator,
      },
    },
    {
      name: "employee-event-sales",
      dependencies: ["setup-auth"],
      testMatch:
        /employee-(nav\.by-role|home-queue|wp-workflow|bookings-schedule(?:-security)?|booking-schedule-nav)\.spec\.ts/,
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 900 },
        storageState: E2E_ROLE_STORAGE.event_sales,
      },
    },
    {
      name: "employee-front-desk",
      dependencies: ["setup-auth"],
      testMatch: /employee-(nav\.by-role|bookings-schedule(?:-security)?|booking-schedule-nav)\.spec\.ts/,
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 900 },
        storageState: E2E_ROLE_STORAGE.front_desk,
      },
    },
  ],
});
