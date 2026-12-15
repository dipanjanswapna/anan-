import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end suites for the storefront and catalogue.
 *
 * The suite expects a running stack (API on :4000, web on :3001): seed the demo
 * catalogue with `pnpm --filter @anan/api prisma:seed`, start both servers, then
 * run `pnpm --filter @anan/web test:e2e`. Point E2E_BASE_URL / E2E_API_URL at
 * another origin when needed. See e2e/README.md for the full sequence.
 */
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
