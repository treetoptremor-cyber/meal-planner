import { beforeEach, describe, expect, it, vi } from "vitest";
import { AiError, mockAi } from "@/lib/adapters/ai";
import { callCounters, resetCallCounters } from "@/lib/adapters/counter";
import { getNutrition, type FoodDetails, type FoodSearchHit } from "@/lib/adapters/nutrition";
import { FOOD_FIXTURES } from "@/lib/adapters/nutrition/fixtures";
import { liveNutritionTransport } from "@/lib/adapters/nutrition/live";
import { Cache, TTL } from "@/lib/cache";
import { getDb } from "@/lib/db";
import { apiCache, ingredientFoods, pantryItems } from "@/lib/db/schema";
import { chooseFood, searchText } from "@/lib/nutrition/choose";
import { analyzeIngredients, matchFoods } from "@/lib/nutrition/engine";
import { computeMacros, per100gOf } from "@/lib/nutrition/macros";
import { getFoodsState, matchPantryFoods, searchCandidates, setMatch } from "@/lib/nutrition/store";
import { addItems } from "@/lib/pantry/store";

beforeEach(async () => {
  resetCallCounters();
  mockAi.reset();
  const db = await getDb();
  for (const table of [apiCache, ingredientFoods, pantryItems]) await db.delete(table);
});

const ai = () => callCounters.ai.count();
const searches = () => callCounters.nutrition.count("search");
const details = () => callCounters.nutrition.count("foods");

/** 25 names, each meaning a different fixture food. */
const TWENTY_FIVE = [
  "carrots", "kale", "ground turkey", "chicken thighs", "chicken breast", "ground beef", "salmon", "eggs",
  "whole milk", "greek yogurt", "cheddar cheese", "salted butter", "olive oil", "white rice", "pasta",
  "whole wheat bread", "all-purpose flour", "rolled oats", "potatoes", "sweet potato", "onions", "garlic",
  "tomatoes", "spinach", "broccoli",
];

const fixture = (description: string) => FOOD_FIXTURES.find((food) => food.description === description)!;

/** The expected sum, worked out from the fixture values directly. */
function expected(lines: [description: string, grams: number][]) {
  const IDS = { kcal: [1008, 2048], protein: [1003], carbs: [1005], fat: [1004], fiber: [1079] };
  return Object.fromEntries(
    Object.entries(IDS).map(([key, ids]) => [
      key,
      lines.reduce((sum, [description, grams]) => {
        const nutrient = fixture(description).nutrients.find((item) => ids.includes(item.id))!;
        return sum + (grams / 100) * nutrient.amount;
      }, 0),
    ]),
  );
}

const within1Percent = (actual: Record<string, number | null>, target: Record<string, number>) => {
  for (const [key, value] of Object.entries(target)) {
    expect(Math.abs(actual[key]! - value), key).toBeLessThanOrEqual(value * 0.01);
  }
};

