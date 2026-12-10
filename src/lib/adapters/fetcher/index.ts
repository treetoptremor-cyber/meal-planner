import { exact, getCache, TTL, type Cache } from "@/lib/cache";
import { callCounters } from "../counter";
import { adapterMode } from "../mode";
import { createLiveTransport } from "./live";
import { FetchError } from "./errors";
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
      const { value } = await cache.fetch<Page | { tooLarge: string }>({
        service: "fetcher",
        purpose: "page",
        model: mode,
        input: exact(url.href),
        ttlMs: TTL.page,
        load: async () => {
          calls.record("fetch");
          try {
            const raw = await transport(url);
            return sanitizePage(url.href, raw.finalUrl, raw.body);
          } catch (error) {
            // An oversized page is remembered, so it isn't downloaded again to be refused again.
            if (error instanceof FetchError && error.reason === "too_large") return { tooLarge: error.message };
            throw error;
          }
        },
      });
      if ("tooLarge" in value) throw new FetchError(value.tooLarge, "too_large");
      return value;
    },
  };
}
