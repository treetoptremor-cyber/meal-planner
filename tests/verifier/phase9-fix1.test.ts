// Verifier, phase 9 fix round 1 (b04c525): probes of how "Made it" decides what dry or raw
// weight a batch stands for. Written independently of the builder's tests.
//
// The README added in b04c525 says: "If you used more than the pantry had, change the amount to
// what you used." So a take left as suggested means the pantry's amount is what was used, and
// the pantry deduction the app records says the same. These tests hold the app to that.
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { mockAi } from "@/lib/adapters/ai";
import { resetCallCounters } from "@/lib/adapters/counter";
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
import { cookPreview } from "@/lib/plan/cook";
import { generatePlan, getPlanState } from "@/lib/plan/store";
import type { MealView, PlanState } from "@/lib/plan/types";
import { getPrepState, makeBatch, makePreview, planBatch } from "@/lib/prep/store";

const WEEK = "2026-12-14";
const TODAY = WEEK;
// Fixture: 100 g dry white rice is 365 kcal. Stovetop white rice: 185 g dry makes 555 g (x3).
const KCAL_PER_G_DRY = 3.65;

beforeEach(async () => {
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
  resetCallCounters();
  await addPerson("Ana");
});

const item = (name: string, grams: number, unit: Unit = "g"): ItemDraft => ({
  name,
  category: "other",
  kind: "tracked",
  qty: grams,
  unit,
  grams,
  status: "in",
  useBy: null,
});
const stock = (...items: ItemDraft[]) => addItems(items, "manual");

type Line = [name: string, grams: number, query?: string];
async function setDish(id: number, title: string, lines: Line[]) {
  await (await getDb())
    .update(planMeals)
    .set({
      cardId: null,
      source: "ai",
      alternates: [],
      idea: {
        title,
        summary: "",
        cuisine: null,
        cookMinutes: 20,
        ingredients: lines.map(([name, grams, query]) => ({ name, qty: grams, unit: "g" as const, grams, query: query ?? name })),
        extra: [],
        partial: false,
        sourceUrl: null,
        sourceType: null,
      },
    })
    .where(eq(planMeals.id, id));
}
async function blankWeek(): Promise<PlanState> {
  const state = await generatePlan(WEEK);
  for (const meal of state.days.flatMap((day) => day.meals)) {
    if (meal.kind === "idea") await setDish(meal.id, "Nothing much", [["water", 240]]);
  }
  return getPlanState(WEEK);
}
const dinnerOn = (state: PlanState, day: number): MealView => state.days[day].meals.find((meal) => meal.slot === "dinner")!;
const mealIn = (state: PlanState, id: number) => state.days.flatMap((day) => day.meals).find((meal) => meal.id === id)!;
const buying = (state: PlanState) =>
  Object.fromEntries(state.shopping.filter((line) => !line.checked).map((line) => [line.name, [line.qty, line.unit]]));
const pantryEntry = async (name: string) => (await listPantry()).find((entry) => entry.name === name)!;

async function planRice(): Promise<number> {
  const state = await planBatch(WEEK, (await getPrepState(WEEK)).templates.find((t) => t.name === "White rice")!.id, 1, WEEK);
  return Math.max(...state.batches.filter((batch) => batch.status === "planned").map((batch) => batch.id));
}

/** Makes White rice with the takes exactly as the preview suggests them, as a user who just confirms. */
async function makeAsSuggested(yieldGrams?: number) {
  const id = await planRice();
  const preview = await makePreview(id);
  const takes = preview.lines.map((line) => ({ itemId: line.itemId, qty: line.take }));
  await makeBatch(WEEK, id, { storage: "fridge", today: TODAY, takes, ...(yieldGrams && { yieldGrams }) });
  return { preview, cooked: await pantryEntry("cooked white rice") };
}

