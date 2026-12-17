import { zodTextFormat } from "openai/helpers/zod";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mockAi, type AiAdapter } from "@/lib/adapters/ai";
import { callCounters, resetCallCounters } from "@/lib/adapters/counter";
import { FOOD_FIXTURES } from "@/lib/adapters/nutrition/fixtures";
import { getDb } from "@/lib/db";
import { aiCalls, apiCache, ingredientFoods, libraryCards } from "@/lib/db/schema";
import { cleanSummary, extractRecipes } from "@/lib/library/extract";
import { filterCards, NO_FILTER } from "@/lib/library/filter";
import { findLinks, readLink } from "@/lib/library/links";
import { minutesOf, servingsOf } from "@/lib/library/read";
import { addLinks, deleteCard, getLibraryState, lookUpCard, readCardAgain, updateCard } from "@/lib/library/store";
import type { CardDraft, LibraryCard } from "@/lib/library/types";
import { cardBody } from "@/lib/library/validation";
import { setMatch } from "@/lib/nutrition/store";

const CHICKPEAS = "https://recipes.example.com/lemon-chickpea-skillet";
const TOFU = "https://blog.example.com/weeknight-tofu";
const VIDEOS = [1, 2, 3].map((n) => `https://www.youtube.com/watch?v=fixtureVid${n}`);
const FIVE = [CHICKPEAS, TOFU, ...VIDEOS].join("\n");

beforeEach(async () => {
  vi.unstubAllEnvs();
  resetCallCounters();
  mockAi.reset();
  const db = await getDb();
  for (const table of [apiCache, aiCalls, ingredientFoods, libraryCards]) await db.delete(table);
});

const counts = () => ({
  ai: callCounters.ai.count(),
  fetch: callCounters.fetcher.count(),
  youtube: callCounters.youtube.count(),
  search: callCounters.nutrition.count("search"),
  foods: callCounters.nutrition.count("foods"),
});
const NONE = { ai: 0, fetch: 0, youtube: 0, search: 0, foods: 0 };

const cards = async () => (await getLibraryState()).cards;
const byUrl = async (url: string) => (await cards()).find((card) => card.sourceUrl === url)!;
/** Everything the database holds, as one string. */
const everythingStored = async () => {
  const db = await getDb();
  return JSON.stringify([await db.select().from(apiCache), await db.select().from(libraryCards)]);
};
const per100 = (description: string, id: number) =>
  FOOD_FIXTURES.find((food) => food.description === description)!.nutrients.find((n) => n.id === id)!.amount;

const draftOf = (card: LibraryCard, patch: Partial<CardDraft> = {}): CardDraft => ({
  title: card.title,
  summary: card.summary,
  creator: card.creator,
  cuisine: card.cuisine,
  tags: card.tags,
  cookMinutes: card.cookMinutes,
  mealTypes: card.mealTypes,
  note: card.note,
  ingredients: card.ingredients.map((item) => ({ ...item, grams: null })),
  ...patch,
});

describe("a blog with recipe data", () => {
  it("becomes a correct card with per-serving amounts and macros", async () => {
    expect(await addLinks(CHICKPEAS)).toEqual([{ link: CHICKPEAS, status: "added" }]);
    const card = await byUrl(CHICKPEAS);
    expect(card).toMatchObject({
      title: "Lemon Chickpea Skillet",
      sourceType: "blog",
      creator: "Test Kitchen",
      cuisine: "Mediterranean",
      cookMinutes: 30,
      mealTypes: ["dinner"],
      partial: false,
      readProblem: null,
      needsLookup: false,
    });
    expect(card.ingredients).toEqual([
      { name: "chickpeas", qty: 0.25, unit: "can", grams: 100, line: "1 can chickpeas" },
      { name: "kale", qty: 0.25, unit: "bunch", grams: 50, line: "1 bunch kale" },
      { name: "lemon", qty: 0.25, unit: "item", grams: 25, line: "1 lemon" },
      { name: "garlic", qty: 0.5, unit: "clove", grams: 2.5, line: "2 cloves garlic" },
    ]);
    expect(card.summary).toBe("A dish built around chickpeas, kale and lemon.");
    const kcal = per100("Chickpeas, canned", 1008) + 0.5 * per100("Kale, raw", 1008) + 0.025 * per100("Garlic, raw", 1008);
    expect(card.macros!.totals.kcal).toBeCloseTo(kcal, 6);
    expect(card.macros).toMatchObject({ unmatched: ["lemon"], complete: false });
    const [row] = await (await getDb()).select().from(libraryCards);
    expect(row.macrosPerServing).toEqual(card.macros);
    expect(row.sourceLines).toEqual(["1 can chickpeas", "1 bunch kale", "1 lemon", "2 cloves garlic"]);
    expect(counts()).toMatchObject({ ai: 1, fetch: 1, youtube: 0, foods: 1 });
  });
});

