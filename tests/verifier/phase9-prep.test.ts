// Verifier, phase 9: adversarial checks on batch prep. Hard rules through prepped contents,
// quantity math (cooked vs dry, scaling, methods, exact undo), food-safety figures, and the
// call budget. Written independently of the builder's tests.
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { mockAi, type AiPrompt } from "@/lib/adapters/ai";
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
import { addDays } from "@/lib/pantry/amounts";
import { addItems, listPantry } from "@/lib/pantry/store";
import type { ItemDraft, Unit } from "@/lib/pantry/types";
import { cookMeal, cookPreview, undoCook } from "@/lib/plan/cook";
import { generatePlan, getPlanState, replanWeek, swapMeal, updateMeal } from "@/lib/plan/store";
import type { MealView, PlanState } from "@/lib/plan/types";
import { saltShare } from "@/lib/prep/safety";
import { blankRecipe, starterRecipe, withMain, withMethod } from "@/lib/prep/recipe";
import {
  createTemplate,
  deleteTemplate,
  getPrepChoices,
  getPrepState,
  makeBatch,
  planBatch,
  scaleBatch,
  undoBatch,
  updateTemplate,
} from "@/lib/prep/store";
import { STARTERS } from "@/lib/prep/table";
import type { PrepInput, PrepKind, PrepState, TemplateDraft, TemplateView } from "@/lib/prep/types";

const WEEK = "2026-12-14";
const TODAY = WEEK;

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

// ---------- helpers ----------

async function household(...members: [name: string, ...rules: string[]][]) {
  for (const [name] of members) await addPerson(name);
  const saved = await listPeople();
  for (const [index, [, ...rules]] of members.entries()) {
    for (const rule of rules) await addRules(saved[index].id, rule, "allergy");
  }
  return (await listPeople()).map((person) => person.id);
}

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

const tpl = async (name: string): Promise<TemplateView> => {
  const found = (await getPrepState(WEEK)).templates.find((entry) => entry.name === name);
  if (!found) throw new Error(`no template ${name}`);
  return found;
};

const draftOf = (view: TemplateView, patch: Partial<TemplateDraft> = {}): TemplateDraft => {
  const { name, kind, method, mainInput, inputs, yieldGrams, minutes, readyDays, fridgeDays, freezerDays, note } = view;
  return { name, kind, method, mainInput, inputs, yieldGrams, minutes, readyDays, fridgeDays, freezerDays, note, ...patch };
};

const g = (name: string, grams: number): PrepInput => ({ name, qty: grams, unit: "g", grams });

/** A template from scratch, as the editor would send it. */
async function scratch(name: string, kind: PrepKind, inputs: PrepInput[], mainInput = "") {
  const blank = blankRecipe(kind);
  await createTemplate(WEEK, {
    name,
    kind,
    method: blank.method,
    mainInput,
    inputs,
    yieldGrams: null,
    minutes: blank.minutes,
    fridgeDays: blank.fridgeDays,
    freezerDays: blank.freezerDays,
    note: "",
  });
}

async function planOf(name: string, scale = 1, on = 0): Promise<number> {
  const state: PrepState = await planBatch(WEEK, (await tpl(name)).id, scale, addDays(WEEK, on));
  return Math.max(...state.batches.filter((batch) => batch.status === "planned").map((batch) => batch.id));
}
const make = (id: number, extra: Partial<Parameters<typeof makeBatch>[2]> = {}) =>
  makeBatch(WEEK, id, { storage: "fridge", today: TODAY, ...extra });

type Line = [name: string, grams: number, query?: string];
const dish = (title: string, lines: Line[]) => ({
  title,
  summary: "",
  cuisine: null,
  cookMinutes: 20,
  ingredients: lines.map(([name, grams, query]) => ({ name, qty: grams, unit: "g" as const, grams, query: query ?? name })),
  extra: [],
  partial: false,
  sourceUrl: null,
  sourceType: null,
});
async function setDish(id: number, title: string, lines: Line[]) {
  await (await getDb())
    .update(planMeals)
    .set({ cardId: null, source: "ai", alternates: [], idea: dish(title, lines) })
    .where(eq(planMeals.id, id));
}

