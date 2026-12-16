// Phase 11: saving a recipe from the user's browser with the save button.
import { beforeEach, describe, expect, it } from "vitest";
import { mockAi } from "@/lib/adapters/ai";
import { callCounters, resetCallCounters } from "@/lib/adapters/counter";
import { getDb } from "@/lib/db";
import { aiCalls, apiCache, deletedLinks, ingredientFoods, libraryCards } from "@/lib/db/schema";
import { bookmarklet, saveScript } from "@/lib/library/save-script";
import { getSaveKey, newSaveKey, saveRecipe, undoSave } from "@/lib/library/save";
import { addLinks, getLibraryState, readCardAgain } from "@/lib/library/store";

const URL_ = "https://kitchen.example.org/recipes/miso-beans";
const recipe = {
  url: URL_,
  title: "Miso Beans",
  ingredients: ["2 cans white beans", "2 tbsp white miso", "1 lemon"],
  yield: "4 servings",
  total_time: "PT25M",
  category: ["Dinner"],
  keywords: ["weeknight meals"],
  author: "Fixture Cook",
};

const send = async (d: unknown, options: { key?: string | null; confirmed?: boolean } = {}) =>
  saveRecipe({ k: options.key === undefined ? await getSaveKey() : options.key, d, confirmed: options.confirmed });

const cards = async () => (await getLibraryState()).cards;

beforeEach(async () => {
  const db = await getDb();
  for (const table of [libraryCards, deletedLinks, apiCache, aiCalls, ingredientFoods]) await db.delete(table);
  mockAi.reset();
  resetCallCounters();
});

describe("saving", () => {
  it("makes one AI call, fetches no page and stores a read card", async () => {
    const result = await send(recipe);
    expect(result).toMatchObject({
      status: "saved",
      url: URL_,
      card: { title: "Miso Beans", ingredients: 3, mealTypes: ["dinner"], course: "main", state: "read", check: false },
    });
    expect(callCounters.ai.count()).toBe(1);
    expect(callCounters.fetcher.count()).toBe(0);
    const [card] = await cards();
    expect(card).toMatchObject({ saved: true, sourceUrl: URL_, sourceType: "blog", creator: "Fixture Cook", cookMinutes: 25, servings: 4 });
  });

  it("says Already saved the second time, under any spelling of the link, with no calls", async () => {
    await send(recipe);
    resetCallCounters();
    for (const url of [URL_, `${URL_}/`, `${URL_}?utm_source=x#method`, "https://KITCHEN.example.org/recipes/miso-beans"]) {
      expect((await send({ ...recipe, url })).status).toBe("already");
    }
    expect(callCounters.ai.count() + callCounters.fetcher.count() + callCounters.nutrition.count()).toBe(0);
    expect(await cards()).toHaveLength(1);
  });

  it("can be undone, and saved again for no new AI call", async () => {
    const result = await send(recipe);
    if (result.status !== "saved") throw new Error(result.status);
    await undoSave({ id: result.card.id });
    expect(await cards()).toEqual([]);
    expect(await (await getDb()).select().from(deletedLinks)).toEqual([]);
    resetCallCounters();
    expect((await send(recipe)).status).toBe("saved");
    expect(callCounters.ai.count()).toBe(0);
  });

  it("fills in a blank card for the same link, and undo makes it blank again", async () => {
    const url = "https://blocked.example.com/miso-noodles";
    await addLinks(url);
    const [blank] = await cards();
    expect(blank).toMatchObject({ state: "blank", readProblem: "This site blocks the app. Open it and use the save button." });
    const result = await send({ ...recipe, url });
    expect(result).toMatchObject({ status: "filled", card: { id: blank.id, title: "Miso Beans", state: "read" } });
    expect(await cards()).toHaveLength(1);
    if (result.status !== "filled") throw new Error(result.status);
    await undoSave({ id: blank.id, blank: result.blank });
    expect(await cards()).toEqual([expect.objectContaining({ id: blank.id, state: "blank", readProblem: blank.readProblem, title: blank.title, ingredients: [] })]);
  });

  it("keeps the lines when the AI call fails, and Read again reads them without a fetch", async () => {
    mockAi.queueResponses("library-extract", {}, {});
    const result = await send(recipe);
    expect(result).toMatchObject({ status: "saved", card: { state: "unread", ingredients: 3 } });
    const [card] = await cards();
    expect(card).toMatchObject({ state: "unread", lines: recipe.ingredients });
    resetCallCounters();
    await readCardAgain(card.id);
    expect(callCounters.ai.count()).toBe(1);
    expect(callCounters.fetcher.count()).toBe(0);
    expect((await cards())[0]).toMatchObject({ state: "read", readProblem: null });
  });
});

