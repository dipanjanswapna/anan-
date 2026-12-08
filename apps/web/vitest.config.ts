import { defineConfig } from "vitest/config";

/**
 * Unit tests only. `e2e/**` holds Playwright specs, which fail when Vitest
 * collects them because `@playwright/test` owns those globals.
 */
export default defineConfig({
  test: {
    exclude: ["**/node_modules/**", "**/.next/**", "**/dist/**", "e2e/**"],
  },
});
