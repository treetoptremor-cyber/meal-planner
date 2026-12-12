// Phase 9: the "Already cooked" switch on Made it. The code's guess from a name and unit only
// sets the starting position; the choice is what counts for the ratio, the weight the field
// starts from, pantry cover, shopping, cooking, nutrition and undo. Every case uses an item
// whose name fools the guess, flipped both ways.
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { mockAi } from "@/lib/adapters/ai";
import { getDb } from "@/lib/db";
import {
  aiCalls,
  apiCache,
  cookEvents,
  ingredientFoods,
  intakeLogs,
  libraryCards,
  pantryItems,
  people,
  planMeals,
  plans,
  prepBatches,
  prepRecipes,
  prepSeed,
  settings,
  shoppingItems,
} from "@/lib/db/schema";
import { addPerson } from "@/lib/household/store";
import { addItems, listPantry } from "@/lib/pantry/store";
import type { ItemDraft, Unit } from "@/lib/pantry/types";
import { cookMeal, cookPreview, undoCook } from "@/lib/plan/cook";
import { formOf } from "@/lib/plan/foods";
import { generatePlan, getPlanState } from "@/lib/plan/store";
import type { PlanState } from "@/lib/plan/types";
import { getPrepState, makeBatch, makePreview, planBatch, undoBatch } from "@/lib/prep/store";
import { dryEach, takenOfMain, usualYield } from "@/lib/prep/used";
import { makeBody } from "@/lib/prep/validation";

const WEEK = "2026-12-14";
const TODAY = WEEK;

async function reset() {
  mockAi.reset();
  const db = await getDb();
  for (const table of [
    cookEvents,
    intakeLogs,
    shoppingItems,
    planMeals,
    plans,
    apiCache,
    aiCalls,
    ingredientFoods,
    libraryCards,
    pantryItems,
    prepBatches,
    prepRecipes,
    prepSeed,
    people,
    settings,
  ]) {
    await db.delete(table);
  }
}
beforeEach(reset);

// "Mom's black beans" is cooked leftovers whose name says nothing, so the guess is dry.
// "microwave-safe lentils" are a bag of dry lentils whose name sounds ready to eat.
const COOKED_LOOKING_DRY = "Mom's black beans";
const DRY_LOOKING_COOKED = "microwave-safe lentils";

const item = (name: string, qty: number, unit: Unit = "g", grams: number | null = qty): ItemDraft => ({
  name,
  category: "other",
  kind: "tracked",
  qty,
  unit,
  grams,
  status: "in",
  useBy: null,
});
const pantryEntry = async (name: string) => (await listPantry()).find((entry) => entry.name === name)!;
const buying = (state: PlanState) =>
  Object.fromEntries(state.shopping.filter((line) => !line.checked).map((line) => [line.name, line.qty]));

async function planOf(name: string): Promise<number> {
  const id = (await getPrepState(WEEK)).templates.find((entry) => entry.name === name)!.id;
  const state = await planBatch(WEEK, id, 1, WEEK);
  return Math.max(...state.batches.filter((batch) => batch.status === "planned").map((batch) => batch.id));
}

/**
 * Makes a batch from one odd item (all of it taken, nothing else), with the switch set as
 * given (or left out), and returns the preview and what the pantry holds as a result.
 */
async function madeFrom(
  recipe: "Black beans" | "Lentils",
  entry: ItemDraft,
  cooked: boolean | undefined,
  yieldGrams?: number,
) {
  await reset();
  await addPerson("Ana");
  await addItems([entry, item("salt", 100)], "manual");
  const id = await planOf(recipe);
  const preview = await makePreview(id);
  const all = [...preview.lines, ...preview.others];
  const taken = all.find((line) => line.name === entry.name)!;
  const take = { itemId: taken.itemId, qty: entry.qty!, ...(cooked === undefined ? {} : { cooked }) };
  await makeBatch(WEEK, id, { storage: "fridge", today: TODAY, takes: [take], ...(yieldGrams && { yieldGrams }) });
  const output = (await listPantry()).find((one) => one.source === "prep")!;
  return { id, preview, output, from: output.madeFrom! };
}

