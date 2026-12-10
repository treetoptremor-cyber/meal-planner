import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();

/** Runs smoke:live from an empty folder, so no local .env file adds keys. */
function runSmoke(extra: Record<string, string> = {}) {
  return execFileSync(
    path.join(root, "node_modules/.bin/tsx"),
    ["--tsconfig", path.join(root, "tsconfig.json"), path.join(root, "scripts/smoke-live.ts")],
    {
      cwd: mkdtempSync(path.join(tmpdir(), "mp-smoke-")),
      env: { PATH: process.env.PATH, NODE_ENV: "test", ...extra },
      encoding: "utf8",
    },
  );
}

describe("smoke:live", () => {
  it("skips every service without a key and names them", () => {
    const output = runSmoke();
    for (const service of ["database", "ai", "nutrition", "storage", "youtube", "fetcher"]) {
      expect(output).toContain(`SKIP  ${service}:`);
    }
    expect(output).toContain("Skipped: database, ai, nutrition, storage, youtube, fetcher");
    expect(output).toContain("OPENAI_API_KEY not set");
    expect(output).toContain("Ran: 0, failed: 0");
  });

  it("skips everything when mocks are forced", () => {
    expect(runSmoke({ MOCK_EXTERNAL: "1", OPENAI_API_KEY: "test-value" })).toContain("SKIP  ai: MOCK_EXTERNAL=1");
  });
});