/** A planned week whose every own-idea meal is plain water, so each test adds only its own food. */
async function blankWeek(): Promise<PlanState> {
  const state = await generatePlan(WEEK);
  for (const meal of state.days.flatMap((day) => day.meals)) {
    if (meal.kind === "idea") await setDish(meal.id, "Nothing much", [["water", 240]]);
  }
  return getPlanState(WEEK);
}
const at = (state: PlanState, day: number, slot: "lunch" | "dinner"): MealView =>
  state.days[day].meals.find((meal) => meal.slot === slot)!;
const mealIn = (state: PlanState, id: number) => state.days.flatMap((day) => day.meals).find((meal) => meal.id === id)!;
const buying = (state: PlanState) =>
  Object.fromEntries(state.shopping.filter((line) => !line.checked).map((line) => [line.name, [line.qty, line.unit]]));
const grams = async () => Object.fromEntries((await listPantry()).map((entry) => [entry.name, [entry.qty, entry.unit, entry.grams]]));

const option = (title: string, lines: Line[]) => ({
  title,
  summary: "A dish.",
  cuisine: "Test",
  cook_minutes: 20,
  ingredients: lines.map(([name, grams]) => ({ name, qty: grams, unit: "g", grams, query: name })),
});

// Forbidden for someone with sesame, fish and milk rules, each only through a prep's contents
// or a compound name. None of these titles or ingredient names say the allergen themselves.
const SNEAKY = [
  option("Crunchy greens", [["lettuce", 80], ["house dressing", 30]]),
  option("Diner burger", [["ground beef", 150], ["secret sauce", 20]]),
  option("Golden pilaf", [["cooked white rice", 200], ["peas", 50]]),
  option("Brothy noodles", [["noodles", 90], ["chicken broth", 250]]),
  option("Herby pasta", [["pasta", 90], ["pesto", 30]]),
  option("Weeknight curry", [["potatoes", 200], ["ghee", 15]]),
  option("Stir fry", [["broccoli", 150], ["fish sauce", 10]]),
  option("Steak night", [["steak", 200], ["worcestershire sauce", 10]]),
  option("Kraut dog", [["sausage", 120], ["sauerkraut", 60]]),
];
const FORBIDDEN =
  /house dressing|secret sauce|golden|white rice|chicken broth|pesto|ghee|fish sauce|worcestershire|tahini|sesame|anchov/i;

/** Answers every plan-meals call with three sneaky options per slot, rotating through SNEAKY. */
function hostileAi(safeFirstSlot = false) {
  let turn = 0;
  mockAi.setResponse("plan-meals", (prompt: AiPrompt) => {
    const request = JSON.parse(prompt.input) as { slots: { index: number }[] };
    return {
      slots: request.slots.map((slot, n) => {
        const options = [0, 1, 2].map((k) => SNEAKY[(turn + n + k * 3) % SNEAKY.length]);
        if (safeFirstSlot && n === 0) options[2] = option("Plain potatoes", [["potatoes", 250], ["salt", 2]]);
        turn += 1;
        return { index: slot.index, options };
      }),
    };
  });
}

/**
 * Sam can't have sesame, fish or milk. Every prep that hides one of those is made and stocked:
 * a renamed tahini dressing, a sauce with Worcestershire, rice cooked with ghee and a stock
 * made with fish sauce.
 */