describe("computed macros", () => {
  it("match the fixture FDC values", async () => {
    const { macros, ingredients } = await analyzeIngredients([
      { name: "ground turkey", qty: 1, unit: "lb" },
      { name: "Carrots", qty: 150, unit: "g" },
      { name: "olive oil", qty: 1, unit: "tbsp", grams: 13.5 },
      { name: "chicken breast", grams: 200 },
    ]);
    expect(ingredients.map((item) => item.food?.description)).toEqual([
      "Turkey, ground, raw",
      "Carrots, raw",
      "Olive oil",
      "Chicken, breast, meat only, raw",
    ]);
    within1Percent(
      macros.totals,
      expected([
        ["Turkey, ground, raw", 453.59237],
        ["Carrots, raw", 150],
        ["Olive oil", 13.5],
        ["Chicken, breast, meat only, raw", 200],
      ]),
    );
    expect(macros).toMatchObject({ complete: true, unmatched: [], unknownGrams: [], incomplete: [] });
  });

  it("finds energy on Foundation foods, which lack nutrient 1008", async () => {
    const { macros, ingredients } = await analyzeIngredients([{ name: "chicken breast", qty: 100, unit: "g" }]);
    expect(ingredients[0].food).toMatchObject({ dataType: "Foundation" });
    expect(fixture("Chicken, breast, meat only, raw").nutrients.map((item) => item.id)).not.toContain(1008);
    expect(macros.totals.kcal).toBeCloseTo(106, 5);
  });

  it("reads energy from whichever ID a food uses", () => {
    const energy = (id: number, amount: number, unit = "kcal") => per100gOf([{ id, unit, amount }]).kcal;
    expect(energy(1008, 50)).toBe(50);
    expect(energy(2047, 51)).toBe(51);
    expect(energy(2048, 52)).toBe(52);
    expect(energy(1062, 418.4, "kj")).toBeCloseTo(100, 5);
    expect(per100gOf([{ id: 2047, unit: "kcal", amount: 48 }, { id: 2048, unit: "kcal", amount: 45 }]).kcal).toBe(45);
    expect(per100gOf([]).kcal).toBeNull();
  });

  it("flags what it cannot count instead of adding zero", async () => {
    const { macros, ingredients } = await analyzeIngredients([
      { name: "carrots", qty: 100, unit: "g" },
      { name: "dragon fruit powder", grams: 50 },
      { name: "kale" },
    ]);
    expect(ingredients.map((item) => item.status)).toEqual(["matched", "no_match", "matched"]);
    expect(macros).toMatchObject({ unmatched: ["dragon fruit powder"], unknownGrams: ["kale"], complete: false });
    expect(macros.totals.kcal).toBeCloseTo(41, 5);

    const nothing = await analyzeIngredients([{ name: "dragon fruit powder", grams: 50 }]);
    expect(Object.values(nothing.macros.totals)).toEqual([null, null, null, null, null]);
  });

  it("marks a total as incomplete when a food has no value for a nutrient", () => {
    const result = computeMacros([
      { name: "a", grams: 100, per100g: { kcal: 10, protein: 1, carbs: 2, fat: 0, fiber: null } },
    ]);
    expect(result).toMatchObject({ incomplete: ["fiber"], complete: false });
    expect(result.totals).toEqual({ kcal: 10, protein: 1, carbs: 2, fat: 0, fiber: null });
  });
});

