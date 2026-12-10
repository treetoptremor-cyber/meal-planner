import { exact, getCache, TTL, type Cache } from "@/lib/cache";
import { callCounters } from "../counter";
import { adapterMode } from "../mode";
import { createLiveTransport } from "./live";
import { mockFetchTransport } from "./mock";
import { parseSafeUrl } from "./safe-url";
import { sanitizePage, type Page } from "./sanitize";

export { FetchError } from "./errors";
export type { Page, PageRecipe } from "./sanitize";

export function getFetcher(deps: { cache?: Cache } = {}) {
  const mode = adapterMode("fetcher");
  const transport = mode === "live" ? createLiveTransport() : mockFetchTransport;
  const cache = deps.cache ?? getCache();
  const calls = callCounters.fetcher;

  return {
    mode,
    calls,
    /** Fetches a public web page. Directions are stripped before anything is stored. */
    async fetchPage(link: string): Promise<Page> {
      const url = parseSafeUrl(link); // rejected links never reach the cache
      const { value } = await cache.fetch<Page>({
        service: "fetcher",
        purpose: "page",
        model: mode,
        input: exact(url.href),
        ttlMs: TTL.page,
        load: async () => {
          calls.record("fetch");
          const raw = await transport(url);
          return sanitizePage(url.href, raw.finalUrl, raw.body);
        },
      });
      return value;
    },
  };
}