describe("the save key", () => {
  it.each([["no key", null], ["a wrong key", "not-the-key"]])("asks first with %s", async (_, key) => {
    expect(await send(recipe, { key })).toEqual({ status: "confirm", title: "Miso Beans", url: URL_ });
    expect(await cards()).toEqual([]);
    expect(callCounters.ai.count()).toBe(0);
    expect((await send(recipe, { key, confirmed: true })).status).toBe("saved");
  });

  it("stops accepting an old key once it is replaced", async () => {
    const old = await getSaveKey();
    expect(await newSaveKey()).not.toBe(old);
    expect((await send(recipe, { key: old })).status).toBe("confirm");
    expect((await send(recipe)).status).toBe("saved");
  });
});

describe("what is taken", () => {
  it("keeps only ingredient-like lines of selected text", async () => {
    const result = await send({
      url: URL_,
      title: "A page",
      text: "Ingredients\n2 cans white beans\n1 lemon\nPreheat the oven to 400 degrees and roast for 20 minutes.\nThis is my grandmother's favourite thing to make on a rainy day.\nMethod\n1. Mash the beans.",
    });
    expect(result.status).toBe("saved");
    const [row] = await (await getDb()).select().from(libraryCards);
    expect(row.sourceLines).toEqual(["2 cans white beans", "1 lemon"]);
    expect(JSON.stringify(row)).not.toMatch(/Preheat|grandmother|Mash/);
  });

  it.each([
    ["nothing at all", { url: URL_, title: "A page" }],
    ["a selection with no ingredients", { url: URL_, title: "A page", text: "What a lovely blog post this is." }],
  ])("saves nothing for %s", async (_, d) => {
    expect(await send(d)).toMatchObject({ status: "nothing", url: URL_ });
    expect(await cards()).toEqual([]);
    expect(callCounters.ai.count()).toBe(0);
  });

  it("never stores instructions, a description or directions planted in other fields", async () => {
    await send({
      ...recipe,
      recipeInstructions: ["Preheat the oven to 425 and roast the beans."],
      description: "Whisk the miso with water until smooth, then pour it over.",
      raw: "Simmer for 40 minutes until thick.",
      title: "Miso Beans",
      keywords: ["weeknight meals", "Stir the beans into the pan and cook for 5 minutes."],
      ingredients: [...recipe.ingredients, "Bake at 400 degrees for 25 minutes until golden."],
    });
    const db = await getDb();
    const stored = JSON.stringify([await db.select().from(libraryCards), await db.select().from(apiCache)]);
    for (const step of ["Preheat", "until smooth", "Simmer", "Stir the beans", "until golden"]) expect(stored).not.toContain(step);
    for (const prompt of mockAi.prompts) expect(prompt.input).not.toMatch(/Preheat|until smooth|Simmer|Stir the beans|until golden/);
  });

  it.each([
    ["more than 16 KB", { ...recipe, ingredients: Array(400).fill("2 cans white beans and a little something more for size") }, 413],
    ["no link", { title: "Miso Beans", ingredients: recipe.ingredients }, 400],
    ["a link that isn't a web page", { ...recipe, url: "javascript:alert(1)" }, 400],
    ["a private address", { ...recipe, url: "http://127.0.0.1/admin" }, 400],
    ["something that isn't an object", "hello", 400],
    ["ingredients that aren't a list", { ...recipe, ingredients: "beans" }, 400],
  ])("refuses %s", async (_, d, status) => {
    await expect(send(d)).rejects.toMatchObject({ status });
    expect(await cards()).toEqual([]);
    expect(callCounters.ai.count()).toBe(0);
  });
});

describe("the script", () => {
  it("is small enough to live in a bookmark", () => {
    const link = bookmarklet("https://a-rather-long-name-for-a-meal-planner.example.vercel.app", "k".repeat(24));
    expect(Buffer.byteLength(link)).toBeLessThan(4096);
    expect(link.startsWith("javascript:")).toBe(true);
    expect(link).not.toMatch(/[#"<>\s]/);
  });

  it("is valid JavaScript, both ways", () => {
    expect(() => new Function(saveScript("https://app.example.com", "key"))).not.toThrow();
    expect(() => new Function(saveScript("https://app.example.com", "key", "completion"))).not.toThrow();
    expect(() => new Function(decodeURIComponent(bookmarklet("https://app.example.com", "key").slice(11)))).not.toThrow();
  });
});
