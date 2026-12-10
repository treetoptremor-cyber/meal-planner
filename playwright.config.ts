import { defineConfig } from "@playwright/test";
import { E2E_ENV, E2E_PORT } from "./tests/e2e/env";

// Browser tests: every tests/**/*.spec.ts (including tests/verifier), at phone size,
// against a production build with all external services mocked.
export default defineConfig({
  testDir: "./tests",
  testMatch: "**/*.spec.ts",
  workers: 1,
  forbidOnly: !!process.env.CI,
  reporter: "list",
  use: {
    baseURL: `http://localhost:${E2E_PORT}`,
    browserName: "chromium",
    viewport: { width: 375, height: 812 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  },
  webServer: {
    command: `npm run build && npm run start -- --port ${E2E_PORT}`,
    url: `http://localhost:${E2E_PORT}/login`,
    // Never reuse a running server: it might have real keys or a real database.
    reuseExistingServer: false,
    timeout: 240_000,
    env: E2E_ENV,
  },
});