describe("short pantry, take left as suggested (builder's judgment call)", () => {
  it("records the same dry weight that it deducted: 150 g taken, 505 g weighed is a ratio of 505/150", async () => {
    await stock(item("white rice", 150), item("salt", 100));
    const { preview, cooked } = await makeAsSuggested(505);
    expect(preview.lines.find((line) => line.name === "white rice")?.take).toBe(150);
    expect(await pantryEntry("white rice")).toBeUndefined(); // all 150 g was deducted
    expect(cooked.madeFrom!.ratio).toBeCloseTo(505 / 150, 3);
  });

  it("then a meal needing 185 g dry rice still lists the 35 g dry shortfall", async () => {
    await stock(item("white rice", 150), item("salt", 100));
    const week = await blankWeek();
    const dinner = dinnerOn(week, 1);
    const servings = mealIn(week, dinner.id).servings;
    await makeAsSuggested(505);
    await setDish(dinner.id, "Rice bowl", [["white rice", 185 / servings, "rice white raw"]]);
    const list = buying(await getPlanState(WEEK));
    expect(list).toHaveProperty("white rice");
  });

  it("then 505 g of that rice counts as 150 g dry for nutrition (about 548 kcal, not 675)", async () => {
    await stock(item("white rice", 150), item("salt", 100));
    const week = await blankWeek();
    const dinner = dinnerOn(week, 2).id;
    await makeAsSuggested(505);
    await setDish(dinner, "Cooked rice", [["cooked white rice", 505]]);
    const kcal = mealIn(await getPlanState(WEEK), dinner).macros!.totals.kcal!;
    expect(kcal).toBeCloseTo(150 * KCAL_PER_G_DRY, -1);
  });

  it("then cooking a meal that needs 150 g dry takes the whole 505 g batch", async () => {
    await stock(item("white rice", 150), item("salt", 100));
    const week = await blankWeek();
    const dinner = dinnerOn(week, 1);
    const servings = mealIn(week, dinner.id).servings;
    await makeAsSuggested(505);
    await setDish(dinner.id, "Rice bowl", [["white rice", 150 / servings, "rice white raw"]]);
    const takes = Object.fromEntries((await cookPreview(dinner.id)).lines.map((line) => [line.name, line.take]));
    expect(takes["cooked white rice"]).toBeCloseTo(505, 0);
  });

  it("with no weight typed, the result follows the 100 g taken (300 g), not the recipe's 555 g", async () => {
    await stock(item("white rice", 100), item("salt", 100));
    const { cooked } = await makeAsSuggested();
    expect(await pantryEntry("white rice")).toBeUndefined(); // 100 g deducted
    expect(cooked.grams).toBe(300);
  });
});

describe("main ingredient taken through 'Used something else?'", () => {
  it("300 g of basmati rice used for White rice, weighed at 900 g, has a ratio of 3", async () => {
    await stock(item("basmati rice", 1000), item("salt", 100));
    const id = await planRice();
    const preview = await makePreview(id);
    const basmati = [...preview.lines, ...preview.others].find((line) => line.name === "basmati rice")!;
    const takes = [
      ...preview.lines.filter((line) => line.itemId !== basmati.itemId).map((line) => ({ itemId: line.itemId, qty: line.take })),
      { itemId: basmati.itemId, qty: 300 },
    ];
    await makeBatch(WEEK, id, { storage: "fridge", today: TODAY, takes, yieldGrams: 900 });
    expect((await pantryEntry("basmati rice")).grams).toBe(700);
    expect((await pantryEntry("cooked white rice")).madeFrom!.ratio).toBeCloseTo(3, 3);
  });
});

describe("regression: a batch's own ratio applied to food it didn't make", () => {
  it("store-bought cooked white rice (300 g, ~100 g dry) is converted at the table's ratio, not a batch's", async () => {
    await stock(item("white rice", 185), item("salt", 100));
    const week = await blankWeek();
    const dinner = dinnerOn(week, 1);
    const servings = mealIn(week, dinner.id).servings;
    await makeAsSuggested(740); // 185 g dry came to 740 g: this batch's ratio is 4
    await stock(item("cooked white rice", 300)); // typed in by hand: not from batch prep
    // 185 g dry from the batch plus 100 g dry from the store-bought rice covers 285 g dry.
    await setDish(dinner.id, "Rice bowl", [["white rice", 285 / servings, "rice white raw"]]);
    expect(buying(await getPlanState(WEEK))).not.toHaveProperty("white rice");
  });
});

describe("controls (these pass, showing the harness is sound)", () => {
  it("enough rice in the pantry, weighed: the ratio is the weight over 185 g", async () => {
    await stock(item("white rice", 1000), item("salt", 100));
    const { cooked } = await makeAsSuggested(505);
    expect(cooked.madeFrom!.ratio).toBeCloseTo(505 / 185, 3);
  });

  it("a batch at the table's ratio plus store-bought cooked rice covers 285 g dry", async () => {
    await stock(item("white rice", 185), item("salt", 100));
    const week = await blankWeek();
    const dinner = dinnerOn(week, 1);
    const servings = mealIn(week, dinner.id).servings;
    await makeAsSuggested(555);
    await stock(item("cooked white rice", 300));
    await setDish(dinner.id, "Rice bowl", [["white rice", 285 / servings, "rice white raw"]]);
    expect(buying(await getPlanState(WEEK))).not.toHaveProperty("white rice");
  });
});
