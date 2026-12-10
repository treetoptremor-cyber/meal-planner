import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { vi, beforeEach } from "vitest";

// Tests never use real services, whatever is in the shell environment.
const secretVars = [
  "OPENAI_API_KEY",
  "OPENAI_MODEL",
  "FDC_API_KEY",
  "YOUTUBE_API_KEY",
  "BLOB_READ_WRITE_TOKEN",
  "BLOB_STORE_ID",
  "DATABASE_URL",
  "APP_PASSWORD",
  "SESSION_SECRET",
  "VERCEL",
];
for (const name of secretVars) delete process.env[name];
process.env.MOCK_EXTERNAL = "1";
process.env.PGLITE_DIR = "memory://";
process.env.STORAGE_DIR = mkdtempSync(path.join(tmpdir(), "mp-blobs-"));

// Fail loudly if anything tries to reach the network through fetch.
beforeEach(() => {
  vi.stubGlobal("fetch", (input: unknown) => {
    throw new Error(`Network access is not allowed in tests: ${String(input)}`);
  });
});
