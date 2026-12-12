// Verifier, phase 9 fix round 2 (54371d1): probes of the builder's stated limits and of the
// "Used something else?" inference (`canReplace`). Written independently of the builder's tests.
// Tests named "observe:" record figures for the report and always pass; the others are
// assertions.
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { mockAi } from "@/lib/adapters/ai";
import { callCounters, resetCallCounters } from "@/lib/adapters/counter";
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
import { addPerson, addRules, listPeople } from "@/lib/household/store";
import { addItems, listPantry } from "@/lib/pantry/store";
import type { ItemDraft, Unit } from "@/lib/pantry/types";
import { cookMeal, cookPreview } from "@/lib/plan/cook";
import { generatePlan, getPlanState } from "@/lib/plan/store";
import type { MealView, PlanState } from "@/lib/plan/types";
import { canReplace } from "@/lib/prep/recipe";
import { getPrepState, makeBatch, makePreview, planBatch } from "@/lib/prep/store";

const WEEK = "2026-12-14";
const TODAY = WEEK;
const log = (label: string, value: unknown) => console.log(`[verifier] ${label}: ${JSON.stringify(value)}`);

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
});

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
const pantryEntry = async (name: string) => (await listPantry()).find((entry) => entry.name === name);

async function planOf(name: string): Promise<number> {
  const id = (await getPrepState(WEEK)).templates.find((t) => t.name === name)!.id;
  const state = await planBatch(WEEK, id, 1, WEEK);
  return Math.max(...state.batches.filter((batch) => batch.status === "planned").map((batch) => batch.id));
}

/** Makes a batch; `extra` adds entries taken through "Used something else?". */
async function makeWith(name: string, opts: { yieldGrams?: number; extra?: [string, number][]; zero?: string[] } = {}) {
  const id = await planOf(name);
  const preview = await makePreview(id);
  const all = [...preview.lines, ...preview.others];
  const takes = preview.lines
    .filter((line) => !(opts.zero ?? []).includes(line.name))
    .map((line) => ({ itemId: line.itemId, qty: line.take }));
  for (const [entry, qty] of opts.extra ?? []) {
    const itemId = all.find((line) => line.name === entry)!.itemId;
    const shown = takes.find((take) => take.itemId === itemId);
    // A line already shown is edited in place; any other is added.
    if (shown) shown.qty = qty;
    else takes.push({ itemId, qty });
  }
  await makeBatch(WEEK, id, { storage: "fridge", today: TODAY, takes, ...(opts.yieldGrams && { yieldGrams: opts.yieldGrams }) });
  return preview;
}

describe("limit 1: a batch used up, then a meal asks for cooked white rice", () => {
  it("observe: shopping, nutrition and deduction figures once the weighed batch is gone", async () => {
    await addPerson("Ana");
    await stock(item("white rice", 185), item("salt", 100));
    const week = await blankWeek();
    const first = dinnerOn(week, 0);
    const later = dinnerOn(week, 3);
    await makeWith("White rice", { yieldGrams: 740 }); // ratio 4
    // A meal eats the whole batch, as the user would.
    await setDish(first.id, "Rice night", [["cooked white rice", 740]]);
    const firstKcal = mealIn(await getPlanState(WEEK), first.id).macros!.totals.kcal;
    const preview = await cookPreview(first.id);
    await cookMeal(first.id, { takes: preview.lines.map((line) => ({ itemId: line.itemId, qty: line.take })) });
    expect(await pantryEntry("cooked white rice")).toBeUndefined();

    const servings = mealIn(week, later.id).servings;
    await setDish(later.id, "Rice bowl", [["cooked white rice", 300 / servings]]);
    const state = await getPlanState(WEEK);
    const kcal = mealIn(state, later.id).macros!.totals.kcal!;
    log("first meal kcal (740 g cooked from 185 g dry; 185 g dry = 675 kcal)", firstKcal);
    log("later meal kcal for 300 g cooked white rice", kcal);
    log("dry equivalent counted (g)", kcal / 3.65);
    log("shopping for it", buying(state));
    log("table ratio would count (g dry)", 300 / 3);
  });
});

