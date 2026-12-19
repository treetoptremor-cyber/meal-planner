// Phase 12b: one 390x844 screenshot per state in the handoff's Proof-index.md, named after its
// proof. It needs an empty database, so it gets a server of its own (a production build with every
// external service mocked), unless SHOTS_URL names one already running.
//   SHOTS_DIR=verification/phase-12b E2E_PORT=3112 npx playwright test --config playwright.shots.config.ts
import { defineConfig } from "@playwright/test";
import { E2E_ENV, E2E_PORT } from "./tests/e2e/env";

const url = process.env.SHOTS_URL;

export default defineConfig({
  testDir: "./tests/shots",
  testMatch: "**/*.shots.ts",
  workers: 1,
  timeout: 120_000,
  reporter: "list",
  use: {
    baseURL: url ?? `http://localhost:${E2E_PORT}`,
    browserName: "chromium",
    launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] },
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
  },
  webServer: url
    ? undefined
    : {
        command: `npm run build && npm run start -- --port ${E2E_PORT}`,
        url: `http://localhost:${E2E_PORT}/login`,
        reuseExistingServer: false,
        timeout: 240_000,
        env: E2E_ENV,
      },
});
