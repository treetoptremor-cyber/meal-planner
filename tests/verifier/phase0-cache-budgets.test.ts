// Verifier (phase 0): cache layer and call budgets measured through the real adapters'
// mock call counters, not through hand-written loaders.
import { beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { AiError, getAi, mockAi } from "@/lib/adapters/ai";
import { callCounters, resetCallCounters } from "@/lib/adapters/counter";
import { getFetcher } from "@/lib/adapters/fetcher";
import { getNutrition } from "@/lib/adapters/nutrition";
import { getYouTube } from "@/lib/adapters/youtube";
import { Cache, TTL } from "@/lib/cache";
import { createPgliteDb, getDb, type Db } from "@/lib/db";
import { aiCalls, apiCache } from "@/lib/db/schema";

const schema = z.object({ items: z.array(z.string()) });
const req = { purpose: "verifier", promptVersion: "1", schema, instructions: "List.", input: "Carrots " };

beforeEach(async () => {
  resetCallCounters();
  mockAi.reset();
  const db = await getDb();
  await db.delete(apiCache);
  await db.delete(aiCalls);
});

const totalCalls = () => Object.values(callCounters).reduce((sum, counter) => sum + counter.count(), 0);

describe("repeat of an identical input makes 0 external calls (every cached adapter)", () => {
  it("ai, nutrition, fetcher and youtube", async () => {
    mockAi.setResponse("verifier", { items: ["carrot"] });
    const run = async () => {
      await getAi().generate(req);
      await getNutrition().search("carrots");
      await getNutrition().getFoods([900001, 900002]);
      await getFetcher().fetchPage("https://recipes.example.com/lemon-chickpea-skillet");
      await getYouTube().getVideos(["fixtureVid1", "fixtureVid2"]);
    };
    await run();
    const first = totalCalls();
    expect(first).toBe(1 + 1 + 1 + 1 + 2); // youtube without a key uses oEmbed, one per ID
    resetCallCounters();
    await run();
    expect(totalCalls()).toBe(0);
  });
});

describe("equivalent inputs share one key", () => {
  it('"Carrots " and "carrot" through the AI adapter', async () => {
    mockAi.setResponse("verifier", { items: ["carrot"] });
    await getAi().generate({ ...req, input: "Carrots " });
    await getAi().generate({ ...req, input: "carrot" });
    expect(callCounters.ai.count()).toBe(1);
  });

  it('"Carrots " and "carrot" through the nutrition adapter', async () => {
    await getNutrition().search("Carrots ");
    await getNutrition().search("carrot");
    expect(callCounters.nutrition.count("search")).toBe(1);
  });

  it("sorted lists: the same ingredients in another order share a key", async () => {
    mockAi.setResponse("verifier", { items: [] });
    await getAi().generate({ ...req, cacheInput: { items: ["Kale", "Carrots"] } });
    await getAi().generate({ ...req, cacheInput: { items: ["carrot", "kale"] } });
    expect(callCounters.ai.count()).toBe(1);
  });
});

describe("5 concurrent identical calls make 1 underlying call", () => {
  it("ai", async () => {
    mockAi.setResponse("verifier", async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
      return { items: ["x"] };
    });
    const results = await Promise.all(Array.from({ length: 5 }, () => getAi().generate(req)));
    expect(callCounters.ai.count()).toBe(1);
    expect(results).toEqual(Array(5).fill({ items: ["x"] }));
  });

  it("nutrition search and food details", async () => {
    await Promise.all(Array.from({ length: 5 }, () => getNutrition().search("kale")));
    await Promise.all(Array.from({ length: 5 }, () => getNutrition().getFoods([900003])));
    expect(callCounters.nutrition.count("search")).toBe(1);
    expect(callCounters.nutrition.count("foods")).toBe(1);
  });

  it("fetcher and youtube", async () => {
    await Promise.all(
      Array.from({ length: 5 }, () => getFetcher().fetchPage("https://blog.example.com/weeknight-tofu")),
    );
    await Promise.all(Array.from({ length: 5 }, () => getYouTube().getVideos(["fixtureVid3"])));
    expect(callCounters.fetcher.count()).toBe(1);
    expect(callCounters.youtube.count()).toBe(1);
  });

  it("a concurrent failure is shared, not cached, and the next call retries", async () => {
    mockAi.setResponse("verifier", { wrong: true });
    const settled = await Promise.allSettled(Array.from({ length: 5 }, () => getAi().generate(req)));
    expect(settled.every((s) => s.status === "rejected" && s.reason instanceof AiError)).toBe(true);
    expect(callCounters.ai.count()).toBe(2); // one call plus its single retry
    mockAi.setResponse("verifier", { items: [] });
    await getAi().generate(req);
    expect(callCounters.ai.count()).toBe(3);
  });
});

