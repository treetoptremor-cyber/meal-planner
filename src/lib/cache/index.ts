import { eq, inArray, sql } from "drizzle-orm";
import { getDb, type Db } from "@/lib/db";
import { apiCache } from "@/lib/db/schema";
import { storable } from "@/lib/storable";
import { cacheKey, type CacheKeyParts } from "./normalize";

export * from "./normalize";

export type CacheService = "ai" | "nutrition" | "fetcher" | "youtube";

const DAY = 24 * 60 * 60 * 1000;

/** How long entries last (plan §2a). `null` means no expiry. */
export const TTL = {
  fdc: 180 * DAY,
  ruleTerms: null,
  youtube: 30 * DAY,
  page: 30 * DAY,
  // AI parse and extraction results last until prompt_version changes.
  ai: null,
} as const;

interface CommonRequest extends Omit<CacheKeyParts, "input" | "service"> {
  service: CacheService;
  ttlMs: number | null;
}

export interface CacheRequest<T> extends CommonRequest {
  input: unknown;
  /** The real external call. Throwing stores nothing. */
  load: () => Promise<T>;
  /** Validates a stored value; if it throws, the entry is treated as a miss. */
  parse?: (stored: unknown) => T;
}

export interface CacheBatchRequest<I, T> extends CommonRequest {
  items: readonly I[];
  /** The part of each item that identifies it. */
  inputOf: (item: I) => unknown;
  batchSize: number;
  /** One external call. Returns results in item order, with `null` for "not found". */
  loadBatch: (items: I[]) => Promise<(T | null)[]>;
}

export interface CacheResult<T> {
  value: T;
  /** True when this caller did not trigger an external call. */
  cached: boolean;
}

interface Deferred {
  promise: Promise<unknown>;
  resolve: (value: unknown) => void;
  reject: (error: unknown) => void;
}

function deferred(): Deferred {
  let resolve!: Deferred["resolve"];
  let reject!: Deferred["reject"];
  const promise = new Promise<unknown>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  promise.catch(() => {}); // callers handle errors; avoid unhandled-rejection noise
  return { promise, resolve, reject };
}

/** What a value looks like after being stored, so hits and misses return the same shape. */
const asStored = <T>(value: T): T => storable(JSON.parse(JSON.stringify({ v: value ?? null })).v) as T;

export class Cache {
  private inFlight = new Map<string, Promise<CacheResult<unknown>>>();
  private batchInFlight = new Map<string, Promise<unknown>>();

  constructor(
    private readonly db: () => Promise<Db> = getDb,
    private readonly now: () => number = Date.now,
  ) {}

  /** Returns a stored value, or runs `load` once even if identical requests overlap. */
  async fetch<T>(request: CacheRequest<T>): Promise<CacheResult<T>> {
    const key = cacheKey(request);
    // No await between the lookup and the set, so concurrent callers cannot both load.
    const pending = this.inFlight.get(key);
    if (pending) {
      const { value } = await pending;
      return { value: structuredClone(value) as T, cached: true };
    }
    const work = this.fetchUncontended(key, request);
    this.inFlight.set(key, work);
    try {
      const result = await work;
      return { value: structuredClone(result.value) as T, cached: result.cached };
    } finally {
      this.inFlight.delete(key);
    }
  }

  private async fetchUncontended<T>(key: string, request: CacheRequest<T>): Promise<CacheResult<T>> {
    const stored = (await this.read([key])).get(key);
    if (stored) {
      try {
        const value = request.parse ? request.parse(stored.v) : (stored.v as T);
        await this.recordHits([key]);
        return { value, cached: true };
      } catch {
        // The stored shape is out of date: fall through and load again.
      }
    }
    const value = asStored(await request.load());
    await this.write(key, request, value);
    return { value, cached: false };
  }

