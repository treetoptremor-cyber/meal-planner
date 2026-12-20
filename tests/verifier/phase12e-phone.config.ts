// Needs a fresh database. E2E_PORT=3113 npx playwright test -c tests/verifier/phase12e-phone.config.ts
import { defineConfig } from "@playwright/test";
import base from "../../playwright.config";

export default defineConfig({
  ...base,
  testDir: ".",
  testMatch: "phase12e-phone.journey.ts",
  projects: undefined,
  timeout: 60_000,
});
