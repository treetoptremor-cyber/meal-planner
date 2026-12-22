// Phase 9 "Done when": swapping main ingredients, typed-in ones, planning and making batches,
// yields on the shopping list, hard rules following the contents, and call budgets.
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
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
import { getDiary } from "@/lib/intake/store";
import { addDays } from "@/lib/pantry/amounts";
import { addItems, listPantry, updateItem } from "@/lib/pantry/store";
import type { Category, ItemDraft, Unit } from "@/lib/pantry/types";
import { cookMeal, cookPreview, undoCook } from "@/lib/plan/cook";
import { eatLeftovers } from "@/lib/plan/eat";
import { matchKey } from "@/lib/plan/foods";
import { askForIdeas } from "@/lib/plan/ideas";
import { generatePlan, getPlanState, replanWeek, swapMeal } from "@/lib/plan/store";
import type { PlanState } from "@/lib/plan/types";
import { blankRecipe, scaled, starterRecipe, warningFor, withMain } from "@/lib/prep/recipe";
import { loadPrepBook } from "@/lib/prep/load";
import {
  complete,
  copyTemplate,
  createTemplate,
  deleteTemplate,
  getPrepState,
  makeBatch,
  makePreview,
  planBatch,
  removeBatch,
  scaleBatch,
  undoBatch,
  updateTemplate,
} from "@/lib/prep/store";
import { PREP_TABLE, STARTERS } from "@/lib/prep/table";
import type { PrepRecipe, PrepState, TemplateDraft } from "@/lib/prep/types";
import { templateBody } from "@/lib/prep/validation";

const WEEK = "2026-12-14";
const TODAY = "2026-12-14";

