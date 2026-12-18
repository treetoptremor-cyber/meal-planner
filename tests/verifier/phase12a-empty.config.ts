// Verifier (phase 12a): the right-hand page of each menu page in an app with nothing in it yet. It
// needs an empty database, so it gets a server of its own.
// Run: E2E_PORT=3112 npx playwright test --config tests/verifier/phase12a-empty.config.ts
import { defineConfig } from "@playwright/test";
import base from "../../playwright.config";

export default defineConfig({
  ...base,
  projects: undefined,
  testDir: ".",
  testMatch: "phase12a-empty.journey.ts",
});