describe("a blog without recipe data", () => {
  it("becomes a card through AI extraction of the page text", async () => {
    await addLinks(TOFU);
    const card = await byUrl(TOFU);
    expect(card).toMatchObject({ title: "Weeknight Tofu", creator: "blog.example.com", readProblem: null });
    expect(card.ingredients.map((item) => item.name)).toEqual(["firm tofu", "broccoli", "soy sauce"]);
    // 14 oz over 4 servings.
    expect(card.ingredients[0].grams).toBeCloseTo((14 * 28.349523) / 4, 1);
    expect(card.macros!.totals.kcal).toBeGreaterThan(100);
    const prompt = mockAi.prompts.find((p) => p.purpose === "library-extract")!;
    expect(prompt.input).toContain("14 oz firm tofu");
    expect(prompt.input).not.toContain("FIXTURE-STEP");
  });
});

describe("YouTube links", () => {
  it("become cards with the Data API", async () => {
    vi.stubEnv("YOUTUBE_API_KEY", "test-value");
    await addLinks(VIDEOS[0]);
    const card = await byUrl(VIDEOS[0]);
    expect(card).toMatchObject({
      title: "Sheet Pan Sausage and Peppers",
      sourceType: "youtube",
      creator: "Fixture Kitchen",
      partial: false,
    });
    expect(card.ingredients.map((item) => item.name)).toEqual(["sausages", "bell peppers", "onion"]);
    expect(callCounters.youtube.count("videos.list")).toBe(1);
  });

  it("become cards from the title alone with oEmbed, marked as incomplete", async () => {
    await addLinks(VIDEOS[0]);
    const card = await byUrl(VIDEOS[0]);
    expect(card).toMatchObject({
      title: "Sheet Pan Sausage and Peppers",
      creator: "Fixture Kitchen",
      ingredients: [],
      macros: null,
      partial: true,
      readProblem: null,
    });
    expect(callCounters.youtube.count("oembed")).toBe(1);
    expect(mockAi.prompts[0].input).not.toContain("sausages\\n");
  });

  it("uses one videos.list request for three links", async () => {
    vi.stubEnv("YOUTUBE_API_KEY", "test-value");
    await addLinks(VIDEOS.join(" "));
    expect(await cards()).toHaveLength(3);
    expect(callCounters.youtube.count("videos.list")).toBe(1);
    expect(callCounters.youtube.count()).toBe(1);
    expect(callCounters.ai.count()).toBe(1);
    expect(callCounters.fetcher.count()).toBe(0);
  });

  it("treats every spelling of a video link as the same link", async () => {
    await addLinks(VIDEOS[1]);
    resetCallCounters();
    const results = await addLinks(
      "https://youtu.be/fixtureVid2?si=abc https://m.youtube.com/shorts/fixtureVid2 https://www.youtube.com/watch?v=fixtureVid2&t=30s",
    );
    expect(results.map((result) => result.status)).toEqual(["already", "already", "already"]);
    expect(counts()).toEqual(NONE);
    expect(await cards()).toHaveLength(1);
  });

  it("keeps a blank card for a missing video or a channel page", async () => {
    const results = await addLinks("https://youtu.be/nosuchvideo https://www.youtube.com/@someone");
    expect(results.map((result) => result.status)).toEqual(["unread", "unread"]);
    expect((await cards()).every((card) => card.readProblem && card.sourceUrl)).toBe(true);
    expect(callCounters.ai.count()).toBe(0);
  });
});