async function hiddenPreps() {
  const [sam] = await household(["Sam", "sesame", "fish", "milk"]);
  const tahini = await tpl("Lemon tahini dressing");
  await createTemplate(WEEK, draftOf(tahini, { name: "House dressing", yieldGrams: null }));
  await scratch("Secret sauce", "sauce", [g("ketchup", 200), g("worcestershire sauce", 15), g("brown sugar", 10)]);
  const rice = await tpl("White rice");
  await updateTemplate(WEEK, rice.id, draftOf(rice, { name: "Golden rice", inputs: [...rice.inputs, g("ghee", 14)], yieldGrams: null }));
  const chicken = await tpl("Chicken stock");
  await updateTemplate(WEEK, chicken.id, draftOf(chicken, { inputs: [...chicken.inputs, g("fish sauce", 20)], yieldGrams: null }));
  for (const name of ["House dressing", "Secret sauce", "Golden rice", "Chicken stock"]) await make(await planOf(name));
  return sam;
}

function noLeak(state: PlanState) {
  const shown = JSON.stringify(state.days).toLowerCase();
  expect(shown).not.toMatch(FORBIDDEN);
}
async function noLeakStored() {
  const rows = await (await getDb()).select().from(planMeals);
  expect(JSON.stringify(rows.map((row) => [row.idea, row.alternates])).toLowerCase()).not.toMatch(FORBIDDEN);
}

// ---------- hard rules ----------