beforeEach(async () => {
  vi.unstubAllEnvs();
  mockAi.reset();
  const db = await getDb();
  for (const table of [
    cookEvents,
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

async function household(...names: string[]) {
  for (const name of names) await addPerson(name);
  return (await listPeople()).map((person) => person.id);
}

type Line = [name: string, qty: number | null, unit: Unit | null, grams: number | null, query?: string];

const dishOf = (lines: Line[], title: string) => ({
  title,
  summary: "",
  cuisine: null,
  cookMinutes: 20,
  ingredients: lines.map(([name, qty, unit, grams, query]) => ({ name, qty, unit, grams, query: query ?? name })),
  extra: [],
  partial: false,
  sourceUrl: null,
  sourceType: null,
});

/** Gives a planned meal exactly these ingredients, per serving. */
async function setDish(mealId: number, lines: Line[], title = "Test dish") {
  await (await getDb())
    .update(planMeals)
    .set({ cardId: null, source: "ai", alternates: [], idea: dishOf(lines, title) })
    .where(eq(planMeals.id, mealId));
}

/** A planned week whose every meal needs nothing, so each test adds only what it is about. */
async function blankWeek(): Promise<PlanState> {
  const state = await generatePlan(WEEK);
  for (const meal of state.days.flatMap((day) => day.meals)) {
    if (meal.kind === "idea") await setDish(meal.id, [["water", 1, "cup", 240]], "Nothing much");
  }
  return getPlanState(WEEK);
}

const at = (state: PlanState, day: number, slot: "lunch" | "dinner") =>
  state.days[day].meals.find((meal) => meal.slot === slot)!;

const item = (name: string, grams: number, extra: Partial<ItemDraft> = {}): ItemDraft => ({
  name,
  category: "other" as Category,
  kind: "tracked",
  qty: grams,
  unit: "g",
  grams,
  status: "in",
  useBy: null,
  ...extra,
});
const stock = (...items: ItemDraft[]) => addItems(items, "manual");
const amounts = async () => Object.fromEntries((await listPantry()).map((entry) => [entry.name, entry.grams]));
const named = async (name: string) => (await listPantry()).find((entry) => entry.name === name)!;
const buying = (state: PlanState) =>
  Object.fromEntries(state.shopping.filter((line) => !line.checked).map((line) => [line.name, [line.qty, line.unit]]));

const template = (state: PrepState, name: string) => state.templates.find((entry) => entry.name === name)!;
const lines = (recipe: { inputs: PrepRecipe["inputs"] }) =>
  Object.fromEntries(recipe.inputs.map((input) => [input.name, input.grams]));

const draft = (recipe: PrepRecipe, patch: Partial<TemplateDraft> = {}): TemplateDraft => {
  const { guess: _guess, yieldGrams, ...rest } = recipe;
  void _guess;
  return { ...rest, yieldGrams, ...patch };
};

/** Plans a batch of a starter (or saved template) and returns its id. */
async function plan(name: string, scale = 1): Promise<number> {
  const state = await getPrepState(WEEK);
  const next = await planBatch(WEEK, template(state, name).id, scale);
  return next.batches.filter((batch) => batch.status === "planned").at(-1)!.id;
}

const make = (id: number, extra: Partial<Parameters<typeof makeBatch>[2]> = {}) =>
  makeBatch(WEEK, id, { storage: "fridge", today: TODAY, ...extra });

describe("the table and swapping the main ingredient", () => {
  it("has the starter templates the plan asks for, each from the table", async () => {
    const names = (await getPrepState(WEEK)).templates.map((entry) => entry.name);
    expect(names).toEqual(
      expect.arrayContaining([
        "White rice", "Brown rice", "Farro", "Quinoa", "Barley", "Black beans", "Chickpeas", "Lentils",
        "White beans", "Chicken stock", "Vegetable stock", "Beef stock", "Vinaigrette", "Lemon tahini dressing",
        "Yogurt herb dressing",
      ]),
    );
    expect(names).toHaveLength(STARTERS.length);
    for (const starter of STARTERS) {
      // A dish made ahead for breakfast is a recipe of its own, with no main input to swap.
      if (starter.kind === "other") continue;
      // A roasted mix is built around nothing in particular: its vegetables come from the table.
      const mains = starter.mainInput
        ? [starter.mainInput]
        : starter.others.map(([name]) => name).filter((name) => !["olive oil", "salt"].includes(name));
      for (const main of mains) {
        expect(PREP_TABLE.some((row) => row.kind === starter.kind && row.name === main), main).toBe(true);
      }
    }
  });

  it("rice to farro and chickpeas to black beans update water, yield, time and keeping", () => {
    const rice = starterRecipe(STARTERS.find((entry) => entry.name === "White rice")!);
    const farro = withMain(rice, "farro");
    expect(farro.name).toBe("Farro");
    expect(lines(farro)).toEqual({ farro: 180, water: 720, salt: 3 });
    expect(farro).toMatchObject({ yieldGrams: 432, minutes: 35, fridgeDays: 4, freezerDays: 90, guess: false });
    expect(rice).toMatchObject({ yieldGrams: 555, minutes: 25, fridgeDays: 3 });

    const chickpeas = starterRecipe(STARTERS.find((entry) => entry.name === "Chickpeas")!);
    const black = withMain(chickpeas, "black beans");
    expect(black.name).toBe("Black beans");
    expect(lines(black)["black beans"]).toBe(195);
    expect(lines(black).water).toBe(780);
    expect(black.yieldGrams).toBe(448);
    expect(black.minutes).toBe(90);
    expect(chickpeas.yieldGrams).toBe(440);
    expect(chickpeas.minutes).toBe(120);
  });

  it("keeps the template's own name and extra inputs", () => {
    const rice = starterRecipe(STARTERS.find((entry) => entry.name === "White rice")!);
    const mine = { ...rice, name: "Weeknight grain", inputs: [...rice.inputs, { name: "bay leaf", qty: 1, unit: "item" as const, grams: 0.2 }] };
    const next = withMain(mine, "quinoa");
    expect(next.name).toBe("Weeknight grain");
    expect(Object.keys(lines(next))).toEqual(["quinoa", "water", "salt", "bay leaf"]);
  });

  it("gives an unknown ingredient the kind's defaults, marked as guesses", () => {
    const rice = starterRecipe(STARTERS.find((entry) => entry.name === "White rice")!);
    const next = withMain(rice, "freekeh");
    expect(next).toMatchObject({ mainInput: "freekeh", guess: true, minutes: 30, fridgeDays: 3, yieldGrams: 504 });
    expect(complete(draft(next, { yieldGrams: null })).guess).toBe(true);
    // Changed figures are the user's own.
    expect(complete(draft(next, { minutes: 22 })).guess).toBe(false);
  });

  it("scales every input and the yield", () => {
    const rice = starterRecipe(STARTERS[0]);
    const double = scaled(rice, 2);
    expect(lines(double)).toEqual({ "white rice": 370, water: 926, salt: 6 });
    expect(double.yieldGrams).toBe(1110);
  });

  it("warns about dry kidney beans only", () => {
    const beans = starterRecipe(STARTERS.find((entry) => entry.name === "Black beans")!);
    expect(warningFor(beans.inputs)).toBeNull();
    expect(warningFor(withMain(beans, "kidney beans").inputs)).toMatch(/fully boiled|boil them/i);
    expect(warningFor([{ name: "canned kidney beans", unit: "can" }])).toBeNull();
  });

  it("turns away cooking steps", () => {
    const rice = draft(starterRecipe(STARTERS[0]));
    expect(templateBody.safeParse(rice).success).toBe(true);
    const steps = "Rinse the rice until the water runs clear. Bring to a boil, then simmer for 18 minutes.";
    expect(templateBody.safeParse({ ...rice, note: steps }).success).toBe(false);
  });
});

describe("templates", () => {
  it("can be copied, edited, made from scratch and deleted for good", async () => {
    let state = await getPrepState(WEEK);
    const id = template(state, "Farro").id;
    state = await copyTemplate(WEEK, id);
    expect(template(state, "Farro copy").starter).toBe(false);

    state = await updateTemplate(WEEK, id, draft(template(state, "Farro"), { note: "Use the big pot" }));
    expect(template(state, "Farro")).toMatchObject({ note: "Use the big pot", starter: false, yieldGrams: 432 });

    // A yield set by hand keeps pace with the amount of grain.
    const mine = template(state, "Farro");
    state = await updateTemplate(WEEK, id, draft(mine, { yieldGrams: 500 }));
    const doubled = template(state, "Farro").inputs.map((input) =>
      input.name === "farro" ? { ...input, qty: 2, grams: 360 } : input,
    );
    state = await updateTemplate(WEEK, id, draft(template(state, "Farro"), { inputs: doubled, yieldGrams: null }));
    expect(template(state, "Farro").yieldGrams).toBe(1000);

    state = await createTemplate(WEEK, draft(blankRecipe("sauce"), {
      name: "Green sauce",
      yieldGrams: null,
      inputs: [
        { name: "parsley", qty: 1, unit: "cup", grams: null },
        { name: "olive oil", qty: 0.5, unit: "cup", grams: null },
      ],
    }));
    expect(template(state, "Green sauce")).toMatchObject({ kind: "sauce", guess: true });
    expect(template(state, "Green sauce").yieldGrams).toBeGreaterThan(150);

    state = await deleteTemplate(WEEK, template(state, "Vinaigrette").id);
    expect(template(await getPrepState(WEEK), "Vinaigrette")).toBeUndefined();
  });

  it("saves, plans and makes a typed-in input the table doesn't have", async () => {
    await household("Ana");
    let state = await getPrepState(WEEK);
    const freekeh = withMain(starterRecipe(STARTERS[0]), "freekeh");
    state = await createTemplate(WEEK, draft(freekeh, { yieldGrams: null }));
    expect(template(state, "Freekeh")).toMatchObject({ guess: true, mainInput: "freekeh" });

    const id = await plan("Freekeh");
    // The template says a cup; a grain is bought by weight.
    expect(buying(await getPlanState(WEEK))).toMatchObject({ freekeh: [180, "g"] });
    await stock(item("freekeh", 500), item("salt", 100));
    await make(id);
    expect(await amounts()).toEqual({ freekeh: 320, salt: 97, "cooked freekeh": 504 });
    expect((await named("cooked freekeh")).useBy).toBe(addDays(TODAY, 3));
  });
});

describe("planning a batch", () => {
  it("puts exactly the missing inputs on the shopping list and takes them off again", async () => {
    await household("Ana");
    await stock(item("salt", 100), item("onion", 500), item("carrots", 60));
    await blankWeek();
    expect(buying(await getPlanState(WEEK))).toEqual({});

    const id = await plan("Chicken stock");
    const listed = buying(await getPlanState(WEEK));
    expect(Object.keys(listed).sort()).toEqual(["carrots", "celery", "chicken bones"]);
    expect(listed["chicken bones"]).toEqual([2, "lb"]);
    const batch = (await getPrepState(WEEK)).batches[0];
    expect(batch.missing.map((entry) => entry.name).sort()).toEqual(["carrots", "celery", "chicken bones"]);

    await scaleBatch(WEEK, id, 2);
    expect(buying(await getPlanState(WEEK))["chicken bones"]).toEqual([4, "lb"]);

    await removeBatch(WEEK, id);
    expect(buying(await getPlanState(WEEK))).toEqual({});
  });

  it("works for a week with no meals, which can still be planned afterwards", async () => {
    await household("Ana");
    // A staple running low that the batch doesn't use waits for a planned week.
    await stock(item("cumin", 10, { kind: "staple", status: "low" }));
    await plan("Farro");
    const before = await getPlanState(WEEK);
    expect(before.planned).toBe(false);
    expect(Object.keys(buying(before)).sort()).toEqual(["farro", "salt"]);

    const after = await generatePlan(WEEK);
    expect(after.planned).toBe(true);
    expect(buying(after)).toHaveProperty("farro");
    expect(buying(after)).toHaveProperty("cumin");
  });

  it("offers the amount this week's meals need", async () => {
    await household("Ana", "Bo");
    const week = await blankWeek();
    // Four servings of 100 g dry rice is 1200 g cooked: 2.25 batches of 555 g.
    await setDish(at(week, 1, "dinner").id, [["rice", 100, "g", 100]]);
    const state = await getPrepState(WEEK);
    expect(template(state, "White rice").needed).toEqual({ grams: 1200, haveGrams: 0, scale: 2.25 });
    expect(template(state, "Farro").needed).toBeNull();
  });
});

describe("making a batch", () => {
  it("leaves exactly the expected amounts, adds the result, and undo restores them exactly", async () => {
    await household("Ana");
    await stock(item("white rice", 1000, { category: "grains_pasta" }), item("salt", 100, { useBy: "2027-01-01" }));
    const before = await listPantry();
    const id = await plan("White rice", 2);

    const preview = await makePreview(id);
    expect(Object.fromEntries(preview.lines.map((line) => [line.name, line.take]))).toEqual({
      "white rice": 370,
      salt: 6,
    });
    expect(preview).toMatchObject({ yieldGrams: 1110, fridgeDays: 3, freezerDays: 90 });
    expect(await listPantry()).toEqual(before);

    const made = await make(id);
    expect(await amounts()).toEqual({ "white rice": 630, salt: 94, "cooked white rice": 1110 });
    const rice = await named("cooked white rice");
    expect(rice).toMatchObject({ qty: 1110, unit: "g", useBy: addDays(TODAY, 3), source: "prep", category: "grains_pasta" });
    expect(rice.madeFrom!.inputs.map((input) => input.name)).toEqual(["white rice", "water", "salt"]);
    expect(made.batches[0]).toMatchObject({ status: "made", storage: "fridge", madeOn: TODAY });

    await undoBatch(WEEK, id);
    expect(await listPantry()).toEqual(before);
    expect((await getPrepState(WEEK)).batches[0].status).toBe("planned");
  });

  it("freezes for longer, takes edited amounts and weight, and brings back what was used up", async () => {
    await household("Ana");
    await stock(item("farro", 180), item("salt", 100));
    const before = await listPantry();
    const id = await plan("Farro");
    const [salt, farro] = ["salt", "farro"].map((name) => before.find((entry) => entry.name === name)!.id);
    await make(id, { storage: "freezer", yieldGrams: 400, takes: [{ itemId: farro, qty: 180 }, { itemId: salt, qty: 1 }] });
    expect(await amounts()).toEqual({ salt: 99, "cooked farro": 400 });
    expect(await named("cooked farro")).toMatchObject({ category: "frozen", useBy: addDays(TODAY, 90) });
    await undoBatch(WEEK, id);
    expect(await listPantry()).toEqual(before);
  });

  it("won't freeze a dressing, or undo once some has been eaten", async () => {
    await household("Ana");
    const dressing = await plan("Vinaigrette");
    await expect(make(dressing, { storage: "freezer" })).rejects.toThrow(/freezer/);

    const id = await plan("White rice");
    await make(id);
    const rice = await named("cooked white rice");
    await updateItem(rice.id, { qty: 100, grams: 100 });
    await expect(undoBatch(WEEK, id)).rejects.toThrow(/can't be undone/);
  });
});

describe("the planner and shopping list use prepped food", () => {
  /** Two meals' worth of rice (200 g dry), and a double batch with `leftGrams` of it still there. */
  async function withRice(leftGrams: number) {
    await household("Ana");
    const week = await blankWeek();
    const dinner = at(week, 1, "dinner");
    await setDish(dinner.id, [["rice", 100, "g", 100]]);
    const servings = (await getPlanState(WEEK)).days[1].meals.find((meal) => meal.id === dinner.id)!.servings;
    await make(await plan("White rice", 2));
    // The rest has been eaten since.
    const cooked = await named("cooked white rice");
    await updateItem(cooked.id, { qty: leftGrams, grams: leftGrams });
    return { dinner: dinner.id, need: servings * 100 };
  }

  it("doesn't list rice when enough is cooked", async () => {
    // 100 g dry a serving, 2 servings: 600 g cooked.
    const { need } = await withRice(600);
    expect(need).toBe(200);
    expect(buying(await getPlanState(WEEK))).not.toHaveProperty("rice");
  });

  it("lists only the dry shortfall when too little is cooked", async () => {
    await withRice(300);
    expect(buying(await getPlanState(WEEK)).rice).toEqual([100, "g"]);
  });

  it("converts cooked and canned weights, and cooking deducts the prepped food", async () => {
    await household("Ana");
    const week = await blankWeek();
    const dinner = at(week, 1, "dinner").id;
    await setDish(dinner, [["chickpeas", 110, "g", 110, "chickpeas canned"]]);
    const id = await plan("Chickpeas");
    await make(id);
    const preview = await cookPreview(dinner);
    // Canned and home-cooked weigh the same, gram for gram.
    expect(preview.lines.map((line) => [line.name, line.take])).toEqual([["cooked chickpeas", 220]]);
    await cookMeal(dinner);
    expect((await amounts())["cooked chickpeas"]).toBe(220);
    await undoCook(dinner);
    expect((await named("cooked chickpeas")).madeFrom).toBeTruthy();
    expect((await amounts())["cooked chickpeas"]).toBe(440);
  });

  it("lets stock cover stock or broth of the same kind only", async () => {
    await household("Ana");
    const week = await blankWeek();
    await setDish(at(week, 1, "dinner").id, [["low sodium chicken broth", 200, "g", 200]]);
    await setDish(at(week, 2, "dinner").id, [["beef broth", 200, "g", 200]]);
    const id = await plan("Chicken stock");
    await make(id);
    expect(Object.keys(buying(await getPlanState(WEEK)))).toEqual(["beef broth"]);
    expect(matchKey("vegetable broth")).toBe(matchKey("vegetable stock"));
  });

  it("lets a dressing cover its own name and counts its inputs for nutrition", async () => {
    await household("Ana");
    const week = await blankWeek();
    const dinner = at(week, 1, "dinner").id;
    await setDish(dinner, [["vinaigrette", 30, "g", 30]]);
    await make(await plan("Vinaigrette"));
    const state = await getPlanState(WEEK);
    expect(buying(state)).toEqual({});
    const meal = state.days[1].meals.find((entry) => entry.id === dinner)!;
    // Mostly olive oil, so far more than a plain vinaigrette lookup would give nothing for.
    expect(meal.macros!.totals.fat).toBeGreaterThan(18);
  });

  it("counts a cooked grain as its dry equivalent", async () => {
    await household("Ana");
    const week = await blankWeek();
    const dinner = at(week, 1, "dinner").id;
    await make(await plan("White rice"));
    await setDish(dinner, [["cooked white rice", 300, "g", 300]]);
    const state = await getPlanState(WEEK);
    const meal = state.days[1].meals.find((entry) => entry.id === dinner)!;
    // 100 g dry rice.
    expect(meal.macros!.totals.kcal).toBeCloseTo(365, 0);
  });

  it("counts prepped food toward use-by scoring", async () => {
    await household("Ana");
    await make(await plan("Quinoa"));
    const state = await generatePlan(WEEK);
    const prompts = mockAi.prompts.map((prompt) => prompt.input);
    expect(state.planned).toBe(true);
    expect(prompts.join()).toContain("cooked quinoa");
    expect(JSON.parse(prompts[0]).use_first).toContain("cooked quinoa");
  });
});

describe("the weight a batch came to sets its cooked-to-dry ratio", () => {
  /** Makes one batch of white rice (185 g dry, 555 g cooked) with this much dry rice in the pantry. */
  async function riceFrom(dry: number, extra: { yieldGrams?: number; take?: number } = {}) {
    await household("Ana");
    await stock(item("white rice", dry), item("salt", 100));
    const id = await plan("White rice");
    const preview = await makePreview(id);
    const takes = preview.lines.map((line) => ({
      itemId: line.itemId,
      qty: line.name === "white rice" && extra.take !== undefined ? extra.take : line.take,
    }));
    await make(id, { takes, ...(extra.yieldGrams && { yieldGrams: extra.yieldGrams }) });
    return (await named("cooked white rice")).madeFrom!;
  }
  const riceIn = (from: { inputs: PrepRecipe["inputs"] }) => from.inputs.find((input) => input.name === "white rice")!.grams;

  it("divides the weighed yield by what was used", async () => {
    const from = await riceFrom(1000, { yieldGrams: 480 });
    expect(from.ratio).toBeCloseTo(480 / 185, 6);
    expect(riceIn(from)).toBe(185);
  });

  it("uses an edited take, and expects that much less when it isn't weighed", async () => {
    const from = await riceFrom(1000, { take: 100 });
    expect(from).toMatchObject({ yieldGrams: 300, ratio: 3 });
    expect(riceIn(from)).toBe(100);
    expect((await amounts())["cooked white rice"]).toBe(300);
  });

  it("uses an edited take with the weighed yield", async () => {
    const from = await riceFrom(1000, { take: 200, yieldGrams: 500 });
    expect(from.ratio).toBe(2.5);
    expect(riceIn(from)).toBe(200);
  });

  it("counts a short pantry's take as the amount used, whatever the weight says", async () => {
    const from = await riceFrom(100, { yieldGrams: 290 });
    expect(from.ratio).toBeCloseTo(2.9, 6);
    expect(riceIn(from)).toBe(100);
  });

  it("does so even when the weight is far from usual", async () => {
    const much = await riceFrom(20, { yieldGrams: 540 });
    expect(much.ratio).toBe(27);
    expect(riceIn(much)).toBe(20);
  });

  it("counts the amount typed when more was used than the pantry had", async () => {
    const from = await riceFrom(100, { take: 185, yieldGrams: 500 });
    expect(from.ratio).toBeCloseTo(500 / 185, 6);
    expect(riceIn(from)).toBe(185);
    expect(await amounts()).not.toHaveProperty("white rice");
  });

  it("follows the amount taken from a short pantry when no weight is typed", async () => {
    expect(await riceFrom(100)).toMatchObject({ yieldGrams: 300, ratio: 3 });
  });

  it("counts the recipe's amount only when nothing of the main ingredient is taken", async () => {
    const from = await riceFrom(1000, { take: 0, yieldGrams: 500 });
    expect(from.ratio).toBeCloseTo(500 / 185, 6);
    expect(riceIn(from)).toBe(185);
  });

  it("weighs what was taken from an entry in pounds", async () => {
    await household("Ana");
    await stock(item("white rice", 907.2, { qty: 2, unit: "lb" }));
    const id = await plan("White rice");
    await make(id, { yieldGrams: 480 });
    expect((await named("cooked white rice")).madeFrom!.ratio).toBe(480 / 185);
  });

  it("converts each of two batches at its own ratio, and offers more only for what is short", async () => {
    await household("Ana");
    const week = await blankWeek();
    const dinner = at(week, 1, "dinner").id;
    await make(await plan("White rice"), { yieldGrams: 370 }); // 2 g cooked a gram dry
    await make(await plan("White rice"), { yieldGrams: 740 }); // 4 g cooked a gram dry
    // Two servings of 185 g dry: exactly the two batches.
    await setDish(dinner, [["rice", 185, "g", 185]]);
    expect(buying(await getPlanState(WEEK))).toEqual({});
    expect(template(await getPrepState(WEEK), "White rice").needed).toEqual({ grams: 1110, haveGrams: 1110, scale: 0 });
    const preview = await cookPreview(dinner);
    expect(preview.lines.map((line) => line.take).sort((a, b) => a - b)).toEqual([370, 740]);
    expect(preview.short).toEqual([]);
  });

  it("counts a protein by the weight of it that was used", async () => {
    await household("Ana");
    const week = await blankWeek();
    const [first, second] = [at(week, 1, "dinner").id, at(week, 2, "dinner").id];
    await stock(item("chicken thighs", 2000));
    const id = await plan("Chicken thighs");
    const preview = await makePreview(id);
    const listed = preview.main!.grams!;
    const takes = preview.lines.map((line) => ({
      itemId: line.itemId,
      qty: line.name === "chicken thighs" ? listed * 2 : line.take,
    }));
    await make(id, { takes, yieldGrams: 500 });
    await setDish(first, [["chicken thighs", listed * 2, "g", listed * 2]]);
    await setDish(second, [["cooked chicken thighs", 500, "g", 500]]);
    const state = await getPlanState(WEEK);
    const kcal = (day: number) => state.days[day].meals.find((meal) => meal.slot === "dinner")!.macros!.totals.kcal!;
    // All of the batch is all the raw chicken that went in, plus its oil and seasoning.
    expect(kcal(2)).toBeGreaterThanOrEqual(kcal(1) * 0.99);
    expect(kcal(2)).toBeLessThan(kcal(1) * 1.3);
  });

  it("counts a main ingredient taken through 'Used something else?', and not other food", async () => {
    await household("Ana");
    await stock(item("basmati rice", 1000), item("salt", 100), item("vegetable broth", 500), item("green beans", 300));
    const id = await plan("White rice");
    const preview = await makePreview(id);
    expect(preview.main).toMatchObject({ name: "white rice", short: true });
    expect(preview.main!.items.map((entry) => entry.name)).toEqual(["basmati rice"]);
    const taken = [...preview.lines, ...preview.others];
    const takes = taken.map((line) => ({ itemId: line.itemId, qty: line.name === "basmati rice" ? 300 : 0 }));
    await make(id, { takes, yieldGrams: 900 });
    expect((await named("basmati rice")).grams).toBe(700);
    expect((await named("cooked white rice")).madeFrom).toMatchObject({ ratio: 3 });
  });

  it("adds what is taken in place of the main ingredient to what is taken of it", async () => {
    await household("Ana");
    await stock(item("white rice", 100), item("farro", 500), item("salt", 100));
    const id = await plan("White rice");
    const preview = await makePreview(id);
    const farro = preview.others.find((entry) => entry.name === "farro")!;
    const takes = [...preview.lines.map((line) => ({ itemId: line.itemId, qty: line.take })), { itemId: farro.itemId, qty: 85 }];
    await make(id, { takes, yieldGrams: 555 });
    expect((await named("cooked white rice")).madeFrom!.ratio).toBe(3);
  });

  describe("ready-to-eat food taken for the main ingredient", () => {
    /** Makes black beans with these pantry entries all taken, and returns what the batch records. */
    async function beansFrom(entries: ItemDraft[], yieldGrams: number, take: Record<string, number> = {}) {
      await household("Ana");
      await stock(...entries, item("salt", 100));
      const id = await plan("Black beans");
      const preview = await makePreview(id);
      const all = [...preview.lines, ...preview.others];
      const takes = Object.entries(take).map(([name, qty]) => ({ itemId: all.find((line) => line.name === name)!.itemId, qty }));
      const dry = preview.lines.filter((line) => line.name === "black beans" && !(line.name in take));
      await make(id, { takes: [...dry.map((line) => ({ itemId: line.itemId, qty: line.take })), ...takes], yieldGrams });
      return { from: (await named("cooked black beans")).madeFrom!, preview };
    }
    const TABLE = 2.3;

    it("counts cans as their weight over the table's ratio, not as dry weight", async () => {
      const { from } = await beansFrom([item("canned black beans", 850, { qty: 2, unit: "can" })], 850, { "canned black beans": 2 });
      expect(from.ratio).toBeCloseTo(TABLE, 1);
    });

    it("counts a can added to dry beans at the table's ratio", async () => {
      const { from } = await beansFrom(
        [item("black beans", 100), item("canned black beans", 425, { qty: 1, unit: "can" })],
        655,
        { "black beans": 100, "canned black beans": 1 },
      );
      expect(from.ratio).toBeCloseTo(655 / (100 + 425 / TABLE), 1);
      expect(from.ratio).toBeGreaterThan(2);
    });

    it("counts refried, baked, jarred and precooked forms the same way", async () => {
      for (const name of ["refried beans", "baked beans", "jarred black beans", "precooked black beans", "frozen black beans"]) {
        await (await getDb()).delete(pantryItems);
        await (await getDb()).delete(prepBatches);
        const { from } = await beansFrom([item(name, 450)], 450, { [name]: 450 });
        expect(from.ratio, name).toBeCloseTo(TABLE, 1);
      }
    });

    it("starts the weight field from the dry weight a can stands for", async () => {
      const { preview } = await beansFrom([item("canned black beans", 425, { qty: 1, unit: "can" })], 425, { "canned black beans": 1 });
      const entry = preview.main!.items.find((one) => one.name === "canned black beans")!;
      expect(entry).toMatchObject({ ready: true });
      expect(entry.gramsEach).toBeCloseTo(425 / TABLE, 0);
    });

    it("leaves a raw protein's frozen form alone, and counts cured meat as cooked", async () => {
      await household("Ana");
      await stock(item("frozen chicken thighs", 907), item("bacon", 100), item("salt", 100));
      const preview = await makePreview(await plan("Chicken thighs"));
      const items = Object.fromEntries(preview.main!.items.map((one) => [one.name, one.ready]));
      expect(items).toMatchObject({ "frozen chicken thighs": false, bacon: true });
    });
  });

  describe("the other inputs count as the amount taken", () => {
    const DRESSING = ["plain yogurt", "parsley", "lemon juice", "garlic", "salt"];
    async function dressingFrom(yogurt: number, extra: { yieldGrams?: number } = {}) {
      await household("Ana");
      await stock(...DRESSING.map((name) => item(name, name === "plain yogurt" ? yogurt : 100)));
      const id = await plan("Yogurt herb dressing");
      const preview = await makePreview(id);
      await make(id, { takes: preview.lines.map((line) => ({ itemId: line.itemId, qty: line.take })), ...extra });
      return { preview, made: await named("yogurt herb dressing") };
    }
    const yogurtIn = (made: { madeFrom?: { inputs: PrepRecipe["inputs"] } | null }) =>
      made.madeFrom!.inputs.find((input) => input.name === "plain yogurt")!.grams!;

    it("records what was taken, and starts the weight from it", async () => {
      const { preview, made } = await dressingFrom(100);
      expect(yogurtIn(made)).toBe(100);
      expect(made.grams).toBe(Math.round(preview.yieldGrams - (preview.parts.find((part) => part.name === "plain yogurt")!.grams - 100)));
      expect(made.grams).toBe(made.madeFrom!.yieldGrams);
    });

    it("keeps the recipe's amounts when the pantry has all of it", async () => {
      const { preview, made } = await dressingFrom(1000);
      expect(made.grams).toBe(preview.yieldGrams);
      expect(yogurtIn(made)).toBe(preview.parts.find((part) => part.name === "plain yogurt")!.grams);
    });

    it("does the same for a roasted mix and a ferment short of a vegetable", async () => {
      await household("Ana");
      await stock(item("broccoli", 226.8), item("bell pepper", 300), item("red onion", 150), item("cabbage", 453.6), item("salt", 100));
      const mixId = await plan("Sheet-pan vegetables");
      const mix = await makePreview(mixId);
      const broccoli = mix.parts.find((part) => part.name === "broccoli")!;
      expect(broccoli.yieldGrams).toBeGreaterThan(0);
      const full = mix.yieldGrams;
      await make(mixId, { takes: mix.lines.map((line) => ({ itemId: line.itemId, qty: line.take })) });
      const made = (await named("sheet-pan vegetables")).madeFrom!;
      expect(made.inputs.find((input) => input.name === "broccoli")!.grams).toBeCloseTo(226.8, 1);
      expect(made.yieldGrams).toBeCloseTo(full - broccoli.yieldGrams / 2, 0);
      const krautId = await plan("Sauerkraut");
      const kraut = await makePreview(krautId);
      await make(krautId, { takes: kraut.lines.map((line) => ({ itemId: line.itemId, qty: line.take })) });
      const cabbage = (await named("sauerkraut")).madeFrom!;
      expect(cabbage.inputs.find((input) => input.name === "cabbage")!.grams).toBeCloseTo(453.6, 1);
      expect(cabbage.yieldGrams).toBeLessThan(kraut.yieldGrams);
    });

    it("counts a typed weight over what actually went in", async () => {
      const { made } = await dressingFrom(100, { yieldGrams: 138 });
      expect(yogurtIn(made)).toBe(100);
      const week = await blankWeek();
      const dinner = at(week, 1, "dinner");
      const servings = (await getPlanState(WEEK)).days[1].meals.find((meal) => meal.id === dinner.id)!.servings;
      await setDish(dinner.id, [["yogurt herb dressing", 100 / servings, "g", 100 / servings]]);
      const kcal = (await getPlanState(WEEK)).days.flatMap((day) => day.meals).find((meal) => meal.id === dinner.id)!.macros!.totals.kcal!;
      // 100 g of yogurt in 138 g of dressing, not 245 g.
      expect(kcal).toBeLessThan((100 / 138) * 97 * 1.1);
    });
  });

  describe("cooked food that batch prep didn't make", () => {
    /** A batch that came to 740 g from 185 g (4 g a gram), then eaten up, and 300 g of bought cooked rice. */
    async function withBoughtRice() {
      await household("Ana");
      await stock(item("white rice", 185), item("salt", 100));
      await make(await plan("White rice"), { yieldGrams: 740 });
      return { batch: await named("cooked white rice") };
    }
    const kcalOf = (state: PlanState, id: number) =>
      state.days.flatMap((day) => day.meals).find((meal) => meal.id === id)!.macros!.totals.kcal!;

    it("is converted at the table's ratio when shopping, not at the batch's", async () => {
      const { batch } = await withBoughtRice();
      await stock(item("cooked white rice", 300));
      const week = await blankWeek();
      const dinner = at(week, 1, "dinner");
      const servings = (await getPlanState(WEEK)).days[1].meals.find((meal) => meal.id === dinner.id)!.servings;
      // 185 g dry from the batch and 100 g from the bought rice (300 g at 3) cover 285 g.
      await setDish(dinner.id, [["rice", 285 / servings, "g", 285 / servings]]);
      expect(buying(await getPlanState(WEEK))).toEqual({});
      await setDish(dinner.id, [["rice", 300 / servings, "g", 300 / servings]]);
      expect(buying(await getPlanState(WEEK))).toEqual({ rice: [15, "g"] });
      expect(batch.madeFrom!.ratio).toBe(4);
    });

    it("is taken from at the table's ratio when cooking", async () => {
      await household("Ana");
      const week = await blankWeek();
      const dinner = at(week, 1, "dinner");
      const servings = (await getPlanState(WEEK)).days[1].meals.find((meal) => meal.id === dinner.id)!.servings;
      await stock(item("cooked white rice", 300));
      await setDish(dinner.id, [["rice", 50 / servings, "g", 50 / servings]]);
      expect((await cookPreview(dinner.id)).lines.map((line) => [line.name, line.take])).toEqual([["cooked white rice", 150]]);
    });

    it("is counted at the table's ratio for nutrition, while the batch is counted at its own", async () => {
      await withBoughtRice();
      const week = await blankWeek();
      const dinner = at(week, 1, "dinner").id;
      await setDish(dinner, [["cooked white rice", 740, "g", 740]]);
      // The batch is in the pantry: all 740 g is the 185 g dry that went in.
      const withBatch = kcalOf(await getPlanState(WEEK), dinner);
      await (await getDb()).delete(pantryItems).where(eq(pantryItems.name, "cooked white rice"));
      await stock(item("cooked white rice", 740));
      // Only bought rice is left, which is 740 / 3 g dry.
      const bought = kcalOf(await getPlanState(WEEK), dinner);
      expect(bought / withBatch).toBeCloseTo(4 / 3, 1);
    });
  });
});

/** A household where Sam can't have sesame, with a dressing that hides its tahini. */
async function sesame() {
  const [sam] = await household("Sam");
  await addRules(sam, "sesame", "allergy");
  const state = await getPrepState(WEEK);
  const original = template(state, "Lemon tahini dressing");
  await createTemplate(WEEK, draft(original, { name: "House dressing", yieldGrams: null }));
  return sam;
}

const HIDDEN: Line[] = [
  ["lettuce", 50, "g", 50],
  ["house dressing", 30, "g", 30],
];

describe("hard rules follow the contents", () => {
  it("warns on the Prep screen", async () => {
    await sesame();
    const state = await getPrepState(WEEK);
    expect(template(state, "House dressing").breaks.join()).toMatch(/Sam.*Sesame.*tahini/i);
    expect(template(state, "Vinaigrette").breaks).toEqual([]);
  });

  it("hides a planned meal that uses a renamed tahini dressing", async () => {
    await sesame();
    const week = await blankWeek();
    const dinner = at(week, 1, "dinner").id;
    await make(await plan("House dressing"));
    await setDish(dinner, HIDDEN, "Green salad");
    const meal = (await getPlanState(WEEK)).days[1].meals.find((entry) => entry.id === dinner)!;
    expect(meal.state).toBe("needs_pick");
    expect(meal.title).toBeNull();
    expect(meal.problem).toMatch(/prepped food/);
    await expect(cookMeal(dinner)).rejects.toThrow();
  });

  it("still catches it after the pantry entry is renamed and used up, and the template deleted", async () => {
    await sesame();
    const id = await plan("House dressing");
    await make(id);
    const made = await named("house dressing");
    await updateItem(made.id, { name: "green stuff" });
    await (await getDb()).delete(pantryItems);
    await deleteTemplate(WEEK, template(await getPrepState(WEEK), "House dressing").id);

    for (const name of ["green stuff", "house dressing"]) {
      const book = await loadPrepBook();
      const [ideas] = await askedFor(name, book);
      expect(ideas.safe).toEqual([]);
    }
  });

  it("catches a generic name the pantry's prepped food would cover", async () => {
    const [sam] = await household("Sam");
    await addRules(sam, "chicken", "allergy");
    await stock(item("chicken bones", 2000), item("salt", 100), item("onion", 400), item("carrots", 400), item("celery", 400));
    const rice = template(await getPrepState(WEEK), "White rice");
    const stocky = rice.inputs.map((input) => (input.name === "water" ? { ...input, name: "chicken stock" } : input));
    await updateTemplate(WEEK, rice.id, draft(rice, { inputs: stocky }));
    await make(await plan("White rice"));
    const week = await blankWeek();
    const dinner = at(week, 1, "dinner").id;
    await setDish(dinner, [["rice", 80, "g", 80]], "Plain rice");
    const meal = (await getPlanState(WEEK)).days[1].meals.find((entry) => entry.id === dinner)!;
    expect(meal.state).toBe("needs_pick");
  });

  it("never plans, offers or swaps in a meal using it", async () => {
    await sesame();
    await make(await plan("House dressing"));
    const rows = async () => (await getDb()).select().from(planMeals);
    const clean = async () => {
      const state = await getPlanState(WEEK);
      const stored = await rows();
      const text = JSON.stringify([
        state.days,
        state.shopping,
        stored.map((row) => [row.idea, row.alternates]),
      ]).toLowerCase();
      expect(text).not.toMatch(/house dressing|tahini/);
    };

    // The planner is told to use up what is in the pantry, and the mock does just that.
    await generatePlan(WEEK);
    await clean();
    await replanWeek(WEEK);
    await clean();
    const dinner = at(await getPlanState(WEEK), 1, "dinner");
    for (const name of ["House dressing", "Pears", "Apples"]) {
      await (await getDb()).insert(libraryCards).values({
        title: name, sourceType: "manual", ingredients: [{ name, qty: 100, unit: "g", grams: 100, query: name }],
        cookMinutes: 10, tags: [], sourceLines: [], mealTypes: ["dinner"],
      });
    }
    await swapMeal(dinner.id);
    await swapMeal(dinner.id);
    await clean();
  });

  it("would otherwise plan it, so the check above means something", async () => {
    await household("Sam");
    const original = template(await getPrepState(WEEK), "Lemon tahini dressing");
    await createTemplate(WEEK, draft(original, { name: "House dressing", yieldGrams: null }));
    await make(await plan("House dressing"));
    await generatePlan(WEEK);
    expect(JSON.stringify((await getPlanState(WEEK)).days)).toContain("house dressing");
  });

  it("refuses an AI idea that names it", async () => {
    await sesame();
    await make(await plan("House dressing"));
    const [ideas] = await askedFor("house dressing", await loadPrepBook());
    expect(ideas.safe).toEqual([]);
    expect(ideas.rejected.length).toBeGreaterThan(0);
  });

  it("keeps the contents with a cooked meal for its leftover lunch", async () => {
    const [ana, bo] = await household("Ana", "Bo");
    const week = await blankWeek();
    const dinner = at(week, 1, "dinner").id;
    const lunch = at(week, 2, "lunch").id;
    await make(await plan("Lemon tahini dressing"));
    await setDish(dinner, [["lettuce", 50, "g", 50]], "Green salad");
    const dressing = await named("lemon tahini dressing");
    await cookMeal(dinner, { takes: [{ itemId: dressing.id, qty: dressing.qty! }] });
    expect((await listPantry()).some((entry) => entry.name === "lemon tahini dressing")).toBe(false);

    // A rule added afterwards still sees what went into the dinner.
    await addRules(bo, "sesame", "allergy");
    const state = await getPlanState(WEEK);
    expect(state.days[2].meals.find((entry) => entry.id === lunch)!.state).toBe("needs_pick");
    await expect(eatLeftovers(lunch)).rejects.toThrow();
    const diary = await getDiary(addDays(WEEK, 1), bo);
    expect(diary.entries[0].title).toBe("A planned meal");
    expect((await getDiary(addDays(WEEK, 1), ana)).entries[0].title).toBe("Green salad");
    await (await getDb()).delete(intakeLogs);
  });

  it("warns in the cooking preview before something unsafe is added by hand", async () => {
    await sesame();
    const week = await blankWeek();
    const dinner = at(week, 1, "dinner").id;
    await setDish(dinner, [["lettuce", 50, "g", 50]]);
    await make(await plan("House dressing"));
    const preview = await cookPreview(dinner);
    expect(preview.others.find((entry) => entry.name === "house dressing")!.warning).toMatch(/tahini/);
  });
});

/** One AI answer offering a salad with this ingredient, for a slot with Sam's rules. */
async function askedFor(name: string, book: Awaited<ReturnType<typeof loadPrepBook>>) {
  const person = (await listPeople())[0];
  const option = {
    title: "Green salad",
    summary: "A simple salad.",
    cuisine: "French",
    cook_minutes: 10,
    ingredients: [{ name, qty: 30, unit: "g", grams: 30, query: name }],
  };
  const slot = { index: 0, day: "Monday", meal: "dinner" as const, servings: 1, rules: ["sesame"], likes: [], dislikes: [], eating_style: [], rejected: [], max_minutes: 60 };
  mockAi.setResponse("plan-meals", { slots: [{ index: 0, options: [option] }] });
  const request = { week_start: WEEK, pantry: [], use_first: [name], planned: [], avoid: [], slots: [slot], round: 1 };
  return askForIdeas(request, [], [person.hardRules], book);
}

describe("call budgets", () => {
  it("makes no AI calls, and repeating an action makes no new external calls", async () => {
    await household("Ana");
    await stock(item("white rice", 5000), item("salt", 100));
    await getPrepState(WEEK);
    resetCallCounters();

    const first = await plan("White rice");
    await make(first);
    expect(callCounters.ai.count()).toBe(0);
    expect(callCounters.nutrition.count()).toBeGreaterThan(0);

    resetCallCounters();
    await undoBatch(WEEK, first);
    await make(first);
    const second = await plan("White rice", 2);
    await scaleBatch(WEEK, second, 1);
    await make(second);
    await getPlanState(WEEK);
    await getPrepState(WEEK);
    expect([callCounters.ai.count(), callCounters.nutrition.count()]).toEqual([0, 0]);
  });
});