describe("refused links", () => {
  it.each([
    "file:///etc/passwd",
    "http://localhost",
    "localhost:3000/admin",
    "http://[::1]",
    "169.254.169.254",
    "http://169.254.169.254/latest/meta-data",
    "https://big.example.com/huge",
  ])("saves nothing for %s", async (link) => {
    const [result] = await addLinks(link);
    expect(result.status).toBe("rejected");
    expect(result.message).toBeTruthy();
    expect(await cards()).toHaveLength(0);
    expect(callCounters.ai.count()).toBe(0);
    expect(await everythingStored()).not.toContain("xxxxxxxx");

    // Pasting it again is refused again, without another download.
    resetCallCounters();
    expect((await addLinks(link))[0].status).toBe("rejected");
    expect(counts()).toEqual(NONE);
  });

  it("refuses a link too long to keep, and copes with odd characters", async () => {
    expect((await addLinks(`https://blog.example.com/${"a".repeat(3000)}`))[0].status).toBe("rejected");
    expect((await addLinks("https://blog.example.com/a\u0000b\ud800"))[0].status).toBe("unread");
  });

  it("still reads the good links pasted alongside", async () => {
    const results = await addLinks(`http://localhost ${TOFU}`);
    expect(results.map((result) => result.status)).toEqual(["rejected", "added"]);
    expect(await cards()).toHaveLength(1);
  });

  it("needs at least one link and takes at most five", async () => {
    await expect(addLinks("dinner ideas, e.g. soup")).rejects.toThrow("Paste a link");
    await expect(addLinks(`${FIVE}\nhttps://blog.example.com/sixth`)).rejects.toThrow("up to 5");
    expect(counts()).toEqual(NONE);
  });
});

describe("call budgets", () => {
  it("makes 1 AI call for five links, and none when they are pasted again", async () => {
    vi.stubEnv("YOUTUBE_API_KEY", "test-value");
    await addLinks(FIVE);
    const names = new Set((await cards()).flatMap((card) => card.ingredients.map((item) => item.name)));
    expect(counts()).toMatchObject({ ai: 1, fetch: 2, youtube: 1, search: names.size });
    expect(counts().foods).toBe(1);
    expect(await cards()).toHaveLength(5);
    // In the order they were pasted.
    expect((await cards()).map((card) => card.sourceUrl)).toEqual([CHICKPEAS, TOFU, ...VIDEOS]);

    resetCallCounters();
    expect((await addLinks(FIVE)).every((result) => result.status === "already")).toBe(true);
    expect(counts()).toEqual(NONE);

    // Even after deleting the cards, everything comes from the cache.
    for (const card of await cards()) await deleteCard(card.id);
    await addLinks(FIVE);
    expect(await cards()).toHaveLength(5);
    expect(counts()).toEqual(NONE);
  });

  it("asks the AI only about the links it has not read", async () => {
    await addLinks(CHICKPEAS);
    resetCallCounters();
    await addLinks(`${CHICKPEAS} ${TOFU}`);
    expect(callCounters.ai.count()).toBe(1);
    expect(mockAi.prompts.at(-1)!.input).not.toContain("chickpeas");
  });

  it("makes one card when the same link arrives twice at once", async () => {
    await Promise.all([addLinks(TOFU), addLinks(TOFU)]);
    expect(await cards()).toHaveLength(1);
    expect(callCounters.ai.count()).toBe(1);
    expect(callCounters.fetcher.count()).toBe(1);
  });
});

describe("failed extraction", () => {
  it("keeps the link on a blank card when the page can't be fetched", async () => {
    const link = "https://blog.example.com/gone";
    const [result] = await addLinks(link);
    expect(result).toMatchObject({ status: "unread", message: expect.stringContaining("404") });
    expect(await byUrl(link)).toMatchObject({ ingredients: [], macros: null, sourceUrl: link });
    expect(callCounters.ai.count()).toBe(0);
  });

  it("retries an invalid AI answer once, then keeps blank cards that can be read again", async () => {
    mockAi.setResponse("library-extract", { links: [{ nonsense: true }] });
    const results = await addLinks(`${CHICKPEAS} ${TOFU}`);
    expect(results.map((result) => result.status)).toEqual(["unread", "unread"]);
    expect(results[0].message).toContain("AI");
    expect(callCounters.ai.count()).toBe(2);
    const card = await byUrl(CHICKPEAS);
    expect(card).toMatchObject({ title: "Lemon Chickpea Skillet", ingredients: [] });

    mockAi.reset();
    await readCardAgain(card.id);
    expect(await byUrl(CHICKPEAS)).toMatchObject({ readProblem: null, cuisine: "Mediterranean" });
    expect((await byUrl(CHICKPEAS)).ingredients).toHaveLength(4);
    await expect(readCardAgain(card.id)).rejects.toThrow("already been filled in");
  });

  it("keeps a blank card when the AI finds no recipe", async () => {
    mockAi.setResponse("library-extract", {
      links: [
        {
          index: 0, is_recipe: false, title: "", summary: "", servings: 1, ingredients: [], complete_list: false,
          cuisine: null, meal_types: [], tags: [], cook_minutes: null,
        },
      ],
    });
    expect((await addLinks(TOFU))[0].status).toBe("unread");
  });
});