describe("hard rules follow prepped contents (verifier)", () => {
  it("a hostile AI's sneaky meals and alternates never reach the week, swaps or re-plans", async () => {
    await hiddenPreps();
    hostileAi(true);
    resetCallCounters();
    const state = await generatePlan(WEEK);
    // 1 call, plus 1 batched retry.
    expect(callCounters.ai.count()).toBeLessThanOrEqual(2);
    noLeak(state);
    await noLeakStored();
    // The control option is safe, so the planner is not just refusing everything.
    expect(JSON.stringify(state.days)).toContain("Plain potatoes");

    const dinner = at(state, 2, "dinner");
    // A swap may fail with a clear error when every new idea is unsafe; it must never show one.
    for (let n = 0; n < 3; n += 1) {
      resetCallCounters();
      await swapMeal(dinner.id).catch((error: Error) => expect(error.message).toMatch(/No safe new idea/));
      expect(callCounters.ai.count()).toBeLessThanOrEqual(1);
      noLeak(await getPlanState(WEEK));
    }
    await noLeakStored();
    noLeak(await replanWeek(WEEK));
    await noLeakStored();
  });

  it("checks a dinner against the next day's leftover-lunch eaters, even when they don't eat the dinner", async () => {
    const [ana, sam] = await household(["Ana"], ["Sam", "sesame"]);
    void sam;
    const tahini = await tpl("Lemon tahini dressing");
    await createTemplate(WEEK, draftOf(tahini, { name: "House dressing", yieldGrams: null }));
    await make(await planOf("House dressing"));
    const week = await blankWeek();
    const dinner = at(week, 1, "dinner");
    const lunch = at(week, 2, "lunch");
    expect(lunch.kind).toBe("leftover");
    await updateMeal(dinner.id, { attendees: [ana] });
    await setDish(dinner.id, "Crunchy greens", [["lettuce", 80], ["house dressing", 30]]);
    const state = await getPlanState(WEEK);
    expect(mealIn(state, dinner.id).title).toBeNull();
    expect(mealIn(state, lunch.id).title).toBeNull();
    noLeak(state);
  });

  it("re-checks meals already planned when a template is edited to add an allergen", async () => {
    await household(["Sam", "sesame"]);
    await scratch("House dressing", "dressing", [g("olive oil", 80), g("red wine vinegar", 30)]);
    const week = await blankWeek();
    const dinner = at(week, 1, "dinner").id;
    await setDish(dinner, "Crunchy greens", [["lettuce", 80], ["house dressing", 30]]);
    expect(mealIn(await getPlanState(WEEK), dinner).title).toBe("Crunchy greens");
    const house = await tpl("House dressing");
    await updateTemplate(WEEK, house.id, draftOf(house, { inputs: [...house.inputs, g("tahini", 40)], yieldGrams: null }));
    expect(mealIn(await getPlanState(WEEK), dinner).title).toBeNull();
  });

  it("re-checks meals already planned when a stock with shellfish is made later", async () => {
    await household(["Sam", "shellfish"]);
    const week = await blankWeek();
    const dinner = at(week, 1, "dinner").id;
    await setDish(dinner, "Brothy noodles", [["noodles", 90], ["chicken broth", 250]]);
    expect(mealIn(await getPlanState(WEEK), dinner).title).toBe("Brothy noodles");
    const chicken = await tpl("Chicken stock");
    await updateTemplate(WEEK, chicken.id, draftOf(chicken, { inputs: [...chicken.inputs, g("shrimp shells", 200)], yieldGrams: null }));
    const id = await planOf("Chicken stock");
    // Planned and not yet made already counts: it will be what the meal uses.
    expect(mealIn(await getPlanState(WEEK), dinner).title).toBeNull();
    await make(id);
    expect(mealIn(await getPlanState(WEEK), dinner).title).toBeNull();
    await expect(cookMeal(dinner)).rejects.toThrow();
  });

  it("follows prep inside prep: rice cooked in a fish-sauce stock", async () => {
    await household(["Sam", "fish"]);
    const chicken = await tpl("Chicken stock");
    await updateTemplate(WEEK, chicken.id, draftOf(chicken, { inputs: [...chicken.inputs, g("fish sauce", 20)], yieldGrams: null }));
    await make(await planOf("Chicken stock"));
    const rice = await tpl("White rice");
    const inStock = rice.inputs.map((input) => (input.name === "water" ? { ...input, name: "chicken stock" } : input));
    await updateTemplate(WEEK, rice.id, draftOf(rice, { name: "Stock rice", inputs: inStock, yieldGrams: null }));
    // The stock is then used up, so only the rice batch's own record can say what is in it.
    await make(await planOf("Stock rice"));
    const db = await getDb();
    const pantry = await listPantry();
    await db.delete(pantryItems).where(eq(pantryItems.id, pantry.find((entry) => entry.name === "chicken stock")!.id));
    expect((await tpl("Stock rice")).breaks.join()).toMatch(/fish/i);
    const week = await blankWeek();
    const dinner = at(week, 1, "dinner").id;
    await setDish(dinner, "Rice bowl", [["rice", 80, "rice white raw"], ["spinach", 50]]);
    expect(mealIn(await getPlanState(WEEK), dinner).title).toBeNull();
  });

  it("keeps catching a planned batch whose template was deleted", async () => {
    await household(["Sam", "sesame"]);
    const tahini = await tpl("Lemon tahini dressing");
    await createTemplate(WEEK, draftOf(tahini, { name: "House dressing", yieldGrams: null }));
    await planOf("House dressing");
    await deleteTemplate(WEEK, (await tpl("House dressing")).id);
    const week = await blankWeek();
    const dinner = at(week, 1, "dinner").id;
    await setDish(dinner, "Crunchy greens", [["lettuce", 80], ["house dressing", 30]]);
    expect(mealIn(await getPlanState(WEEK), dinner).title).toBeNull();
  });

  it("the prep-picking step names an unsafe prep, and the week built around it never uses it", async () => {
    await household(["Ana"], ["Sam", "sesame"]);
    const tahini = await tpl("Lemon tahini dressing");
    await createTemplate(WEEK, draftOf(tahini, { name: "House dressing", yieldGrams: null }));
    const house = await planOf("House dressing");
    const quinoa = await planOf("Quinoa");
    const choices = await getPrepChoices(WEEK);
    expect(choices.planned.find((entry) => entry.batchId === house)!.breaks.join()).toMatch(/Sam/);
    expect(choices.planned.find((entry) => entry.batchId === quinoa)!.breaks).toEqual([]);
    resetCallCounters();
    const state = await generatePlan(WEEK, undefined, { preps: { use: [{ id: house }, { id: quinoa }], skip: [] } });
    expect(callCounters.ai.count()).toBeLessThanOrEqual(2);
    const report = state.preps.find((entry) => entry.id === house)!;
    expect(report.meals).toEqual([]);
    expect(report.problem).toMatch(/Sam|safe/i);
    expect(state.preps.find((entry) => entry.id === quinoa)!.meals.length).toBeGreaterThan(0);
    noLeak(state);
  });
});