describe("the guess only sets where the switch starts", () => {
  it("is fooled both ways by these names", () => {
    expect(formOf(COOKED_LOOKING_DRY)).toBe("dry");
    expect(formOf(DRY_LOOKING_COOKED)).toBe("dry");
  });

  it("shows the guess in the preview, with what one unit weighs and the ratio to flip with", async () => {
    await reset();
    await addPerson("Ana");
    await addItems([item(COOKED_LOOKING_DRY, 450), item(DRY_LOOKING_COOKED, 500), item("salt", 100)], "manual");
    const beans = (await makePreview(await planOf("Black beans"))).main!.items.find((one) => one.name === COOKED_LOOKING_DRY)!;
    expect(beans).toMatchObject({ ready: false, weightEach: 1, gramsEach: 1 });
    expect(beans.ratio).toBeCloseTo(2.3, 1);
    const lentils = (await makePreview(await planOf("Lentils"))).main!.items.find((one) => one.name === DRY_LOOKING_COOKED)!;
    expect(lentils).toMatchObject({ ready: true, weightEach: 1 });
    expect(lentils.gramsEach).toBeCloseTo(1 / lentils.ratio!, 5);
  });
});

describe("a name that fools the guess toward dry: cooked beans", () => {
  const beans = item(COOKED_LOOKING_DRY, 450);

  it("uses the guess when the switch is left out, and counts the weight as dry", async () => {
    const { from } = await madeFrom("Black beans", beans, undefined, 1035);
    expect(from.ratio).toBeCloseTo(1035 / 450, 5);
  });

  it("follows the switch set to cooked: the ratio, the stored amount, and the weight the field starts from", async () => {
    const guessed = await madeFrom("Black beans", beans, undefined, 1035);
    const flipped = await madeFrom("Black beans", beans, true, 1035);
    const table = flipped.preview.main!.items[0].ratio!;
    // 450 g of cooked beans stands for 450 / 2.3 g dry.
    expect(flipped.from.ratio).toBeCloseTo(1035 / (450 / table), 5);
    expect(flipped.from.ratio!).toBeGreaterThan(guessed.from.ratio! * 2);
    expect(flipped.from.inputs.find((input) => input.name === "black beans")!.grams).toBeCloseTo(450 / table, 3);

    // With no weight typed, the field starts from what that much dry food makes.
    const guessStart = (await madeFrom("Black beans", beans, undefined)).output.grams!;
    const flipStart = (await madeFrom("Black beans", beans, true)).output.grams!;
    expect(flipStart).toBeLessThan(guessStart / 2);
  });

  it("matches what the browser shows: usualYield and takenOfMain with the switch", async () => {
    const { preview } = await madeFrom("Black beans", beans, undefined);
    const main = preview.main!;
    const itemId = main.items[0].itemId;
    const dry = usualYield(main, [{ itemId, qty: 450, cooked: false }], preview.yieldGrams);
    const cooked = usualYield(main, [{ itemId, qty: 450, cooked: true }], preview.yieldGrams);
    expect(dry).toBeGreaterThan(cooked * 2);
    expect(usualYield(main, [{ itemId, qty: 450 }], preview.yieldGrams)).toBe(dry);
    expect(takenOfMain(main, [{ itemId, qty: 450, cooked: true }]).cooked).toEqual([COOKED_LOOKING_DRY]);
    expect(takenOfMain(main, [{ itemId, qty: 450, cooked: false }]).cooked).toEqual([]);
  });
});