describe("calls and caching", () => {
  it("25 uncached ingredients: 1 AI call, 25 searches, 2 detail requests; a repeat makes none", async () => {
    const recipe = [...TWENTY_FIVE, "Carrot ", "Eggs"].map((name) => ({ name, qty: 1, unit: "item" as const }));
    const first = await analyzeIngredients(recipe);
    expect(first.ingredients.filter((item) => item.status !== "matched")).toEqual([]);
    expect(new Set(first.ingredients.map((item) => item.food!.fdcId)).size).toBe(25);
    expect([ai(), searches(), details()]).toEqual([1, 25, 2]);

    resetCallCounters();
    const again = await analyzeIngredients(recipe);
    expect(again).toEqual(first);
    expect([ai(), searches(), details()]).toEqual([0, 0, 0]);
  });

  it("makes no AI call when grams and searches are already known", async () => {
    await analyzeIngredients([{ name: "scallions", grams: 20, query: "onions raw" }]);
    expect([ai(), searches(), details()]).toEqual([0, 1, 1]);
    expect((await getFoodsState()).foods[0]).toMatchObject({ name: "scallions", description: "Onions, raw" });
  });

  it("asks the AI only about the ingredients that need it", async () => {
    await analyzeIngredients([
      { name: "kale", grams: 30, query: "kale raw" },
      { name: "eggs", qty: 2, unit: "item" },
    ]);
    expect(ai()).toBe(1);
    expect(JSON.parse(mockAi.prompts[0].input).ingredients).toEqual([{ index: 0, name: "eggs", qty: 2, unit: "item" }]);
  });

  it("shares one lookup between requests made at the same time", async () => {
    await Promise.all([1, 2, 3].map(() => matchFoods([{ name: "kale", query: "kale" }])));
    expect([searches(), details()]).toEqual([1, 1]);
  });

  it("looks a match up again after 180 days", async () => {
    let now = Date.now();
    const nutrition = getNutrition({ cache: new Cache(getDb, () => now) });
    const run = () => matchFoods([{ name: "kale", query: "kale" }], { nutrition, now: () => now });
    await run();
    now += TTL.fdc - 1000;
    await run();
    expect([searches(), details()]).toEqual([1, 1]);
    now += 2000;
    await run();
    expect([searches(), details()]).toEqual([2, 2]);
  });

  it("tries a new search where the last one found nothing", async () => {
    await matchFoods([{ name: "scallions", query: "scallions" }]);
    const { foods } = await matchFoods([{ name: "scallions", query: "onions raw" }]);
    expect(foods.get("scallion")?.description).toBe("Onions, raw");
    expect(searches()).toBe(2);
  });

  it("saves nothing for a failed lookup, so it is tried again", async () => {
    const real = getNutrition();
    const broken = { ...real, search: () => Promise.reject(new Error("down")) };
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const result = await analyzeIngredients([{ name: "kale", grams: 10 }], { nutrition: broken });
    expect(result.ingredients[0].status).toBe("lookup_failed");
    expect(result.macros.unmatched).toEqual(["kale"]);
    expect(await (await getDb()).select().from(ingredientFoods)).toEqual([]);

    const noDetails = { ...real, getFoods: () => Promise.reject(new Error("down")) };
    expect((await matchFoods([{ name: "kale", query: "kale" }], { nutrition: noDetails })).failed).toEqual(
      new Set(["kale"]),
    );
    expect((await matchFoods([{ name: "kale", query: "kale" }])).foods.get("kale")?.fdcId).not.toBeNull();
    quiet.mockRestore();
  });

  it("ignores example matches once real data is available", async () => {
    await matchFoods([{ name: "kale", query: "kale" }]);
    const [row] = await (await getDb()).select().from(ingredientFoods);
    await setMatch(row.id, row.fdcId);
    const real = getNutrition();
    const food: FoodDetails = {
      fdcId: 5,
      description: "Kale, raw",
      dataType: "Foundation",
      nutrients: [{ id: 2047, unit: "kcal", amount: 33 }],
    };
    const live = { ...real, mode: "live" as const, search: async () => [food], getFoods: async () => [food] };
    const { foods } = await matchFoods([{ name: "kale", query: "kale" }], { nutrition: live });
    expect(foods.get("kale")).toMatchObject({ fdcId: 5, source: "live", userConfirmed: false });
  });

  it("rejects an AI answer that skips an ingredient, after one retry", async () => {
    mockAi.setResponse("ingredient-match", { items: [{ index: 0, query: "kale", grams: 1 }] });
    await expect(analyzeIngredients([{ name: "kale" }, { name: "eggs" }])).rejects.toThrow(AiError);
    expect(ai()).toBe(2);
    expect(searches()).toBe(0);
  });
});

describe("choosing a food", () => {
  const hit = (description: string, dataType = "SR Legacy", kcal: number | null = 100): FoodSearchHit => ({
    fdcId: description.length,
    description,
    dataType,
    nutrients: [
      ...(kcal === null ? [] : [{ id: 1008, unit: "kcal", amount: kcal }]),
      { id: 1003, unit: "g", amount: 1 },
      { id: 1004, unit: "g", amount: 1 },
      { id: 1005, unit: "g", amount: 1 },
    ],
  });
  const chosen = (query: string, ...hits: FoodSearchHit[]) => chooseFood(query, hits)?.description ?? null;

  it("prefers Foundation and SR Legacy, then falls back to survey foods", () => {
    expect(chosen("hummus", hit("Hummus", "Survey (FNDDS)"), hit("Hummus, commercial", "Foundation"))).toBe(
      "Hummus, commercial",
    );
    expect(chosen("pad thai", hit("Pad Thai, meatless", "Survey (FNDDS)"))).toBe("Pad Thai, meatless");
  });

  it("passes over foods with no energy value and blends", () => {
    expect(
      chosen(
        "olive oil",
        hit("Oil, corn, peanut, and olive"),
        hit("Oil, olive, extra virgin", "Foundation", null),
        hit("Oil, olive, cooking"),
      ),
    ).toBe("Oil, olive, cooking");
  });

  it("takes the plain raw food over a processed or longer one", () => {
    expect(chosen("carrot", hit("Carrot, dehydrated"), hit("Carrot juice, canned"), hit("Carrots, raw"))).toBe(
      "Carrots, raw",
    );
    expect(chosen("rice white", hit("Rice flour, white"), hit("Rice, white, raw"))).toBe("Rice, white, raw");
  });

  it("matches nothing rather than something else", () => {
    expect(chosen("coconut milk", hit("Milk, whole"))).toBeNull();
    expect(chosen("olive oil", hit("Anchovies, canned in olive oil"))).toBeNull();
    expect(chosen("gochujang", hit("Apricots, raw"))).toBeNull();
    expect(chosen("constructor", hit("Apricots, raw"))).toBeNull();
  });

  it("finds every example food by its own description", async () => {
    const nutrition = getNutrition();
    // Packaged foods are found by their barcode, not by name.
    for (const food of FOOD_FIXTURES.filter((food) => food.dataType !== "Branded")) {
      const hits = await nutrition.search(searchText(food.description), { pageSize: 50 });
      expect(chooseFood(searchText(food.description), hits)?.description).toBe(food.description);
    }
  });

  it("sends FDC plain text only", () => {
    expect(searchText('  half-and-half (10%) / "cream" AND+ ')).toBe("half-and-half 10% cream AND");
    expect(searchText("x".repeat(500))).toHaveLength(100);
  });
});