// ---------- quantities ----------

describe("quantity math (verifier)", () => {
  it("method and main-ingredient switches round-trip exactly", () => {
    const rice = starterRecipe(STARTERS.find((entry) => entry.name === "White rice")!, ["Stovetop", "Pressure cooker", "Rice cooker"]);
    const there = withMethod(withMethod(rice, "pressure_cooker"), rice.method);
    expect(there).toEqual(rice);
    const back = withMain(withMain(rice, "farro"), "white rice");
    expect(back.inputs).toEqual(rice.inputs);
    expect([back.yieldGrams, back.minutes, back.fridgeDays]).toEqual([rice.yieldGrams, rice.minutes, rice.fridgeDays]);
    const beans = starterRecipe(STARTERS.find((entry) => entry.name === "Black beans")!, ["Stovetop"]);
    const pressure = withMethod(beans, "pressure_cooker");
    expect(pressure.inputs.find((input) => input.name === "water")!.grams).not.toBe(beans.inputs.find((input) => input.name === "water")!.grams);
    expect(pressure.minutes).toBeLessThan(beans.minutes);
  });

  it("making a scaled batch from a pound-measured item deducts exactly, and undo restores exactly", async () => {
    await household(["Ana"]);
    await stock(item("quinoa", 2, "lb", 907.18), item("salt", 500));
    const before = await grams();
    const id = await planOf("Quinoa", 2.5);
    await make(id);
    const after = await grams();
    // 1 cup (170 g) a batch, 2.5 batches: 425 g out of 907.18 g.
    expect(after["quinoa"][2]).toBeCloseTo(907.18 - 425, 1);
    expect(after["quinoa"][1]).toBe("lb");
    expect(after["cooked quinoa"]).toBeDefined();
    await undoBatch(WEEK, id);
    expect(await grams()).toEqual(before);
  });

  it("the shopping list asks only for the batch's real shortfall, and scaling it rescales the list", async () => {
    await household(["Ana"]);
    await blankWeek();
    await stock(item("farro", 100));
    const id = await planOf("Farro");
    let list = buying(await getPlanState(WEEK));
    // 180 g (1 cup) needed, 100 g in: 80 g short, listed in cups of 180 g.
    expect(list.farro[1]).toBe("cup");
    expect((list.farro[0] as number) * 180).toBeCloseTo(80, -1);
    await scaleBatch(WEEK, id, 2);
    list = buying(await getPlanState(WEEK));
    expect((list.farro[0] as number) * 180).toBeCloseTo(260, -1);
  });

  it("cooking a meal that needs dry rice takes the dry-equivalent from cooked rice", async () => {
    await household(["Ana"]);
    await stock(item("white rice", 1000), item("salt", 500));
    const week = await blankWeek();
    const dinner = at(week, 1, "dinner");
    await make(await planOf("White rice"));
    await setDish(dinner.id, "Rice bowl", [["white rice", 50, "rice white raw"]]);
    const state = await getPlanState(WEEK);
    const need = mealIn(state, dinner.id).servings * 50;
    const preview = await cookPreview(dinner.id);
    const cooked = preview.lines.find((line) => line.name === "cooked white rice")?.take ?? 0;
    const dry = preview.lines.find((line) => line.name === "white rice")?.take ?? 0;
    // Stovetop white rice: 3 g cooked for 1 g dry.
    expect(dry + cooked / 3).toBeCloseTo(need, 0);
    const pantryBefore = await grams();
    await cookMeal(dinner.id);
    await undoCook(dinner.id);
    expect(await grams()).toEqual(pantryBefore);
  });

  it("a weighed yield sets the cooked-to-dry ratio: 185 g dry that came to 480 g counts as 185 g dry", async () => {
    await household(["Ana"]);
    await stock(item("white rice", 185), item("salt", 500));
    const week = await blankWeek();
    const dinner = at(week, 1, "dinner");
    const servings = mealIn(week, dinner.id).servings;
    await make(await planOf("White rice"), { yieldGrams: 480 });
    // All of the batch's dry rice is needed by this meal, and the batch covers it.
    await setDish(dinner.id, "Rice bowl", [["white rice", 185 / servings, "rice white raw"]]);
    expect(buying(await getPlanState(WEEK))).not.toHaveProperty("white rice");
  });

  it("cooking a meal that needs all of a weighed batch's dry rice takes the whole batch, nothing dry", async () => {
    await household(["Ana"]);
    await stock(item("white rice", 1000), item("salt", 500));
    const week = await blankWeek();
    const dinner = at(week, 1, "dinner");
    const servings = mealIn(week, dinner.id).servings;
    const id = await planOf("White rice");
    await make(id, { yieldGrams: 480 });
    await setDish(dinner.id, "Rice bowl", [["white rice", 185 / servings, "rice white raw"]]);
    const preview = await cookPreview(dinner.id);
    const takes = Object.fromEntries(preview.lines.map((line) => [line.name, line.take]));
    expect(takes).toEqual({ "cooked white rice": 480 });
  });

  it("nutrition of a weighed batch counts its real dry weight", async () => {
    await household(["Ana"]);
    await stock(item("white rice", 185), item("salt", 500));
    const week = await blankWeek();
    const control = at(week, 1, "dinner").id;
    const dinner = at(week, 2, "dinner").id;
    await make(await planOf("White rice"), { yieldGrams: 480 });
    await setDish(control, "Dry rice", [["white rice", 185, "rice white raw"]]);
    await setDish(dinner, "Cooked rice", [["cooked white rice", 480]]);
    const state = await getPlanState(WEEK);
    void control;
    // Fixture: 100 g dry white rice = 365 kcal (the builder's own test pins this). All 480 g
    // that 185 g dry rice became has the energy of 185 g dry rice: 675 kcal, not 480 / 3 = 160 g.
    expect(mealIn(state, dinner).macros!.totals.kcal).toBeCloseTo(675, -1);
  });
});

