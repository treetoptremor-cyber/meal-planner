import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Cache, cacheKey, exact, normalizeIngredientName, ordered } from "@/lib/cache";
import { createPgliteDb, type Db } from "@/lib/db";
import { apiCache } from "@/lib/db/schema";

let db: Db;
let now = Date.parse("2026-01-01T00:00:00Z");
let cache: Cache;

beforeAll(async () => {
  db = await createPgliteDb("memory://");
});
beforeEach(async () => {
  await db.delete(apiCache);
  cache = new Cache(async () => db, () => now);
});

const base = { service: "ai", purpose: "test", model: "m", promptVersion: "1", ttlMs: 1000 } as const;

describe("cache keys", () => {
  it("treats equivalent inputs as the same", () => {
    expect(cacheKey({ ...base, input: "Carrots " })).toBe(cacheKey({ ...base, input: "carrot" }));
    expect(cacheKey({ ...base, input: ["Kale", "carrots"] })).toBe(cacheKey({ ...base, input: ["carrot", "kale "] }));
    expect(cacheKey({ ...base, input: { b: 1, a: "x" } })).toBe(cacheKey({ ...base, input: { a: "x", b: 1 } }));
  });

  it("separates service, purpose, model, prompt version and input", () => {
    const key = cacheKey({ ...base, input: "carrot" });
    for (const change of [{ service: "nutrition" }, { purpose: "other" }, { model: "n" }, { promptVersion: "2" }]) {
      expect(cacheKey({ ...base, ...change, input: "carrot" })).not.toBe(key);
    }
    expect(cacheKey({ ...base, input: "kale" })).not.toBe(key);
  });

  it("keeps exact strings, ordered lists and image bytes distinct", () => {
    expect(cacheKey({ ...base, input: exact("AbC") })).not.toBe(cacheKey({ ...base, input: exact("abc") }));
    expect(cacheKey({ ...base, input: ordered(["a", "b"]) })).not.toBe(cacheKey({ ...base, input: ordered(["b", "a"]) }));
    expect(cacheKey({ ...base, input: Buffer.from([1, 2]) })).toBe(cacheKey({ ...base, input: new Uint8Array([1, 2]) }));
    expect(cacheKey({ ...base, input: Buffer.from([1, 2]) })).not.toBe(cacheKey({ ...base, input: Buffer.from([1, 3]) }));
  });

  it("recognizes exact strings and ordered lists made by another copy of the module", async () => {
    // As in a production build, where pages and API routes each load their own copy.
    vi.resetModules();
    const other = await import("@/lib/cache/normalize");
    expect(other.exact("a").constructor).not.toBe(exact("a").constructor);

    expect(cacheKey({ ...base, input: other.exact("AbC") })).toBe(cacheKey({ ...base, input: exact("AbC") }));
    expect(cacheKey({ ...base, input: other.ordered(["b", "a"]) })).toBe(
      cacheKey({ ...base, input: ordered(["b", "a"]) }),
    );
  });

  it("singularizes ingredient names", () => {
    const cases = {
      "  Cherry  Tomatoes ": "cherry tomato",
      Carrots: "carrot",
      berries: "berry",
      peaches: "peach",
      "bay leaves": "bay leaf",
      hummus: "hummus",
      asparagus: "asparagus",
      molasses: "molasses",
      cheeses: "cheese",
      cookies: "cookie",
    };
    for (const [input, expected] of Object.entries(cases)) expect(normalizeIngredientName(input)).toBe(expected);
  });
});