describe("a name that fools the guess toward cooked: dry lentils", () => {
  const lentils = item(DRY_LOOKING_COOKED, 500);

  it("starts as cooked, and the switch set to dry counts the full weight", async () => {
    const guessed = await madeFrom("Lentils", lentils, undefined, 1100);
    const flipped = await madeFrom("Lentils", lentils, false, 1100);
    const table = guessed.preview.main!.items[0].ratio!;
    expect(guessed.from.ratio).toBeCloseTo(1100 / (500 / table), 5);
    expect(flipped.from.ratio).toBeCloseTo(1100 / 500, 5);
    expect(flipped.from.ratio!).toBeLessThan(guessed.from.ratio! / 2);
    const guessStart = (await madeFrom("Lentils", lentils, undefined)).output.grams!;
    const flipStart = (await madeFrom("Lentils", lentils, false)).output.grams!;
    expect(flipStart).toBeGreaterThan(guessStart * 2);
  });

  it("is never overridden by the name: a can flagged dry stays dry, and dried lentils flagged cooked stay cooked", async () => {
    const canned = await madeFrom("Lentils", item("canned lentils", 400), false, 900);
    expect(canned.from.ratio).toBeCloseTo(900 / 400, 5);
    const dried = await madeFrom("Lentils", item("dried lentils", 400, "jar", 400), true, 900);
    const table = dried.preview.main!.items[0].ratio!;
    expect(dried.from.ratio).toBeCloseTo(900 / (400 / table), 5);
  });
});

describe("what the switch changes afterwards", () => {
  const WANT_DRY = 100;

  /** A batch of beans made from the odd item, with 1035 g weighed, and one dinner that needs dry beans. */
  async function withBatch(cooked: boolean | undefined) {
    const made = await madeFrom("Black beans", item(COOKED_LOOKING_DRY, 450), cooked, 1035);
    const state = await generatePlan(WEEK);
    for (const meal of state.days.flatMap((day) => day.meals)) {
      if (meal.kind !== "idea") continue;
      await (await getDb())
        .update(planMeals)
        .set({
          cardId: null,
          source: "ai",
          alternates: [],
          idea: {
            title: "Nothing much",
            summary: "",
            cuisine: null,
            cookMinutes: 20,
            ingredients: [{ name: "water", qty: 1, unit: "cup", grams: 240, query: "water" }],
            extra: [],
            partial: false,
            sourceUrl: null,
            sourceType: null,
          },
        })
        .where(eq(planMeals.id, meal.id));
    }
    const week = await getPlanState(WEEK);
    const dinner = week.days[1].meals.find((meal) => meal.slot === "dinner")!;
    const perServing = (grams: number) => ({
      name: "black beans",
      qty: grams / dinner.servings,
      unit: "g" as const,
      grams: grams / dinner.servings,
      query: "black beans",
    });
    const setNeed = async (grams: number) =>
      (await getDb())
        .update(planMeals)
        .set({
          idea: {
            title: "Beans",
            summary: "",
            cuisine: null,
            cookMinutes: 20,
            ingredients: [perServing(grams)],
            extra: [],
            partial: false,
            sourceUrl: null,
            sourceType: null,
          },
        })
        .where(eq(planMeals.id, dinner.id));
    return { ...made, dinner: dinner.id, setNeed };
  }

  it("changes how much dry food the cooked batch covers, so the shopping list follows the switch", async () => {
    const guessed = await withBatch(undefined);
    await guessed.setNeed(300);
    // 1035 g at 2.3 covers 450 g dry.
    expect(buying(await getPlanState(WEEK))).toEqual({});

    const flipped = await withBatch(true);
    await flipped.setNeed(300);
    // 1035 g at the flipped ratio covers 450 / 2.3 g dry, so the rest is bought.
    const table = flipped.preview.main!.items[0].ratio!;
    const short = buying(await getPlanState(WEEK))["black beans"]!;
    // Rounded up to a whole 5 g.
    expect(short).toBeGreaterThanOrEqual(300 - 450 / table - 0.01);
    expect(short).toBeLessThan(300 - 450 / table + 5);
  });

  it("changes what cooking deducts", async () => {
    const guessed = await withBatch(undefined);
    await guessed.setNeed(WANT_DRY * 1);
    const take = async () => (await cookPreview(guessed.dinner)).lines.map((line) => [line.name, line.take] as const);
    const [[, guessTake]] = await take();
    expect(guessTake).toBeCloseTo(WANT_DRY * (1035 / 450), 0);

    const flipped = await withBatch(true);
    await flipped.setNeed(WANT_DRY);
    const [[name, flipTake]] = (await cookPreview(flipped.dinner)).lines.map((line) => [line.name, line.take] as const);
    expect(name).toBe("cooked black beans");
    expect(flipTake).toBeGreaterThan(guessTake * 2);
    await cookMeal(flipped.dinner);
    await undoCook(flipped.dinner);
    expect((await pantryEntry("cooked black beans")).grams).toBe(1035);
  });

  it("changes the nutrition counted for the cooked food", async () => {
    const kcal = async (cooked: boolean | undefined) => {
      const made = await withBatch(cooked);
      await (await getDb())
        .update(planMeals)
        .set({
          idea: {
            title: "Beans",
            summary: "",
            cuisine: null,
            cookMinutes: 20,
            ingredients: [{ name: "cooked black beans", qty: 500, unit: "g", grams: 500, query: "black beans" }],
            extra: [],
            partial: false,
            sourceUrl: null,
            sourceType: null,
          },
        })
        .where(eq(planMeals.id, made.dinner));
      const meal = (await getPlanState(WEEK)).days[1].meals.find((one) => one.id === made.dinner)!;
      return { kcal: meal.macros!.totals.kcal!, table: made.preview.main!.items[0].ratio! };
    };
    const guessed = await kcal(undefined);
    const flipped = await kcal(true);
    // The same cooked weight stands for 450 / table g of dry beans instead of 450 g's worth.
    expect(guessed.kcal / flipped.kcal).toBeCloseTo(flipped.table, 0);
  });

  it("is undone exactly, whichever way it was set, and can be made again the other way", async () => {
    await reset();
    await addPerson("Ana");
    await addItems([item(COOKED_LOOKING_DRY, 450), item("salt", 100)], "manual");
    const snapshot = async () =>
      (await listPantry()).map((entry) => [entry.name, entry.qty, entry.unit, entry.grams, entry.status]).sort();
    const before = await snapshot();
    const id = await planOf("Black beans");
    const preview = await makePreview(id);
    const itemId = preview.main!.items[0].itemId;
    const make = (cooked: boolean) =>
      makeBatch(WEEK, id, { storage: "fridge", today: TODAY, takes: [{ itemId, qty: 450, cooked }], yieldGrams: 1035 });
    await make(true);
    const first = (await pantryEntry("cooked black beans")).madeFrom!.ratio!;
    await undoBatch(WEEK, id);
    expect(await snapshot()).toEqual(before);
    await make(false);
    const second = (await pantryEntry("cooked black beans")).madeFrom!.ratio!;
    expect(first).toBeGreaterThan(second * 2);
    await undoBatch(WEEK, id);
    expect(await snapshot()).toEqual(before);
  });
});