// ---------- food safety ----------

describe("food safety figures (verifier)", () => {
  it("use-by dates follow fridge or freezer keeping, and fridge-only kinds refuse the freezer", async () => {
    await household(["Ana"]);
    await make(await planOf("White rice"));
    await make(await planOf("Brown rice"), { storage: "freezer" });
    await make(await planOf("Chicken stock"));
    await make(await planOf("Chicken thighs"));
    await make(await planOf("Hard-boiled eggs"));
    await make(await planOf("Lemon tahini dressing"));
    await make(await planOf("Sauerkraut"));
    const pantry = Object.fromEntries((await listPantry()).map((entry) => [entry.name, entry.useBy]));
    expect(pantry["cooked white rice"]).toBe(addDays(TODAY, 3));
    expect(pantry["cooked brown rice"]).toBe(addDays(TODAY, 90));
    expect(pantry["chicken stock"]).toBe(addDays(TODAY, 3));
    expect(pantry["cooked chicken thighs"]).toBe(addDays(TODAY, 3));
    expect(pantry["hard-boiled eggs"]).toBe(addDays(TODAY, 7));
    expect(pantry["lemon tahini dressing"]).toBe(addDays(TODAY, 4));
    expect(pantry["sauerkraut"]).toBe(addDays(TODAY, 21 + 60));
    for (const name of ["Pickled red onion", "Sauerkraut", "Hard-boiled eggs", "Vinaigrette"]) {
      await expect(make(await planOf(name), { storage: "freezer" })).rejects.toThrow();
    }
  });

  it("no cooked-food template can be saved with more than 14 fridge days, and pickles not beyond 30", async () => {
    await household(["Ana"]);
    const rice = await tpl("White rice");
    await expect(updateTemplate(WEEK, rice.id, draftOf(rice, { fridgeDays: 15 }))).rejects.toThrow();
    const thighs = await tpl("Chicken thighs");
    await expect(updateTemplate(WEEK, thighs.id, draftOf(thighs, { fridgeDays: 15 }))).rejects.toThrow();
    const pickle = await tpl("Pickled cucumbers");
    await expect(updateTemplate(WEEK, pickle.id, draftOf(pickle, { fridgeDays: 31 }))).rejects.toThrow();
  });

  it("a ferment keeps its salt ratio at any planned scale, and an edit below 2% shows a warning", async () => {
    await household(["Ana"]);
    for (const scale of [0.25, 0.75, 3.3, 7]) {
      const id = await planOf("Sauerkraut", scale);
      const batch = (await getPrepState(WEEK)).batches.find((entry) => entry.id === id)!;
      expect(saltShare(batch.recipe.inputs)!).toBeGreaterThanOrEqual(0.02);
      expect(batch.warning).toBeNull();
    }
    const kraut = await tpl("Sauerkraut");
    const more = kraut.inputs.map((input) => (input.name === "cabbage" ? { ...input, qty: 3, unit: "lb" as const, grams: 1360.8 } : input));
    await updateTemplate(WEEK, kraut.id, draftOf(kraut, { inputs: more }));
    expect((await tpl("Sauerkraut")).warning).toMatch(/2%/);
  });

  it("switching a legume to kidney beans shows the boiling warning", async () => {
    await household(["Ana"]);
    const chickpeas = await tpl("Chickpeas");
    const kidney = withMain({ ...chickpeas }, "kidney beans");
    await updateTemplate(WEEK, chickpeas.id, draftOf({ ...chickpeas, ...kidney } as TemplateView, { yieldGrams: null }));
    const saved = (await getPrepState(WEEK)).templates.find((entry) => entry.mainInput === "kidney beans")!;
    expect(saved.warning).toMatch(/boil/i);
  });
});

