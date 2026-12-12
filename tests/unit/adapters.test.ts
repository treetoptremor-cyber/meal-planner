import { existsSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { AiError, getAi, mockAi } from "@/lib/adapters/ai";
import { callCounters, resetCallCounters } from "@/lib/adapters/counter";
import { getFetcher } from "@/lib/adapters/fetcher";
import { adapterMode } from "@/lib/adapters/mode";
import { getNutrition } from "@/lib/adapters/nutrition";
import { getStorage } from "@/lib/adapters/storage";
import { getYouTube } from "@/lib/adapters/youtube";
import { getDb } from "@/lib/db";
import { aiCalls, apiCache } from "@/lib/db/schema";

beforeEach(async () => {
  resetCallCounters();
  mockAi.reset();
  const db = await getDb();
  await db.delete(apiCache);
  await db.delete(aiCalls);
});

describe("adapter mode", () => {
  it("is mock without keys, live with them, and mock again when forced", () => {
    vi.stubEnv("MOCK_EXTERNAL", "");
    expect([adapterMode("ai"), adapterMode("nutrition"), adapterMode("storage")]).toEqual(["mock", "mock", "mock"]);
    vi.stubEnv("AI_API_KEY", "test-value");
    expect(adapterMode("ai")).toBe("live");
    vi.stubEnv("MOCK_EXTERNAL", "1");
    expect(adapterMode("ai")).toBe("mock");
    expect(adapterMode("fetcher")).toBe("mock");
    vi.unstubAllEnvs();
  });
});

const schema = z.object({ items: z.array(z.string()) });
const request = { purpose: "demo", promptVersion: "1", schema, instructions: "List things.", input: "Carrots" };

describe("ai adapter", () => {
  it("validates, caches and logs", async () => {
    mockAi.setResponse("demo", { items: ["carrot"] });
    const ai = getAi();
    expect(await ai.generate(request)).toEqual({ items: ["carrot"] });
    expect(await ai.generate({ ...request, input: " carrot " })).toEqual({ items: ["carrot"] });
    expect(ai.calls.count()).toBe(1);
    const rows = await (await getDb()).select().from(aiCalls).orderBy(aiCalls.id);
    expect(rows.map((row) => [row.purpose, row.success, row.cached])).toEqual([
      ["demo", true, false],
      ["demo", true, true],
    ]);
  });

  it("takes the provider and model from the settings, with no default for either", async () => {
    vi.stubEnv("MOCK_EXTERNAL", "");
    vi.stubEnv("AI_API_KEY", "test-value");
    vi.stubEnv("AI_MODEL", "some-model");
    await expect(getAi().generate(request)).rejects.toThrow(/No AI provider is set/);
    vi.stubEnv("AI_PROVIDER", "somebody-else");
    await expect(getAi().generate(request)).rejects.toThrow(/"somebody-else" is not supported/);
    vi.stubEnv("AI_PROVIDER", "OpenAI");
    expect(getAi().model).toBe("some-model");
    vi.stubEnv("AI_MODEL", "");
    await expect(getAi().generate(request)).rejects.toThrow(/AI_MODEL/);
    expect(callCounters.ai.count()).toBe(0);
    vi.unstubAllEnvs();
  });

  it("retries an invalid answer once", async () => {
    mockAi.queueResponses("demo", { wrong: true }, { items: [] });
    expect(await getAi().generate(request)).toEqual({ items: [] });
    expect(callCounters.ai.count()).toBe(2);
  });

  it("gives a clear error after two invalid answers and caches nothing", async () => {
    mockAi.setResponse("demo", { wrong: true });
    await expect(getAi().generate(request)).rejects.toThrow(AiError);
    expect(callCounters.ai.count()).toBe(2);
    expect(await (await getDb()).select().from(apiCache)).toHaveLength(0);
    const rows = await (await getDb()).select().from(aiCalls);
    expect(rows.map((row) => row.success)).toEqual([false, false]);
  });

  it("keys images by their bytes", async () => {
    mockAi.setResponse("demo", { items: [] });
    const ai = getAi();
    const photo = (byte: number) => ({ bytes: new Uint8Array([byte]), mimeType: "image/jpeg" as const });
    await ai.generate({ ...request, images: [photo(1), photo(2)] });
    await ai.generate({ ...request, images: [photo(2), photo(1)] });
    expect(ai.calls.count()).toBe(1);
    await ai.generate({ ...request, images: [photo(3)] });
    expect(ai.calls.count()).toBe(2);
  });
});

describe("nutrition adapter", () => {
  it("searches once per unique query", async () => {
    const nutrition = getNutrition();
    const hits = await nutrition.search("Carrots");
    await nutrition.search("carrot ");
    expect(hits[0].description).toBe("Carrots, raw");
    expect(nutrition.calls.count("search")).toBe(1);
  });

  it("fetches details in batches of 20 and only once", async () => {
    const nutrition = getNutrition();
    const ids = Array.from({ length: 25 }, (_, index) => 900001 + index);
    const foods = await nutrition.getFoods(ids);
    expect(foods.every(Boolean)).toBe(true);
    await nutrition.getFoods(ids);
    expect(nutrition.calls.count("foods")).toBe(2);
  });

  it("has Foundation fixtures that report energy under 2047/2048", async () => {
    const nutrition = getNutrition();
    const [hit] = await nutrition.search("chicken breast");
    const [food] = await nutrition.getFoods([hit.fdcId]);
    expect(food?.dataType).toBe("Foundation");
    expect(food?.nutrients.map((nutrient) => nutrient.id)).toEqual(expect.arrayContaining([2047, 2048]));
    expect(food?.nutrients.map((nutrient) => nutrient.id)).not.toContain(1008);
  });
});

describe("storage adapter", () => {
  it("writes to local disk, reads back and deletes", async () => {
    const storage = getStorage();
    const bytes = new Uint8Array([1, 2, 3]);
    const { key } = await storage.put(bytes, "image/png");
    expect(existsSync(path.join(process.env.STORAGE_DIR!, key))).toBe(true);
    expect((await storage.get(key))?.bytes).toEqual(bytes);
    await storage.delete(key);
    expect(await storage.get(key)).toBeNull();
    expect(storage.calls.count()).toBe(4);
  });

  it("refuses keys it did not create", async () => {
    await expect(getStorage().get("photos/../../etc/passwd")).rejects.toThrow("Invalid storage key");
  });
});

describe("youtube adapter", () => {
  const ids = ["fixtureVid1", "fixtureVid2", "fixtureVid3"];

  it("uses one videos.list request for several videos with a key", async () => {
    vi.stubEnv("YOUTUBE_API_KEY", "test-value");
    const youtube = getYouTube();
    const videos = await youtube.getVideos(ids);
    await youtube.getVideos(ids);
    expect(youtube.source).toBe("data-api");
    expect(youtube.calls.count("videos.list")).toBe(1);
    expect(videos[0]?.description).toContain("4 sausages");
    expect(videos[0]?.description).not.toContain("FIXTURE-STEP");
    vi.unstubAllEnvs();
  });

  it("falls back to title and channel through oEmbed", async () => {
    const youtube = getYouTube();
    const videos = await youtube.getVideos([...ids, "missing_video"]);
    await youtube.getVideos(ids);
    expect(youtube.source).toBe("oembed");
    expect(videos[0]).toMatchObject({ title: "Sheet Pan Sausage and Peppers", description: null });
    expect(videos[3]).toBeNull();
    expect(youtube.calls.count("oembed")).toBe(4);
  });
});

describe("fetcher adapter", () => {
  it("fetches a fixture page once", async () => {
    const fetcher = getFetcher();
    const page = await fetcher.fetchPage("https://recipes.example.com/lemon-chickpea-skillet");
    await fetcher.fetchPage("https://RECIPES.example.com/lemon-chickpea-skillet#comments");
    expect(page.recipes[0].ingredients).toHaveLength(4);
    expect(fetcher.calls.count()).toBe(1);
  });

  it("never stores directions", async () => {
    const fetcher = getFetcher();
    await fetcher.fetchPage("https://recipes.example.com/lemon-chickpea-skillet");
    const page = await fetcher.fetchPage("https://blog.example.com/weeknight-tofu");
    expect(page.text).toContain("14 oz firm tofu");
    // Prose is never kept, whatever it says.
    expect(page.text).not.toContain("Keeps for three days.");
    const stored = JSON.stringify(await (await getDb()).select().from(apiCache));
    expect(stored).not.toContain("FIXTURE-STEP");
    expect(stored).not.toContain("recipeInstructions");
  });

  it.each([
    "file:///etc/passwd",
    "ftp://example.com/x",
    "http://localhost/admin",
    "http://localhost.:8080/",
    "http://127.0.0.1/",
    "http://2130706433/",
    "http://10.0.0.5/",
    "http://192.168.1.1/",
    "http://169.254.169.254/latest/meta-data",
    "http://[::1]/",
    "http://[::ffff:127.0.0.1]/",
    "http://[fd00::1]/",
    "http://metadata.google.internal/",
    "http://intranet/",
    "https://user:pw@example.com/",
    "not a link",
  ])("rejects %s without making a call", async (link) => {
    await expect(getFetcher().fetchPage(link)).rejects.toMatchObject({ reason: "blocked" });
    expect(callCounters.fetcher.count()).toBe(0);
  });

  it("rejects a 10 MB page", async () => {
    await expect(getFetcher().fetchPage("https://big.example.com/huge")).rejects.toMatchObject({ reason: "too_large" });
  });
});
