// Verifier (final acceptance): runs final-acceptance.journey.ts against a server of its own
// with an empty database. Run: npx playwright test --config tests/verifier/final-journey.config.ts
import { defineConfig } from "@playwright/test";
import base from "../../playwright.config";

export default defineConfig({
  ...base,
  testDir: ".",
  testMatch: "final-acceptance.journey.ts",
});
