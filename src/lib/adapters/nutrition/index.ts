import { getCache, TTL, type Cache } from "@/lib/cache";
import { readEnv } from "@/lib/env";
import { callCounters } from "../counter";
import { adapterMode } from "../mode";
import { liveNutritionTransport } from "./live";
import { mockNutritionTransport } from "./mock";
import type { FdcDataType, FoodDetails, FoodSearchHit } from "./types";

export type { FdcDataType, FoodDetails, FoodNutrient, FoodSearchHit } from "./types";

/** The most IDs FDC's `foods` endpoint accepts in one request. */
export const FDC_BATCH_SIZE = 20;

export function getNutrition(deps: { cache?: Cache; apiKey?: string } = {}) {
  const apiKey = deps.apiKey ?? readEnv("FDC_API_KEY");
  const mode = deps.apiKey ? "live" : adapterMode("nutrition");
  const transport = mode === "live" ? liveNutritionTransport(apiKey!) : mockNutritionTransport;
  const cache = deps.cache ?? getCache();
  const calls = callCounters.nutrition;

  return {
    mode,
    calls,
    async search(
      query: string,
      { dataTypes = ["Foundation", "SR Legacy"] as FdcDataType[], pageSize = 10 } = {},
    ): Promise<FoodSearchHit[]> {
      const { value } = await cache.fetch({
        service: "nutrition",
        purpose: "search",
        model: mode,
        input: { query, dataTypes, pageSize },
        ttlMs: TTL.fdc,
        load: () => {
          calls.record("search");
          return transport.search(query.trim(), dataTypes, pageSize);
        },
      });
      return value;
    },
    /** Details for many foods: uncached unique IDs only, 20 per request. */
    getFoods(ids: number[]): Promise<(FoodDetails | null)[]> {
      return cache.fetchBatch<number, FoodDetails>({
        service: "nutrition",
        purpose: "food-details",
        model: mode,
        items: ids,
        inputOf: (id) => id,
        batchSize: FDC_BATCH_SIZE,
        ttlMs: TTL.fdc,
        loadBatch: (batch) => {
          calls.record("foods");
          return transport.foods(batch);
        },
      });
    },
  };
}