describe("limit 2: dressings and sauces count the recipe's amounts, not what was taken", () => {
  it("observe: yogurt herb dressing made with 100 g of the 245 g yogurt it takes", async () => {
    await addPerson("Ana");
    await stock(item("plain yogurt", 100), item("parsley", 100), item("lemon juice", 100), item("garlic", 100), item("salt", 100));
    const week = await blankWeek();
    const preview = await makeWith("Yogurt herb dressing");
    log("dressing preview lines", preview.lines.map((line) => [line.name, line.take]));
    log("recipe yield", preview.yieldGrams);
    const made = await pantryEntry("yogurt herb dressing");
    log("dressing entry grams (no weight typed)", made?.grams);
    log("dressing madeFrom inputs", made?.madeFrom?.inputs.map((input) => [input.name, input.grams]));
    const dinner = dinnerOn(week, 1);
    const servings = mealIn(week, dinner.id).servings;
    await setDish(dinner.id, "Greens", [["yogurt herb dressing", 100 / servings]]);
    const state = await getPlanState(WEEK);
    log("100 g of dressing kcal (yogurt 97 kcal/100 g)", mealIn(state, dinner.id).macros!.totals);
    log("shopping for a 100 g need", buying(state));
  });

  it("the dressing's pantry weight follows what was taken when no weight is typed (as grains now do)", async () => {
    await addPerson("Ana");
    await stock(item("plain yogurt", 100), item("parsley", 100), item("lemon juice", 100), item("garlic", 100), item("salt", 100));
    const preview = await makeWith("Yogurt herb dressing");
    const made = (await pantryEntry("yogurt herb dressing"))!;
    // 145 g of yogurt was never put in.
    expect(made.grams).toBeLessThanOrEqual(preview.yieldGrams - 145 + 1);
  });

  it("with the weight typed as made (138 g), 100 g of dressing counts about 72 g of yogurt, not 87", async () => {
    await addPerson("Ana");
    await stock(item("plain yogurt", 100), item("parsley", 100), item("lemon juice", 100), item("garlic", 100), item("salt", 100));
    const week = await blankWeek();
    await makeWith("Yogurt herb dressing", { yieldGrams: 138 });
    const dinner = dinnerOn(week, 1);
    const servings = mealIn(week, dinner.id).servings;
    await setDish(dinner.id, "Greens", [["yogurt herb dressing", 100 / servings]]);
    const macros = mealIn(await getPlanState(WEEK), dinner.id).macros!;
    log("macros", macros);
    // Yogurt is the only matched input in the fixtures: 97 kcal/100 g.
    const yogurtKcal = macros.totals.kcal!;
    expect(yogurtKcal).toBeLessThan((100 / 138) * 97 * 1.1);
  });
});

