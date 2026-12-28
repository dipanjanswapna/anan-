import { defineConfig, devices } from "@playwright/test";

/**
 * Storefront smoke suite (e2e/smoke.spec.ts; see e2e/README.md).
 *
 * Expects a running production web build (default :3001) and an API
 * (default :4000). Point E2E_BASE_URL / E2E_API_URL at another origin when
 * needed, e.g. the live API with its demo catalogue. Set
 * PLAYWRIGHT_CHROMIUM_PATH to reuse an existing Chromium binary instead of
 * the Playwright-downloaded one.
 */
const chromiumPath = process.env.PLAYWRIGHT_CHROMIUM_PATH;
const baseURL = process.env.E2E_BASE_URL ?? "http://127.0.0.1:3001";
const origin = new URL(baseURL).origin;
const cookieConsent = {
  necessary: true,
  analytics: false,
  marketing: false,
  functional: false,
  decidedAt: "2026-01-01T00:00:00.000Z",
  version: "1",
};

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : [["list"]],
  use: {
    baseURL,
    ...(chromiumPath ? { launchOptions: { executablePath: chromiumPath } } : {}),
    // Seed a cookie-consent decision so the bottom banner never covers the
    // mobile action bar or Social rail during interaction tests.
    storageState: {
      cookies: [],
      origins: [
        {
          origin,
          localStorage: [{ name: "anan_cookie_consent", value: JSON.stringify(cookieConsent) }],
        },
      ],
    },
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "storefront-desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "storefront-mobile", use: { ...devices["Pixel 7"] } },
  ],
});