describe("instructions are never stored", () => {
  it("is true of every fixture", async () => {
    vi.stubEnv("YOUTUBE_API_KEY", "test-value");
    await addLinks(FIVE);
    const stored = await everythingStored();
    expect(stored).not.toContain("FIXTURE-STEP");
    expect(stored).not.toContain("recipeInstructions");
  });

  it("cleans an AI answer that slips steps into it", async () => {
    mockAi.setResponse("library-extract", {
      links: [
        {
          index: 0,
          is_recipe: true,
          title: "Tofu Bowl",
          summary: "Preheat the oven to 400 degrees. Bake the tofu for 20 minutes.",
          servings: 2,
          ingredients: [
            { name: "roast beef", qty: 2, unit: "slice", grams: 60, query: "roast beef" },
            { name: "Stir the tahini into the yogurt.", qty: null, unit: null, grams: null, query: "tahini" },
            { name: "sizzle garlic in oil", qty: null, unit: null, grams: null, query: "garlic raw" },
            { name: "julienne carrots", qty: null, unit: null, grams: null, query: "carrot raw" },
            { name: "olive oil", qty: 1, unit: "tbsp", grams: 14, query: "oil olive" },
          ],
          complete_list: true,
          cuisine: "Simmer for 10 minutes.",
          meal_types: ["dinner"],
          tags: ["quick", "Whisk the sauce until smooth.", "julienne carrots"],
          cook_minutes: 20,
        },
      ],
    });
    await addLinks(TOFU);
    const card = await byUrl(TOFU);
    expect(card).toMatchObject({ summary: "", cuisine: null, tags: ["quick"], partial: true });
    expect(card.ingredients.map((item) => item.name)).toEqual(["roast beef", "olive oil"]);
    const stored = await everythingStored();
    for (const step of ["Preheat", "Bake the tofu", "Stir the tahini", "Simmer for", "Whisk the sauce", "sizzle", "julienne"]) {
      expect(stored).not.toContain(step);
    }
  });

  it("does not copy the source's sentences into a summary", () => {
    const source = "A bright one-pan dinner with chickpeas and greens.";
    expect(cleanSummary(source, source)).toBe("");
    expect(cleanSummary("Chickpeas and greens in one pan. Quick. Third sentence.", source)).toBe(
      "Chickpeas and greens in one pan. Quick.",
    );
  });

  it("turns away steps typed into a card", async () => {
    await addLinks(TOFU);
    const card = await byUrl(TOFU);
    const steps = "Preheat the oven. Bake for 20 minutes.";
    for (const patch of [{ note: steps }, { summary: steps }, { tags: ["Bake it for 5 minutes."] }]) {
      expect(cardBody.safeParse(draftOf(card, patch)).success).toBe(false);
    }
    expect(cardBody.safeParse(draftOf(card, { note: "Extra chili next time." })).success).toBe(true);
    expect(cardBody.safeParse(draftOf(card, { summary: "One. Two. Three." })).success).toBe(false);
  });
});

