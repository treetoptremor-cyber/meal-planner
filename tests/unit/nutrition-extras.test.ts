// Micronutrients, USDA portion sizes and logging by barcode.
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { callCounters, resetCallCounters } from "@/lib/adapters/counter";
import { liveNutritionTransport } from "@/lib/adapters/nutrition/live";
import { getDb } from "@/lib/db";
import { apiCache, ingredientFoods, intakeLogs, people } from "@/lib/db/schema";
import { addPerson, listPeople } from "@/lib/household/store";
import { findProduct, logProduct } from "@/lib/intake/barcode";
import { expandUpcE, gtinVariants, readGtin } from "@/lib/intake/gtin";
import { getDiary, setServings } from "@/lib/intake/store";
import { matchFoods } from "@/lib/nutrition/engine";
import { computeMacros, lineFor } from "@/lib/nutrition/macros";
import { microTotals } from "@/lib/nutrition/micros";
import { portionGrams } from "@/lib/nutrition/portions";
import { fillFoodDetails, getFoodsState, setMatch } from "@/lib/nutrition/store";

const DAY = "2026-12-16";
const BAR = "036000291452";

beforeEach(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  const db = await getDb();
  for (const table of [intakeLogs, apiCache, ingredientFoods, people]) await db.delete(table);
  resetCallCounters();
});

const respondWith = (body: unknown) => vi.stubGlobal("fetch", async () => Response.json(body));

describe("what the live transport keeps", () => {
  const details = async (food: object) => {
    respondWith([{ fdcId: 1, description: "Food", dataType: "x", ...food }]);
    return (await liveNutritionTransport("test-value").foods([1]))[0]!;
  };

  it("keeps micronutrients with their names", async () => {
    const food = await details({
      foodNutrients: [{ nutrient: { id: 1093, name: "Sodium, Na", unitName: "MG" }, amount: 69 }],
    });
    expect(food.nutrients).toEqual([{ id: 1093, name: "Sodium, Na", unit: "mg", amount: 69 }]);
  });

  it("reads portions as each dataset writes them", async () => {
    const food = await details({
      foodPortions: [
        { amount: 1, gramWeight: 128, modifier: "cup, chopped", measureUnit: { name: "undetermined" } },
        { amount: 2, gramWeight: 32, measureUnit: { name: "tablespoon" } },
        { gramWeight: 50, modifier: "60001", portionDescription: "1 large" },
        { gramWeight: 90, portionDescription: "Quantity not specified" },
        { amount: 1, modifier: "cup" },
      ],
    });
    expect(food.portions).toEqual([
      { label: "1 cup, chopped", grams: 128 },
      { label: "2 tablespoon", grams: 32 },
      { label: "1 large", grams: 50 },
    ]);
  });

  it("puts a label's serving first, but not one in an unknown unit", async () => {
    expect((await details({ servingSize: 40, servingSizeUnit: "GRM", householdServingFullText: "1 bar" })).portions).toEqual([
      { label: "1 bar", grams: 40 },
    ]);
    expect((await details({ servingSize: 1, servingSizeUnit: "IU" })).portions).toEqual([]);
  });
});

describe("portion weights", () => {
  const carrots = [
    { label: "1 cup, chopped", grams: 128 },
    { label: "1 cup, grated", grams: 110 },
    { label: "1 medium", grams: 61 },
    { label: "1 large", grams: 80 },
  ];

  it("picks between measures of the same unit using the estimate", () => {
    expect(portionGrams(1, "cup", carrots, 108)).toBe(110);
    expect(portionGrams(1, "cup", carrots, 135)).toBe(128);
    expect(portionGrams(2, "item", carrots, 150)).toBe(160);
  });

  it("converts between volume units", () => {
    expect(portionGrams(8, "tbsp", [{ label: "1 cup", grams: 240 }], null)).toBeCloseTo(120, 0);
    expect(portionGrams(1, "cup", [{ label: "2 tablespoons", grams: 30 }], null)).toBeCloseTo(240, 0);
  });

  it("says nothing when no measure fits, or when they disagree and there is no estimate", () => {
    expect(portionGrams(1, "can", carrots, 400)).toBeNull();
    expect(portionGrams(1, "item", carrots, null)).toBeNull();
    expect(portionGrams(null, "cup", carrots, 100)).toBeNull();
    expect(portionGrams(1, "cup", [], 100)).toBeNull();
  });

  it("replaces a guessed weight but never a typed one", () => {
    const food = { nutrients: { kcal: 41, protein: 1, carbs: 10, fat: 0, fiber: 3 }, portions: carrots };
    const item = { name: "carrots", qty: 1, unit: "cup" as const, grams: 150 };
    expect(lineFor(item, food).grams).toBe(128);
    expect(lineFor({ ...item, weighed: true }, food).grams).toBe(150);
    expect(lineFor(item, null).grams).toBe(150);
    expect(computeMacros([lineFor(item, food)]).totals.kcal).toBeCloseTo(52.48, 2);
  });
});

