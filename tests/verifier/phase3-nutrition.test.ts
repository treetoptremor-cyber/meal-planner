// Verifier (phase 3): nutrition engine. Expected values are worked out by hand from the
// fixture table (per 100 g), not from app code. Written independently of the builder's tests.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AiError, mockAi } from "@/lib/adapters/ai";
import { callCounters, resetCallCounters } from "@/lib/adapters/counter";
import { getNutrition, type FoodDetails } from "@/lib/adapters/nutrition";
import { mockNutritionTransport } from "@/lib/adapters/nutrition/mock";
import { getDb } from "@/lib/db";
import { aiCalls, apiCache, ingredientFoods, pantryItems } from "@/lib/db/schema";
import { analyzeIngredients, matchFoods } from "@/lib/nutrition/engine";
import { getFoodsState, setMatch } from "@/lib/nutrition/store";

const ai = () => callCounters.ai.count();
const searches = () => callCounters.nutrition.count("search");
const detailRequests = () => callCounters.nutrition.count("foods");

beforeEach(async () => {
  resetCallCounters();
  mockAi.reset();
  const db = await getDb();
  for (const table of [apiCache, ingredientFoods, pantryItems, aiCalls]) await db.delete(table);
});
afterEach(() => vi.restoreAllMocks());

const close = (actual: number | null, target: number, key: string) => {
  expect(actual, key).not.toBeNull();
  expect(Math.abs(actual! - target), `${key}: ${actual} vs ${target}`).toBeLessThanOrEqual(Math.abs(target) * 0.01 + 1e-9);
};

describe("Done when: macros within 1% of the fixture FDC values", () => {
  it("weights in g, oz, kg and an AI-estimated volume add up to the hand-worked totals", async () => {
    // The AI says 2 cups of rice weigh 370 g; everything else has a weight unit.
    mockAi.setResponse("ingredient-match", (prompt: { input: string }) => {
      const { ingredients } = JSON.parse(prompt.input) as { ingredients: { index: number; name: string }[] };
      return {
        items: ingredients.map(({ index, name }) => ({
          index,
          query: name,
          grams: name === "white rice" ? 370 : null,
        })),
      };
    });
    const { macros, ingredients } = await analyzeIngredients([
      { name: "chicken breast", qty: 200, unit: "g" }, // Foundation: 106 / 22.5 / 1.9 / 0 / 0
      { name: "salmon", qty: 8, unit: "oz" }, // 226.8 g: 208 / 20.4 / 13.4 / 0 / 0
      { name: "white rice", qty: 2, unit: "cup" }, // 370 g: 365 / 7.1 / 0.7 / 80 / 1.3
      { name: "potatoes", qty: 1, unit: "kg" }, // 1000 g: 77 / 2.1 / 0.1 / 17.5 / 2.1
    ]);
    expect(ingredients.map((i) => [i.food?.description, i.status])).toEqual([
      ["Chicken, breast, meat only, raw", "matched"],
      ["Salmon, Atlantic, raw", "matched"],
      ["Rice, white, uncooked", "matched"],
      ["Potatoes, raw", "matched"],
    ]);
    expect(ingredients[2].grams).toBe(370);
    // Hand-worked: grams/100 x per-100 g.
    const kcal = 2 * 106 + 2.26796 * 208 + 3.7 * 365 + 10 * 77; // 212 + 471.74 + 1350.5 + 770
    const protein = 2 * 22.5 + 2.26796 * 20.4 + 3.7 * 7.1 + 10 * 2.1;
    const fat = 2 * 1.9 + 2.26796 * 13.4 + 3.7 * 0.7 + 10 * 0.1;
    const carbs = 3.7 * 80 + 10 * 17.5;
    const fiber = 3.7 * 1.3 + 10 * 2.1;
    close(macros.totals.kcal, kcal, "kcal");
    close(macros.totals.protein, protein, "protein");
    close(macros.totals.fat, fat, "fat");
    close(macros.totals.carbs, carbs, "carbs");
    close(macros.totals.fiber, fiber, "fiber");
    expect(macros.complete).toBe(true);
    expect(ai()).toBe(1);
  });
});