describe("cache behaviour", () => {
  it("serves a repeated call from the cache and counts the hit", async () => {
    const load = vi.fn(async () => ({ n: 1 }));
    const first = await cache.fetch({ ...base, input: "Carrots ", load });
    const second = await cache.fetch({ ...base, input: "carrot", load });
    expect(load).toHaveBeenCalledTimes(1);
    expect(first).toEqual({ value: { n: 1 }, cached: false });
    expect(second).toEqual({ value: { n: 1 }, cached: true });
    const [row] = await db.select().from(apiCache);
    expect(row.hitCount).toBe(1);
  });

  it("shares one call between 5 concurrent identical requests", async () => {
    const load = vi.fn(() => new Promise<string>((resolve) => setTimeout(() => resolve("done"), 20)));
    const results = await Promise.all(Array.from({ length: 5 }, () => cache.fetch({ ...base, input: "same", load })));
    expect(load).toHaveBeenCalledTimes(1);
    expect(results.map((result) => result.value)).toEqual(Array(5).fill("done"));
    expect(results.filter((result) => !result.cached)).toHaveLength(1);
  });

  it("misses when prompt_version changes", async () => {
    const load = vi.fn(async () => 1);
    await cache.fetch({ ...base, input: "x", load });
    await cache.fetch({ ...base, promptVersion: "2", input: "x", load });
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("refetches expired entries, and keeps entries with no expiry", async () => {
    const load = vi.fn(async () => 1);
    await cache.fetch({ ...base, input: "x", load });
    await cache.fetch({ ...base, input: "forever", ttlMs: null, load });
    now += 999;
    await cache.fetch({ ...base, input: "x", load });
    expect(load).toHaveBeenCalledTimes(2);
    now += 2;
    await cache.fetch({ ...base, input: "x", load });
    expect(load).toHaveBeenCalledTimes(3);
    now += 10 * 365 * 86_400_000;
    await cache.fetch({ ...base, input: "forever", ttlMs: null, load });
    expect(load).toHaveBeenCalledTimes(3);
  });

  it("does not cache failures", async () => {
    const load = vi.fn<() => Promise<string>>().mockRejectedValueOnce(new Error("down")).mockResolvedValue("up");
    await expect(cache.fetch({ ...base, input: "x", load })).rejects.toThrow("down");
    expect((await cache.fetch({ ...base, input: "x", load })).value).toBe("up");
  });

  it("reloads a stored value that no longer validates", async () => {
    await cache.fetch({ ...base, input: "x", load: async () => "old" });
    const result = await cache.fetch<string>({
      ...base,
      input: "x",
      load: async () => "new",
      parse: (stored) => {
        if (stored !== "new") throw new Error("stale");
        return stored;
      },
    });
    expect(result).toEqual({ value: "new", cached: false });
  });

  it("batches only unseen unique items and shares overlapping requests", async () => {
    const loadBatch = vi.fn(async (items: number[]) => items.map((item) => (item === 13 ? null : item * 2)));
    const request = { ...base, inputOf: (item: number) => item, batchSize: 3, loadBatch };
    const [a, b] = await Promise.all([
      cache.fetchBatch({ ...request, items: [1, 2, 2, 13, 4] }),
      cache.fetchBatch({ ...request, items: [4, 1] }),
    ]);
    expect(a).toEqual([2, 4, 4, null, 8]);
    expect(b).toEqual([8, 2]);
    expect(loadBatch.mock.calls.map(([items]) => items)).toEqual([[1, 2, 13], [4]]);
    expect(await cache.fetchBatch({ ...request, items: [13, 2] })).toEqual([null, 4]);
    expect(loadBatch).toHaveBeenCalledTimes(2);
    const rows = await db.select().from(apiCache).where(eq(apiCache.hitCount, 1));
    expect(rows).toHaveLength(2);
  });

  it("stores text carrying characters the database refuses, with them removed", async () => {
    const load = async () => ({ title: "a\u0000b\udc00", body: "line 1\n\tline 2" });
    const clean = { title: "ab", body: "line 1\n\tline 2" };
    expect(await cache.fetch({ ...base, service: "fetcher", input: "page", load })).toEqual({ value: clean, cached: false });
    expect(await cache.fetch({ ...base, service: "fetcher", input: "page", load })).toEqual({ value: clean, cached: true });
  });

  it("rejects a failed batch without caching it", async () => {
    const loadBatch = vi
      .fn<(items: number[]) => Promise<number[]>>()
      .mockRejectedValueOnce(new Error("down"))
      .mockImplementation(async (items) => items);
    const request = { ...base, items: [1], inputOf: (item: number) => item, batchSize: 20, loadBatch };
    await expect(cache.fetchBatch(request)).rejects.toThrow("down");
    expect(await cache.fetchBatch(request)).toEqual([1]);
  });
});
