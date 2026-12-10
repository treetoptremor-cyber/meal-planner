import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Unit and integration tests: every tests/**/*.test.ts (including tests/verifier).
// Browser tests use the *.spec.ts suffix and run with Playwright instead.
export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    include: ["tests/**/*.test.ts"],
    setupFiles: ["tests/setup.ts"],
    environment: "node",
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
