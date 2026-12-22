import nextCoreWebVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";

const config = [
  {
    ignores: [
      ".next/**",
      ".data/**",
      "test-results/**",
      "playwright-report/**",
      "next-env.d.ts",
      // Other branches' worktrees, with their own build output. Each is linted from its own folder.
      ".claude/**",
      // The design handoff: static mocks and one-off export scripts, not app code.
      "design/**",
    ],
  },
  ...nextCoreWebVitals,
  ...nextTypescript,
];

export default config;
