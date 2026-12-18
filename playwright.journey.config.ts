// The final acceptance journey (V1_BUILD_PLAN.md §5). It needs an empty database, so it
// gets a server of its own instead of sharing the one in playwright.config.ts.
import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

export default defineConfig({
  ...base,
  // The journey is one project of its own.
  projects: undefined,
  testDir: "./tests/journey",
  testMatch: "**/*.journey.ts",
});