  /** Per-item caching for batch endpoints: only unseen, unique items are requested. */
  async fetchBatch<I, T>(request: CacheBatchRequest<I, T>): Promise<(T | null)[]> {
    const keys = request.items.map((item) => cacheKey({ ...request, input: request.inputOf(item) }));
    const waiting = new Map<string, Promise<unknown>>();
    const mine = new Map<string, { item: I; result: Deferred }>();
    keys.forEach((key, index) => {
      if (waiting.has(key)) return;
      let promise = this.batchInFlight.get(key);
      if (!promise) {
        const result = deferred();
        mine.set(key, { item: request.items[index], result });
        this.batchInFlight.set(key, result.promise);
        promise = result.promise;
      }
      waiting.set(key, promise);
    });
    if (mine.size) void this.loadMissing(request, mine);
    const values = new Map<string, unknown>();
    await Promise.all(
      [...waiting].map(async ([key, promise]) => {
        values.set(key, await promise);
      }),
    );
    return keys.map((key) => structuredClone(values.get(key)) as T | null);
  }

  private async loadMissing<I, T>(
    request: CacheBatchRequest<I, T>,
    mine: Map<string, { item: I; result: Deferred }>,
  ): Promise<void> {
    const settle = (key: string, outcome: { value: unknown } | { error: unknown }) => {
      const entry = mine.get(key)!;
      this.batchInFlight.delete(key);
      if ("error" in outcome) entry.result.reject(outcome.error);
      else entry.result.resolve(outcome.value);
    };
    try {
      const stored = await this.read([...mine.keys()]);
      const hits = [...stored.keys()];
      if (hits.length) await this.recordHits(hits);
      for (const key of hits) settle(key, { value: stored.get(key)!.v });

      const missing = [...mine.keys()].filter((key) => !stored.has(key));
      for (let start = 0; start < missing.length; start += request.batchSize) {
        const chunk = missing.slice(start, start + request.batchSize);
        try {
          const loaded = await request.loadBatch(chunk.map((key) => mine.get(key)!.item));
          for (const [index, key] of chunk.entries()) {
            const value = asStored(loaded[index] ?? null);
            await this.write(key, request, value);
            settle(key, { value });
          }
        } catch (error) {
          for (const key of chunk) if (this.batchInFlight.has(key)) settle(key, { error });
        }
      }
    } catch (error) {
      for (const key of mine.keys()) if (this.batchInFlight.has(key)) settle(key, { error });
    }
  }

  /** The stored values for these inputs, or undefined where there is none. Makes no external call. */
  async peek<T>(request: CommonRequest, inputs: readonly unknown[]): Promise<(T | undefined)[]> {
    if (!inputs.length) return [];
    const keys = inputs.map((input) => cacheKey({ ...request, input }));
    const stored = await this.read([...new Set(keys)]);
    if (stored.size) await this.recordHits([...stored.keys()]);
    return keys.map((key) => (stored.has(key) ? (structuredClone(stored.get(key)!.v) as T) : undefined));
  }

  /** Stores the answer to an external call that was made some other way, such as in a batch job. */
  async put(request: CommonRequest, input: unknown, value: unknown): Promise<void> {
    await this.write(cacheKey({ ...request, input }), request, asStored(value));
  }

  private async read(keys: string[]): Promise<Map<string, { v: unknown }>> {
    const db = await this.db();
    const rows = await db.select().from(apiCache).where(inArray(apiCache.key, keys));
    const now = this.now();
    return new Map(
      rows
        .filter((row) => !row.expiresAt || row.expiresAt.getTime() > now)
        .map((row) => [row.key, row.response]),
    );
  }

  private async recordHits(keys: string[]): Promise<void> {
    const db = await this.db();
    for (const key of keys) {
      await db
        .update(apiCache)
        .set({ hitCount: sql`${apiCache.hitCount} + 1` })
        .where(eq(apiCache.key, key));
    }
  }

  private async write(key: string, request: CommonRequest, value: unknown): Promise<void> {
    const db = await this.db();
    const now = this.now();
    const row = {
      service: request.service,
      purpose: request.purpose,
      response: { v: value },
      createdAt: new Date(now),
      expiresAt: request.ttlMs === null ? null : new Date(now + request.ttlMs),
      hitCount: 0,
    };
    await db
      .insert(apiCache)
      .values({ key, ...row })
      .onConflictDoUpdate({ target: apiCache.key, set: row });
  }
}

const globalCache = globalThis as typeof globalThis & { __mealPlannerCache?: Cache };

/** The one shared cache every adapter uses. */
export function getCache(): Cache {
  return (globalCache.__mealPlannerCache ??= new Cache());
}