describe("micronutrient totals", () => {
  const sodium = (amount: number) => [{ id: 1093, unit: "mg", amount }];

  it("adds up by weight", () => {
    expect(microTotals([{ grams: 200, nutrients: sodium(69) }, { grams: 50, nutrients: sodium(100) }])).toEqual([
      { label: "Sodium", unit: "mg", amount: 188, partial: false },
    ]);
  });

  it("marks a total partial when a food has no value, and leaves out what nothing has", () => {
    expect(microTotals([{ grams: 100, nutrients: sodium(69) }, { grams: 100, nutrients: null }])).toEqual([
      { label: "Sodium", unit: "mg", amount: 69, partial: true },
    ]);
    expect(microTotals([{ grams: 100, nutrients: [] }])).toEqual([]);
    expect(microTotals([{ grams: 100, nutrients: sodium(69) }], true)[0].partial).toBe(true);
  });
});

describe("foods matched before micronutrients were kept", () => {
  it("fills them in without touching the match, then has nothing left to fetch", async () => {
    await matchFoods([{ name: "carrots", query: "carrots raw" }]);
    const db = await getDb();
    const [row] = await db.select().from(ingredientFoods);
    await setMatch(row.id, row.fdcId);
    await db.update(ingredientFoods).set({ allNutrients: null, portions: null });
    expect((await getFoodsState()).detailsToFetch).toBe(1);

    await fillFoodDetails();
    const state = await getFoodsState();
    expect(state.detailsToFetch).toBe(0);
    expect(state.foods[0]).toMatchObject({ description: "Carrots, raw", userConfirmed: true });
    expect(state.foods[0].portions).toContainEqual({ label: "1 cup, chopped", grams: 128 });
    expect(state.foods[0].allNutrients?.some((nutrient) => nutrient.id === 1093)).toBe(true);

    resetCallCounters();
    await fillFoodDetails();
    expect(callCounters.nutrition.count()).toBe(0);
  });
});

describe("barcode numbers", () => {
  it("accepts valid check digits only", () => {
    expect(readGtin("0 36000 29145 2")).toBe(BAR);
    expect(readGtin("4006381333931")).toBe("4006381333931");
    expect(readGtin("036000291453")).toBeNull();
    expect(readGtin("12345")).toBeNull();
    expect(readGtin("chocolate")).toBeNull();
  });

  it("expands UPC-E to UPC-A", () => {
    expect(expandUpcE("04252614")).toBe("042100005264");
  });

  it("tries the number with each usual amount of zero padding", () => {
    expect(gtinVariants(BAR)).toEqual([BAR, "0036000291452", "00036000291452"]);
  });
});

describe("logging by barcode", () => {
  const person = async () => {
    await addPerson("Ana");
    return (await listPeople())[0].id;
  };

  it("finds the product, with its serving size", async () => {
    expect(await findProduct(BAR)).toMatchObject({
      title: "Example oat bar (Sample Foods)",
      per100g: { kcal: 400 },
      portions: [{ label: "1 bar", grams: 40 }],
    });
  });

  it("refuses a bad number without a call, and says when a product isn't listed", async () => {
    await expect(findProduct("123")).rejects.toThrow("doesn't look like a barcode");
    expect(callCounters.nutrition.count()).toBe(0);
    await expect(findProduct("4006381333931")).rejects.toThrow("isn't in the USDA database");
  });

  it("reports a lookup failure as that, not as an unknown product", async () => {
    vi.stubEnv("MOCK_EXTERNAL", "0");
    vi.stubEnv("FDC_API_KEY", "test-value");
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", async () => new Response("", { status: 500 }));
    await expect(findProduct(BAR)).rejects.toThrow("Couldn't reach FoodData Central");
  });

  it("adds it to the diary with macros and micronutrients, which follow the servings", async () => {
    const id = await person();
    const diary = await logProduct({ person: id, date: DAY, code: BAR, grams: 80 });
    expect(diary.entries).toMatchObject([
      { source: "scan", title: "Example oat bar (Sample Foods)", isEstimate: false, totals: { kcal: 320, protein: 8 } },
    ]);
    expect(diary.micros).toEqual([{ label: "Sodium", unit: "mg", amount: 200, partial: false }]);
    const half = await setServings(diary.entries[0].id, 0.5);
    expect(half.day.totals.kcal).toBe(160);
    expect(half.micros[0].amount).toBe(100);
  });

  it("logs the same product twice against one food, and keeps the user's correction", async () => {
    const id = await person();
    await logProduct({ person: id, date: DAY, code: BAR, grams: 40 });
    const db = await getDb();
    const [row] = await db.select().from(ingredientFoods);
    await db
      .update(ingredientFoods)
      .set({ nutrients: { kcal: 500, protein: 10, carbs: 60, fat: 15, fiber: 7.5 } })
      .where(eq(ingredientFoods.id, row.id));
    const diary = await logProduct({ person: id, date: DAY, code: BAR, grams: 40 });
    expect(await db.select().from(ingredientFoods)).toHaveLength(1);
    expect(diary.entries).toHaveLength(2);
    expect((await getDiary(DAY, id)).day.totals.kcal).toBe(400);
  });
});
