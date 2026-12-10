import { readEnv } from "@/lib/env";

export type AdapterName = "ai" | "nutrition" | "storage" | "fetcher" | "youtube";
export type AdapterMode = "live" | "mock";

export const mocksForced = () => readEnv("MOCK_EXTERNAL") === "1";

// Any one of these turns the adapter live. The fetcher and YouTube need no key to
// work (YouTube falls back to oEmbed), so only MOCK_EXTERNAL=1 mocks them.
const REQUIRED_ENV: Record<AdapterName, string[]> = {
  ai: ["OPENAI_API_KEY"],
  nutrition: ["FDC_API_KEY"],
  storage: ["BLOB_READ_WRITE_TOKEN", "BLOB_STORE_ID"],
  fetcher: [],
  youtube: [],
};

export function adapterMode(name: AdapterName): AdapterMode {
  if (mocksForced()) return "mock";
  const required = REQUIRED_ENV[name];
  return required.length === 0 || required.some((variable) => readEnv(variable)) ? "live" : "mock";
}
