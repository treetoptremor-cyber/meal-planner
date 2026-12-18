// Verifier (final acceptance, 13 steps): runs final-v1-acceptance.journey.ts against a server of
// its own with an empty database.
// Run: E2E_PORT=3221 npx playwright test --config tests/verifier/final-v1-journey.config.ts
import { defineConfig } from "@playwright/test";
import base from "../../playwright.config";

export default defineConfig({
  ...base,
  projects: undefined,
  testDir: ".",
  testMatch: "final-v1-acceptance.journey.ts",
});