describe("editing cards", () => {
  it("saves changes, and asks the AI only for weights it lacks", async () => {
    await addLinks(CHICKPEAS);
    let card = await byUrl(CHICKPEAS);
    resetCallCounters();
    await updateCard(card.id, draftOf(card, { title: "My skillet", note: "Good cold." }));
    expect(counts()).toEqual(NONE);
    card = await byUrl(CHICKPEAS);
    expect(card).toMatchObject({ title: "My skillet", note: "Good cold." });
    expect(card.ingredients[0].grams).toBe(100);

    // Twice the amount scales the weight; a weight unit is exact; a new volume needs the AI.
    const [chickpeas, kale] = card.ingredients;
    await updateCard(
      card.id,
      draftOf(card, {
        ingredients: [
          { ...chickpeas, qty: 0.5, grams: null },
          { ...kale, grams: 80 },
          { name: "carrots", qty: 100, unit: "g", grams: null },
          { name: "white rice", qty: 1, unit: "cup", grams: null },
        ],
      }),
    );
    card = await byUrl(CHICKPEAS);
    expect(card.ingredients.map((item) => item.grams)).toEqual([200, 80, 100, 150]);
    expect(counts()).toMatchObject({ ai: 1, search: 2, foods: 1 });
    expect(card.macros!.unmatched).toEqual([]);
    const [row] = await (await getDb()).select().from(libraryCards);
    // The user's own list replaces the page's wording.
    expect(row.sourceLines).toEqual([]);

    resetCallCounters();
    await updateCard(card.id, draftOf(card));
    expect(counts()).toEqual(NONE);
  });

  it("follows a corrected food match", async () => {
    await addLinks(CHICKPEAS);
    const before = (await byUrl(CHICKPEAS)).macros!.totals.kcal!;
    const rows = await (await getDb()).select().from(ingredientFoods);
    await setMatch(rows.find((row) => row.normalizedName === "kale")!.id, null);
    const after = (await byUrl(CHICKPEAS)).macros!;
    expect(after.totals.kcal).toBeCloseTo(before - 0.5 * per100("Kale, raw", 1008), 6);
    expect(after.unmatched).toEqual(["kale", "lemon"]);
  });

  it("offers a lookup for foods with no match recorded", async () => {
    await addLinks(CHICKPEAS);
    await (await getDb()).delete(ingredientFoods);
    let card = await byUrl(CHICKPEAS);
    expect(card).toMatchObject({ needsLookup: true });
    expect(card.macros!.totals.kcal).toBeNull();
    resetCallCounters();
    await lookUpCard(card.id);
    card = await byUrl(CHICKPEAS);
    expect(card.needsLookup).toBe(false);
    expect(card.macros!.totals.kcal).toBeGreaterThan(0);
    expect(counts()).toEqual(NONE); // searches are still cached
  });

  it("says when a card is gone", async () => {
    await expect(deleteCard(999999)).rejects.toThrow("no longer in the library");
  });
});

describe("the live AI request", () => {
  it("has a schema OpenAI's Structured Outputs helper accepts", async () => {
    let format: unknown;
    const ai = {
      generatePerItem: async (request: Parameters<AiAdapter["generatePerItem"]>[0]) => {
        const { schema } = request.prompt([...request.items]);
        format = zodTextFormat(schema, "library_extract");
        return [];
      },
    } as unknown as AiAdapter;
    await extractRecipes([{ kind: "video-title", title: "Soup" }], ai);
    expect(format).toMatchObject({ type: "json_schema", strict: true });
  });
});

describe("helpers", () => {
  it("finds links in pasted text", () => {
    expect(findLinks("Try this: <https://a.example.com/x>, and (www.example.org/y). Also example.com/z_(1)")).toEqual([
      "https://a.example.com/x",
      "www.example.org/y",
      "example.com/z_(1)",
    ]);
    expect(readLink("example.com/soup?utm_source=x&id=2#top")).toEqual({
      kind: "blog",
      url: "https://example.com/soup?id=2",
    });
  });

  it("reads times and servings", () => {
    expect(["PT20M", "PT1H30M", "P1DT1H", "PT0M", "20 minutes"].map((value) => minutesOf(value))).toEqual([
      20, 90, 1500, null, null,
    ]);
    expect(["4", "4 servings", "Serves 4-6", "24 cookies", "Makes 12", "1 loaf"].map((v) => servingsOf(v))).toEqual([
      4, 4, 4, null, null, null,
    ]);
  });

  it("searches and filters cards", async () => {
    await addLinks(`${CHICKPEAS} ${TOFU} ${VIDEOS[2]}`);
    const all = await cards();
    const titles = (filter: Partial<typeof NO_FILTER>) => filterCards(all, { ...NO_FILTER, ...filter }).map((c) => c.title);
    expect(titles({})).toHaveLength(3);
    expect(titles({ search: "broccoli" })).toEqual(["Weeknight Tofu"]);
    expect(titles({ search: "fixture kitchen tacos" })).toEqual(["Black Bean Tacos"]);
    expect(titles({ cuisine: "mediterranean" })).toEqual(["Lemon Chickpea Skillet"]);
    expect(titles({ maxMinutes: 30 })).toEqual(["Lemon Chickpea Skillet"]);
    expect(titles({ source: "youtube" })).toEqual(["Black Bean Tacos"]);
    expect(titles({ meal: "dessert" })).toEqual([]);
  });
});