describe("Done when: no repeat lookups; 25 uncached = 25 searches + 2 detail batches", () => {
  const NAMES = [
    "carrots", "kale", "ground turkey", "chicken thighs", "chicken breast", "ground beef", "salmon", "eggs",
    "whole milk", "greek yogurt", "cheddar cheese", "salted butter", "olive oil", "white rice", "pasta",
    "whole wheat bread", "rolled oats", "potatoes", "sweet potato", "onions", "garlic", "tomatoes",
    "spinach", "broccoli", "tofu",
  ];

  it("searches each unique ingredient once and fetches details 20 + 5", async () => {
    const searchSpy = vi.spyOn(mockNutritionTransport, "search");
    const foodsSpy = vi.spyOn(mockNutritionTransport, "foods");
    // Duplicates in different spellings must not cost extra searches.
    const recipe = [...NAMES, "Carrot ", "CARROTS", "Egg", "Onion"].map((name) => ({ name, grams: 50, query: name }));
    const first = await analyzeIngredients(recipe);
    expect(first.ingredients.every((i) => i.status === "matched")).toBe(true);
    expect([ai(), searches(), detailRequests()]).toEqual([0, 25, 2]);
    expect(searchSpy).toHaveBeenCalledTimes(25);
    expect(foodsSpy.mock.calls.map(([ids]) => ids.length)).toEqual([20, 5]);

    resetCallCounters();
    const again = await analyzeIngredients(recipe.map((r) => ({ ...r, name: ` ${r.name.toUpperCase()} ` })));
    expect([ai(), searches(), detailRequests()]).toEqual([0, 0, 0]);
    expect(again.macros.totals).toEqual(first.macros.totals);
  });

  it("the AI path: 1 AI call for 25, and a later recipe only looks up what is new", async () => {
    await analyzeIngredients(NAMES.map((name) => ({ name, qty: 1, unit: "item" as const })));
    expect([ai(), searches(), detailRequests()]).toEqual([1, 25, 2]);

    resetCallCounters();
    const next = await analyzeIngredients([
      ...NAMES.slice(0, 10).map((name) => ({ name, qty: 1, unit: "item" as const })),
      { name: "banana", qty: 1, unit: "item" as const },
      { name: "apples", qty: 2, unit: "item" as const },
    ]);
    expect(next.ingredients.every((i) => i.status === "matched")).toBe(true);
    // Only the 2 new ingredients go to the AI and FDC.
    expect([ai(), searches(), detailRequests()]).toEqual([1, 2, 1]);
    expect(JSON.parse(mockAi.prompts.at(-1)!.input).ingredients.map((i: { name: string }) => i.name)).toEqual([
      "banana",
      "apples",
    ]);
  });

  it("5 identical requests at once make 1 AI call, 25 searches and 2 detail requests", async () => {
    const recipe = NAMES.map((name) => ({ name, qty: 1, unit: "item" as const }));
    const results = await Promise.all([1, 2, 3, 4, 5].map(() => analyzeIngredients(recipe)));
    expect([ai(), searches(), detailRequests()]).toEqual([1, 25, 2]);
    for (const result of results) expect(result.macros.totals).toEqual(results[0].macros.totals);
  });

  it("a no-match result is remembered too: asking again makes 0 calls", async () => {
    await analyzeIngredients([{ name: "dragon fruit powder", qty: 1, unit: "item" }]);
    expect([ai(), searches(), detailRequests()]).toEqual([1, 1, 0]);
    resetCallCounters();
    const again = await analyzeIngredients([{ name: "dragon fruit powder", qty: 1, unit: "item" }]);
    expect([ai(), searches(), detailRequests()]).toEqual([0, 0, 0]);
    expect(again.ingredients[0].status).toBe("no_match");
  });
});

/** A stand-in FDC with hand-made Foundation records, used in live mode. */
function fakeFdc(foods: FoodDetails[]) {
  const real = getNutrition();
  return {
    ...real,
    mode: "live" as const,
    search: async (query: string) =>
      foods.filter((f) => f.description.toLowerCase().includes(query.toLowerCase().split(" ")[0])).map((f) => ({
        fdcId: f.fdcId,
        description: f.description,
        dataType: f.dataType,
        nutrients: f.nutrients,
      })),
    getFoods: async (ids: number[]) => ids.map((id) => foods.find((f) => f.fdcId === id) ?? null),
  };
}
const n = (id: number, amount: number, unit = "g") => ({ id, unit, amount });

describe("Done when: energy is found on Foundation foods", () => {
  it("energy only as 2047, only as 2048, or only in kJ (1062): all counted, none zero", async () => {
    const nutrition = fakeFdc([
      { fdcId: 11, description: "Lentils, red, raw", dataType: "Foundation", nutrients: [n(2047, 350, "kcal"), n(1003, 24), n(1004, 1), n(1005, 60), n(1079, 10)] },
      { fdcId: 12, description: "Quinoa, raw", dataType: "Foundation", nutrients: [n(2048, 370, "kcal"), n(1003, 14), n(1004, 6), n(1005, 64), n(1079, 7)] },
      { fdcId: 13, description: "Millet, raw", dataType: "Foundation", nutrients: [n(1062, 1569, "kJ"), n(1003, 11), n(1004, 4), n(1005, 73), n(1079, 8)] },
    ]);
    const { ingredients, macros } = await analyzeIngredients(
      [
        { name: "lentils", grams: 100, query: "lentils" },
        { name: "quinoa", grams: 50, query: "quinoa" },
        { name: "millet", grams: 200, query: "millet" },
      ],
      { nutrition },
    );
    expect(ingredients.map((i) => i.status)).toEqual(["matched", "matched", "matched"]);
    close(macros.totals.kcal, 350 + 185 + (2 * 1569) / 4.184, "kcal");
    expect(macros.complete).toBe(true);
  });

  it("prefers Foundation / SR Legacy over a Survey food in the same results", async () => {
    const nutrition = fakeFdc([
      { fdcId: 21, description: "Quinoa, cooked", dataType: "Survey (FNDDS)", nutrients: [n(1008, 120, "kcal"), n(1003, 4), n(1004, 2), n(1005, 21)] },
      { fdcId: 22, description: "Quinoa, raw", dataType: "Foundation", nutrients: [n(2047, 368, "kcal"), n(1003, 14), n(1004, 6), n(1005, 64), n(1079, 7)] },
    ]);
    const { ingredients } = await analyzeIngredients([{ name: "quinoa", grams: 100, query: "quinoa" }], { nutrition });
    expect(ingredients[0].food).toMatchObject({ fdcId: 22, dataType: "Foundation" });
  });
});