describe("the live FDC search", () => {
  it("reads the nutrients listed with each result", async () => {
    vi.stubGlobal("fetch", async () =>
      Response.json({
        foods: [
          {
            fdcId: 7,
            description: "Fixture food",
            dataType: "SR Legacy",
            foodNutrients: [
              { nutrientId: 1008, unitName: "KCAL", value: 12 },
              { nutrientId: 1089, unitName: "MG", value: 3 },
            ],
          },
        ],
      }),
    );
    const [food] = await liveNutritionTransport("test-value").search("fixture", ["SR Legacy"], 5);
    expect(food.nutrients).toEqual([{ id: 1008, unit: "kcal", amount: 12 }]);
  });
});

describe("the Foods screen", () => {
  const item = (name: string) => ({
    name,
    category: "produce" as const,
    kind: "tracked" as const,
    qty: 1,
    unit: "item" as const,
    grams: null,
    status: "in" as const,
    useBy: null,
  });

  it("looks up the whole pantry with 1 AI call and lists unmatched foods first", async () => {
    await addItems([item("kale"), item("Carrots"), item("carrot"), item("cumin")], "manual");
    expect((await getFoodsState()).pantryToMatch).toBe(3);
    await matchPantryFoods();
    expect([ai(), searches(), details()]).toEqual([1, 3, 1]);
    const state = await getFoodsState();
    expect(state.pantryToMatch).toBe(0);
    expect(state.mock).toBe(true);
    expect(state.foods.map((food) => [food.name.toLowerCase(), food.fdcId !== null])).toEqual([
      ["cumin", false],
      [expect.stringMatching(/carrot/), true],
      ["kale", true],
    ]);
    resetCallCounters();
    await matchPantryFoods();
    expect([ai(), searches(), details()]).toEqual([0, 0, 0]);
  });

  it("keeps the user's correction through later matching and macros", async () => {
    await matchFoods([{ name: "kale", query: "kale" }]);
    const [kale] = (await getFoodsState()).foods;
    const candidates = await searchCandidates("spinach");
    expect(candidates[0].description).toBe("Spinach, raw");
    await setMatch(kale.id, candidates[0].fdcId, "spinach");

    const later = Date.now() + TTL.fdc * 2;
    const { foods } = await matchFoods([{ name: "kale", query: "kale" }], { now: () => later });
    expect(foods.get("kale")).toMatchObject({ description: "Spinach, raw", userConfirmed: true, query: "spinach" });
    const { macros } = await analyzeIngredients([{ name: "Kale", qty: 100, unit: "g" }]);
    expect(macros.totals.kcal).toBeCloseTo(23, 5);

    await setMatch(kale.id, null);
    const none = await analyzeIngredients([{ name: "kale", qty: 100, unit: "g" }]);
    expect(none.macros).toMatchObject({ unmatched: ["kale"], totals: { kcal: null } });
  });

  it("refuses foods and ingredients that don't exist", async () => {
    await matchFoods([{ name: "kale", query: "kale" }]);
    const [kale] = (await getFoodsState()).foods;
    await expect(setMatch(kale.id, 123)).rejects.toThrow("couldn't be found");
    await expect(setMatch(kale.id + 999, null)).rejects.toThrow("no longer listed");
    await expect(searchCandidates("()")).rejects.toThrow("name of a food");
    expect((await getFoodsState()).foods[0].description).toBe("Kale, raw");
  });
});