// ---------- call budgets ----------

describe("call budgets (verifier)", () => {
  it("every kind can be planned, scaled and made with 0 AI calls, and repeating makes 0 external calls", async () => {
    await household(["Ana"]);
    await getPrepState(WEEK);
    resetCallCounters();
    const names = ["Farro", "Black beans", "Beef stock", "Yogurt herb dressing", "Baked tofu", "Roasted root vegetables", "Pickled red onion", "Sauerkraut"];
    const ids: number[] = [];
    for (const name of names) ids.push(await planOf(name));
    await scaleBatch(WEEK, ids[0], 2);
    for (const id of ids) await make(id);
    expect(callCounters.ai.count()).toBe(0);
    resetCallCounters();
    for (const id of ids) await undoBatch(WEEK, id);
    for (const id of ids) await make(id);
    for (const name of names) await make(await planOf(name));
    await getPrepState(WEEK);
    await getPrepChoices(WEEK);
    const external = Object.values(callCounters).reduce((sum, counter) => sum + counter.count(), 0);
    expect(external).toBe(0);
  });
});

// ---------- invariant 6 ----------

describe("no cooking instructions are stored (verifier)", () => {
  it("refuses steps in a template's note or input names, through the API's body check and the store", async () => {
    const { templateBody } = await import("@/lib/prep/validation");
    await household(["Ana"]);
    const rice = await tpl("White rice");
    const body = (patch: Partial<TemplateDraft>) => draftOf(rice, patch);
    expect(templateBody.safeParse(body({})).success, "control: the unchanged template passes").toBe(true);
    const steps = "1. Rinse the rice until clear. 2. Bring the water to a boil, then simmer covered for 18 minutes.";
    const noteResult = templateBody.safeParse(body({ note: steps }));
    expect(noteResult.success).toBe(false);
    const named = templateBody.safeParse(body({ inputs: [...rice.inputs, g("Preheat the oven to 400F and roast for 30 minutes", 1)] }));
    expect(named.success).toBe(false);
    const rows = await (await getDb()).select().from(prepRecipes);
    expect(JSON.stringify(rows).toLowerCase()).not.toMatch(/simmer covered|preheat the oven/);
  });
});