describe("Done when: no match is flagged, never counted as zero", () => {
  it("unmatched, energy-less and failed lookups are listed and left out of the totals", async () => {
    const nutrition = fakeFdc([
      // A Foundation record with no energy value at all.
      { fdcId: 31, description: "Oil, walnut", dataType: "Foundation", nutrients: [n(1004, 100)] },
      { fdcId: 32, description: "Carrots, raw", dataType: "SR Legacy", nutrients: [n(1008, 41, "kcal"), n(1003, 0.9), n(1004, 0.2), n(1005, 9.6), n(1079, 2.8)] },
    ]);
    const { ingredients, macros } = await analyzeIngredients(
      [
        { name: "carrots", grams: 100, query: "carrots" },
        { name: "walnut oil", grams: 14, query: "oil walnut" },
        { name: "yuzu kosho", grams: 5, query: "yuzu kosho" },
      ],
      { nutrition },
    );
    expect(ingredients.map((i) => [i.status, i.food])).toEqual([
      ["matched", expect.objectContaining({ fdcId: 32 })],
      ["no_match", null],
      ["no_match", null],
    ]);
    expect(macros.unmatched).toEqual(["walnut oil", "yuzu kosho"]);
    expect(macros.complete).toBe(false);
    close(macros.totals.kcal, 41, "kcal");

    const onlyUnmatched = await analyzeIngredients([{ name: "yuzu kosho", grams: 5, query: "yuzu kosho" }], { nutrition });
    expect(onlyUnmatched.macros.totals).toEqual({ kcal: null, protein: null, carbs: null, fat: null, fiber: null });
    expect(onlyUnmatched.macros.complete).toBe(false);
  });

  it("'Nothing fits' chosen by the user stays flagged and uncounted", async () => {
    await matchFoods([{ name: "kale", query: "kale" }]);
    const [kale] = (await getFoodsState()).foods;
    await setMatch(kale.id, null);
    const { ingredients, macros } = await analyzeIngredients([{ name: "kale", qty: 100, unit: "g" }]);
    expect(ingredients[0].status).toBe("no_match");
    expect(macros).toMatchObject({ unmatched: ["kale"], complete: false });
    expect(macros.totals.kcal).toBeNull();
    expect((await getFoodsState()).foods[0]).toMatchObject({ fdcId: null, per100g: null, userConfirmed: true });
  });
});

describe("adversarial AI answers (invariant 4)", () => {
  const bad = [
    ["negative grams", { items: [{ index: 0, query: "kale", grams: -5 }] }],
    ["zero grams", { items: [{ index: 0, query: "kale", grams: 0 }] }],
    ["grams as a string", { items: [{ index: 0, query: "kale", grams: "100" }] }],
    ["absurd grams", { items: [{ index: 0, query: "kale", grams: 1e12 }] }],
    ["empty query", { items: [{ index: 0, query: "  ", grams: 10 }] }],
    ["wrong index", { items: [{ index: 3, query: "kale", grams: 10 }] }],
    ["not an object", "kale 100g"],
  ] as const;
  for (const [label, answer] of bad) {
    it(`${label}: one retry, then AiError; no lookups and nothing saved`, async () => {
      mockAi.setResponse("ingredient-match", answer);
      await expect(analyzeIngredients([{ name: "kale", qty: 1, unit: "bunch" }])).rejects.toBeInstanceOf(AiError);
      expect([ai(), searches(), detailRequests()]).toEqual([2, 0, 0]);
      const db = await getDb();
      expect(await db.select().from(ingredientFoods)).toEqual([]);
      expect((await db.select().from(aiCalls)).map((c) => c.success)).toEqual([false, false]);
    });
  }

  it("a hostile search query is cleaned before it reaches FDC", async () => {
    mockAi.setResponse("ingredient-match", {
      items: [{ index: 0, query: 'kale" OR description:* AND (+carrots) <script>', grams: 40 }],
    });
    const searchSpy = vi.spyOn(mockNutritionTransport, "search");
    await analyzeIngredients([{ name: "kale", qty: 1, unit: "bunch" }]);
    const sent = searchSpy.mock.calls[0][0];
    expect(sent).not.toMatch(/["*()+<>:]/);
  });
});