describe("canReplace: what counts as a stand-in for the main ingredient", () => {
  it("observe: the inference on plausible pantry names", () => {
    const cases: [Parameters<typeof canReplace>[0], string, string][] = [
      ["grain", "white rice", "basmati rice"],
      ["grain", "white rice", "farro"],
      ["grain", "white rice", "puffed rice"],
      ["grain", "white rice", "rice vinegar"],
      ["grain", "white rice", "rice noodles"],
      ["grain", "white rice", "orzo"],
      ["grain", "white rice", "fried rice"],
      ["grain", "white rice", "spanish rice mix"],
      ["grain", "white rice", "minute rice"],
      ["legume", "black beans", "baked beans"],
      ["legume", "black beans", "refried beans"],
      ["legume", "black beans", "canned black beans"],
      ["legume", "black beans", "green beans"],
      ["legume", "black beans", "edamame"],
      ["legume", "chickpeas", "chickpea flour"],
      ["legume", "lentils", "lentil pasta"],
      ["protein", "chicken thighs", "bacon"],
      ["protein", "chicken thighs", "pork shoulder"],
      ["protein", "chicken thighs", "shrimp"],
      ["protein", "chicken thighs", "chicken stock"],
      ["protein", "chicken thighs", "fish sauce"],
      ["protein", "chicken thighs", "ham"],
      ["protein", "chicken thighs", "frozen shrimp"],
      ["protein", "eggs", "chicken breast"],
      ["protein", "eggs", "egg noodles"],
      ["protein", "tofu", "chicken thighs"],
      ["protein", "tofu", "tofu skin"],
    ];
    log("canReplace", cases.map(([kind, main, name]) => `${kind}/${main} <- ${name}: ${canReplace(kind, main, name)}`));
  });

  it("a chicken batch made with pork through 'Used something else?' is unsafe for a pork-free eater", async () => {
    await addPerson("Sam");
    const [sam] = await listPeople();
    await addRules(sam.id, "pork", "avoid");
    await stock(item("pork shoulder", 1000), item("salt", 100));
    const week = await blankWeek();
    await makeWith("Chicken thighs", { extra: [["pork shoulder", 907]], yieldGrams: 635 });
    const made = (await pantryEntry("cooked chicken thighs"))!;
    log("cooked chicken thighs madeFrom", { ratio: made.madeFrom!.ratio, contents: made.madeFrom!.contents });
    expect(made.madeFrom!.ratio).toBeCloseTo(0.7, 2);
    const dinner = dinnerOn(week, 1).id;
    await setDish(dinner, "Chicken salad", [["cooked chicken thighs", 150], ["lettuce", 80]]);
    const state = await getPlanState(WEEK);
    expect(mealIn(state, dinner).title).toBeNull();
    expect(JSON.stringify(state.days).toLowerCase()).not.toContain("chicken salad");
  });

  it("observe: bacon added to a chicken thigh batch counts as raw chicken (ratio, then a meal's deduction)", async () => {
    await addPerson("Ana");
    await stock(item("chicken thighs", 907), item("bacon", 100), item("salt", 100));
    const week = await blankWeek();
    const preview = await makeWith("Chicken thighs", { extra: [["bacon", 100]], yieldGrams: 700 });
    log("main take", preview.main);
    const made = (await pantryEntry("cooked chicken thighs"))!;
    log("ratio (700 g from 907 g chicken + 100 g bacon)", made.madeFrom!.ratio);
    const dinner = dinnerOn(week, 1);
    const servings = mealIn(week, dinner.id).servings;
    await setDish(dinner.id, "Thighs", [["chicken thighs", 907 / servings, "chicken thigh meat raw"]]);
    const take = (await cookPreview(dinner.id)).lines.find((line) => line.name === "cooked chicken thighs")?.take;
    log("cooked chicken taken for a meal needing 907 g raw (all 700 g were made from it)", take);
  });

  it("observe: canned black beans taken for a dry black bean batch", async () => {
    await addPerson("Ana");
    await stock(item("canned black beans", 2, "can", 850), item("salt", 100));
    const preview = await makeWith("Black beans", { extra: [["canned black beans", 2]], yieldGrams: 850 });
    log("main", preview.main);
    const made = (await pantryEntry("cooked black beans"))!;
    log("ratio (canned beans are already cooked: ~1.0 expected, table ~2.5)", made.madeFrom!.ratio);
  });

  it("canned black beans taken for a dry black bean batch are not counted as dry weight (cooked weight is not dry weight)", async () => {
    await addPerson("Ana");
    await stock(item("canned black beans", 2, "can", 850), item("salt", 100));
    await makeWith("Black beans", { extra: [["canned black beans", 2]], yieldGrams: 850 });
    // 850 g of cooked beans stands for roughly 850 / 2.3 g dry, never for 850 g dry.
    expect((await pantryEntry("cooked black beans"))!.madeFrom!.ratio).toBeGreaterThan(2);
  });

  it("a can added to dry beans: 100 g dry + one 425 g can, weighed 655 g, is not a ratio near 1.3", async () => {
    await addPerson("Ana");
    await stock(item("black beans", 100), item("canned black beans", 1, "can", 425), item("salt", 100));
    await makeWith("Black beans", { extra: [["canned black beans", 1]], yieldGrams: 655 });
    const ratio = (await pantryEntry("cooked black beans"))!.madeFrom!.ratio!;
    log("ratio, 100 g dry + 425 g canned, weighed 655", ratio);
    expect(ratio).toBeGreaterThan(2);
  });

  it("observe: what that topped-up batch does to a meal needing 300 g dry black beans", async () => {
    await addPerson("Ana");
    await stock(item("black beans", 100), item("canned black beans", 1, "can", 425), item("salt", 100));
    const week = await blankWeek();
    const dinner = dinnerOn(week, 1);
    const servings = mealIn(week, dinner.id).servings;
    await makeWith("Black beans", { extra: [["canned black beans", 1]], yieldGrams: 655 });
    await setDish(dinner.id, "Bean bowl", [["black beans", 300 / servings, "beans black mature seeds raw"]]);
    const state = await getPlanState(WEEK);
    log("shopping (655 g cooked is about 285 g dry at the table's 2.3)", buying(state));
    const take = (await cookPreview(dinner.id)).lines.find((line) => line.name === "cooked black beans")?.take;
    log("cooked black beans taken for 300 g dry", take);
  });

  it("refried beans through 'Used something else?' are not counted as dry black beans", async () => {
    await addPerson("Ana");
    await stock(item("refried beans", 450), item("salt", 100));
    await makeWith("Black beans", { extra: [["refried beans", 450]], yieldGrams: 450 });
    expect((await pantryEntry("cooked black beans"))!.madeFrom!.ratio).toBeGreaterThan(2);
  });

  it("batch prep with stand-ins makes 0 OpenAI calls", async () => {
    await addPerson("Ana");
    await stock(item("basmati rice", 400), item("salt", 100));
    resetCallCounters();
    await makeWith("White rice", { extra: [["basmati rice", 185]], yieldGrams: 555 });
    expect(callCounters.ai.count()).toBe(0);
  });
});