describe("prompt_version and expiry", () => {
  it("bumping prompt_version misses through the AI adapter", async () => {
    mockAi.setResponse("verifier", { items: [] });
    await getAi().generate(req);
    await getAi().generate({ ...req, promptVersion: "2" });
    await getAi().generate({ ...req, promptVersion: "2" });
    expect(callCounters.ai.count()).toBe(2);
  });

  it("expired FDC entries are refetched through the nutrition adapter (180-day TTL)", async () => {
    const db: Db = await createPgliteDb("memory://");
    let now = Date.parse("2026-01-01T00:00:00Z");
    const cache = new Cache(async () => db, () => now);
    const nutrition = getNutrition({ cache });
    await nutrition.search("kale");
    await nutrition.getFoods([900002]);
    now += TTL.fdc - 1000;
    await nutrition.search("kale");
    await nutrition.getFoods([900002]);
    expect(callCounters.nutrition.count()).toBe(2);
    now += 2000;
    await nutrition.search("kale");
    await nutrition.getFoods([900002]);
    expect(callCounters.nutrition.count("search")).toBe(2);
    expect(callCounters.nutrition.count("foods")).toBe(2);
  });

  it("an expired fetched page (30 days) is refetched", async () => {
    const db: Db = await createPgliteDb("memory://");
    let now = Date.parse("2026-01-01T00:00:00Z");
    const fetcher = getFetcher({ cache: new Cache(async () => db, () => now) });
    await fetcher.fetchPage("https://blog.example.com/weeknight-tofu");
    now += TTL.page + 1;
    await fetcher.fetchPage("https://blog.example.com/weeknight-tofu");
    expect(callCounters.fetcher.count()).toBe(2);
  });
});

describe("invariant 4: invalid AI responses", () => {
  it.each([[undefined], [null], ["not json"], [{ items: "nope" }], [{ items: [1, 2] }]])(
    "%j gets one retry then a clear AiError, and is never cached",
    async (bad) => {
      mockAi.setResponse("verifier", () => bad);
      await expect(getAi().generate(req)).rejects.toThrow(/AI returned an answer the app could not use/);
      expect(callCounters.ai.count()).toBe(2);
      expect(await (await getDb()).select().from(apiCache)).toHaveLength(0);
    },
  );

  it("a transport failure gives a clear AiError and is logged as unsuccessful", async () => {
    mockAi.setResponse("verifier", () => {
      throw new Error("boom");
    });
    await expect(getAi().generate(req)).rejects.toThrow(/could not be reached/);
    const rows = await (await getDb()).select().from(aiCalls);
    expect(rows.map((row) => row.success)).toEqual([false]);
  });

  it("every AI call (including cached ones) is logged in ai_calls", async () => {
    mockAi.setResponse("verifier", { items: [] });
    await getAi().generate(req);
    await getAi().generate(req);
    const rows = await (await getDb()).select().from(aiCalls).orderBy(aiCalls.id);
    expect(rows.map((row) => [row.purpose, row.success, row.cached])).toEqual([
      ["verifier", true, false],
      ["verifier", true, true],
    ]);
    expect(rows.every((row) => typeof row.latencyMs === "number")).toBe(true);
  });
});
