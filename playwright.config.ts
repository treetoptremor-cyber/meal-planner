import { defineConfig } from "@playwright/test";
import { E2E_ENV, E2E_PORT } from "./tests/e2e/env";

// Browser tests: every tests/**/*.spec.ts (including tests/verifier), at phone size,
// against a production build with all external services mocked.
export default defineConfig({
  testDir: "./tests",
  testMatch: "**/*.spec.ts",
  workers: 1,
  // Every spec shares one database, and one worker runs these in order. The phase 11 verifier's
  // screens spec plans this week and leaves it planned, and the prep specs size their batches from
  // the week's needs, so it goes after them.
  // Both wait for the setup, which answers the kitchen basics question so no spec meets it.
  projects: [
    { name: "setup", testMatch: "**/e2e/basics.setup.ts" },
    { name: "app", testIgnore: "**/verifier/phase11-screens.spec.ts", dependencies: ["setup"] },
    { name: "leaves-a-week-planned", testMatch: "**/verifier/phase11-screens.spec.ts", dependencies: ["setup"] },
  ],
  forbidOnly: !!process.env.CI,
  reporter: "list",
  use: {
    baseURL: `http://localhost:${E2E_PORT}`,
    browserName: "chromium",
    viewport: { width: 375, height: 812 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    // Specs that stand in for the server need every request. pwa.spec.ts turns the worker back on.
    serviceWorkers: "block",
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