describe("the switch through the API", () => {
  const takes = (cooked: unknown) => ({ storage: "fridge", today: TODAY, takes: [{ itemId: 1, qty: 1, ...(cooked === undefined ? {} : { cooked }) }] });

  it("is an optional boolean per taken item", () => {
    expect(makeBody.safeParse(takes(undefined)).success).toBe(true);
    expect(makeBody.safeParse(takes(true)).success).toBe(true);
    expect(makeBody.safeParse(takes(false)).success).toBe(true);
    expect(makeBody.safeParse(takes("yes")).success).toBe(false);
  });

  it("is refused for food that isn't taken as the main ingredient", async () => {
    await reset();
    await addPerson("Ana");
    await addItems([item("salt", 100), item("black beans", 100)], "manual");
    const id = await planOf("Black beans");
    const preview = await makePreview(id);
    const salt = [...preview.lines, ...preview.others].find((line) => line.name === "salt");
    const other = salt ?? preview.others[0];
    await expect(
      makeBatch(WEEK, id, { storage: "fridge", today: TODAY, takes: [{ itemId: other.itemId, qty: 1, cooked: true }] }),
    ).rejects.toThrow(/main ingredient/);
    expect(dryEach({ weightEach: 100, ratio: null }, true)).toBeNull();
  });
});
