// Verifier (phase 8): runs tests/verifier/*.journey.ts against a server of its own with an
// empty database. Run: npx playwright test --config tests/verifier/phase8-journey.config.ts
import { defineConfig } from "@playwright/test";
import base from "../../playwright.config";

export default defineConfig({
  ...base,
  testDir: ".",
  testMatch: "phase8-*.journey.ts",
});
