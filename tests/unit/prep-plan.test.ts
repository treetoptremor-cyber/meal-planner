// Phase 9 additions: planning the week around preps (dates, hard rules, call budgets), cooking
// methods, and the protein, roasted, pickle and ferment preps.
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
import { addPerson, addRules, listPeople, updateSettings } from "@/lib/household/store";
import { addDays } from "@/lib/pantry/amounts";
import { addItems, listPantry } from "@/lib/pantry/store";
import type { ItemDraft } from "@/lib/pantry/types";
import { cookPreview } from "@/lib/plan/cook";
import { generatePlan, getPlanState, replanWeek, setWeekPrep, swapMeal, updateMeal } from "@/lib/plan/store";
import type { MealView, PlanState, WeekPrepView } from "@/lib/plan/types";
import { saltShare, safetyNote, warningFor } from "@/lib/prep/safety";
import { coverKeys, scaled, starterRecipe, withMain, withMethod, withSwap } from "@/lib/prep/recipe";
import {
  complete,
  getPrepChoices,
  getPrepState,
  makeBatch,
  makePreview,
  planBatch,
  setPrepDay,
  updateTemplate,
} from "@/lib/prep/store";
import { STARTERS } from "@/lib/prep/table";
import type { PrepState, TemplateDraft, TemplateView } from "@/lib/prep/types";

const WEEK = "2026-12-14";
const day = (offset: number) => addDays(WEEK, offset);

beforeEach(async () => {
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

async function household(...members: [name: string, allergy?: string][]) {
  for (const [name] of members) await addPerson(name);
  const saved = await listPeople();
  for (const [index, [, rule]] of members.entries()) if (rule) await addRules(saved[index].id, rule, "allergy");
  return (await listPeople()).map((person) => person.id);
}

async function card(title: string, ingredients: string[], mealTypes: ("breakfast" | "lunch" | "dinner")[] = ["dinner"]) {
  await (await getDb()).insert(libraryCards).values({
    title,
    summary: "",
    sourceUrl: `https://cards.example.com/${title.replace(/\W+/g, "-").toLowerCase()}`,
    sourceType: "blog",
    ingredients: ingredients.map((name) => ({ name, qty: 100, unit: "g" as const, grams: 100, query: name })),
    tags: [],
    cuisine: null,
    cookMinutes: 25,
    mealTypes,
    sourceLines: [],
    partial: false,
  });
}

/** Seven dinners (and three breakfasts) with nothing in common with what the tests prep. */
async function plainLibrary() {
  for (const [title, food] of [
    ["Salmon greens", "salmon"],
    ["Turkey pasta", "ground turkey"],
    ["Beef potatoes", "ground beef"],
    ["Egg toast", "bread"],
    ["Pork noodles", "pork"],
    ["Shrimp corn", "shrimp"],
    ["Squash soup", "butternut squash"],
  ]) {
    await card(title, [food, "spinach"]);
  }
  // Three breakfasts, so the mornings are covered without the AI.
  await card("Plain oats", ["rolled oats", "banana"], ["breakfast"]);
  await card("Plain eggs", ["eggs", "bread"], ["breakfast"]);
  await card("Plain yogurt", ["yogurt", "blueberries"], ["breakfast"]);
}

const template = async (name: string): Promise<TemplateView> =>
  (await getPrepState(WEEK)).templates.find((entry) => entry.name === name)!;

/** Plans a batch of a template for a day of the week and returns its id. */
async function prep(name: string, on = 0, week = WEEK): Promise<number> {
  const state: PrepState = await planBatch(week, (await template(name)).id, 1, addDays(week, on));
  return Math.max(...state.batches.filter((batch) => batch.status === "planned").map((batch) => batch.id));
}

/** A template as the editor would send it back. */
const draftOf = ({ name, kind, method, mainInput, inputs, yieldGrams, minutes, readyDays, fridgeDays, freezerDays, note }: TemplateView): TemplateDraft =>
  ({ name, kind, method, mainInput, inputs, yieldGrams, minutes, readyDays, fridgeDays, freezerDays, note });

const make = (id: number, today = WEEK) => makeBatch(WEEK, id, { storage: "fridge", today });

const stock = (name: string, grams: number) =>
  addItems(
    [{ name, category: "other", kind: "tracked", qty: grams, unit: "g", grams, status: "in", useBy: null } as ItemDraft],
    "manual",
  );

const meals = (state: PlanState) => state.days.flatMap((entry) => entry.meals);
const at = (state: PlanState, offset: number, slot: "lunch" | "dinner"): MealView =>
  state.days[offset].meals.find((meal) => meal.slot === slot)!;
const report = (state: PlanState, id: number): WeekPrepView => state.preps.find((entry) => entry.id === id)!;
const eats = (meal: MealView, text: RegExp) =>
  meal.ingredients.some((item) => text.test(item.name)) || text.test(meal.title ?? "");
const aiCallsMade = () => callCounters.ai.count();

/** Every meal using a prep is on a day it can be eaten. */
function inTime(entry: WeekPrepView) {
  expect(entry.meals.length, `${entry.name} is used`).toBeGreaterThan(0);
  for (const meal of entry.meals) {
    if (entry.from) expect(meal.date >= entry.from, `${entry.name} on ${meal.date}, from ${entry.from}`).toBe(true);
    if (entry.until) expect(meal.date <= entry.until, `${entry.name} on ${meal.date}, until ${entry.until}`).toBe(true);
  }
}

describe("planning around preps with an empty library", () => {
  it("uses every safe prep in time within the call budget, and names the ones that can't be", async () => {
    await household(["Ana"], ["Sam", "sesame"]);
    await stock("chickpeas", 2000);
    const chickpeas = await prep("Chickpeas");
    await make(chickpeas);
    const rice = await prep("White rice");
    const chicken = await prep("Chicken thighs", 1);
    const roast = await prep("Sheet-pan vegetables", 2);
    const pickle = await prep("Pickled red onion");
    const kraut = await prep("Sauerkraut");
    const tahini = await prep("Lemon tahini dressing");
    resetCallCounters();

    const state = await generatePlan(WEEK, undefined, { today: WEEK });
    expect(aiCallsMade()).toBeGreaterThanOrEqual(1);
    expect(aiCallsMade()).toBeLessThanOrEqual(2);

    for (const id of [chickpeas, rice, chicken, roast, pickle]) inTime(report(state, id));
    expect(report(state, kraut).meals).toEqual([]);
    expect(report(state, kraut).problem).toMatch(/^Not ready until Jan 4, 2027/);
    expect(report(state, tahini).meals).toEqual([]);
    expect(report(state, tahini).problem).toContain("isn't safe for Sam");
    expect(meals(state).filter((meal) => eats(meal, /tahini|dressing|sauerkraut/i))).toEqual([]);

    // The AI was never offered the unsafe or unready ones.
    const asked = mockAi.prompts.map((prompt) => JSON.parse(prompt.input));
    const offered = asked.flatMap((request) => (request.preps ?? []).map((entry: { name: string }) => entry.name));
    expect(offered).toContain("cooked white rice");
    expect(offered.join(" ")).not.toMatch(/tahini|sauerkraut/);

    // Each meal says what it uses.
    const marked = meals(state).filter((meal) => meal.preps.includes("cooked white rice"));
    expect(marked.length).toBeGreaterThan(0);
    for (const meal of marked) expect(meal.date <= report(state, rice).until!).toBe(true);
  });

  it("asks once more, for one slot, when no idea used a prep", async () => {
    await household(["Ana"]);
    const dressing = await prep("Vinaigrette");
    resetCallCounters();
    const plain = (title: string) => ({
      title,
      summary: "A simple dish.",
      cuisine: null,
      cook_minutes: 20,
      ingredients: [{ name: "potatoes", qty: 100, unit: "g", grams: 100, query: "potatoes" }],
    });
    const answer = (prompt: AiPrompt) => {
      const { slots, round } = JSON.parse(prompt.input) as { slots: { index: number }[]; round: number };
      return {
        slots: slots.map(({ index }) => ({
          index,
          options: [0, 1, 2].map((option) => {
            const dish = plain(`Dish ${round}-${index}-${option}`);
            if (round === 2 && option === 1) dish.ingredients[0].name = "vinaigrette";
            return dish;
          }),
        })),
      };
    };
    mockAi.setResponse("plan-meals", answer);
    const state = await generatePlan(WEEK);
    expect(aiCallsMade()).toBe(2);
    expect(JSON.parse(mockAi.prompts[1].input).slots).toHaveLength(1);
    inTime(report(state, dressing));
  });
});

describe("planning around preps with a library", () => {
  it("places cards that use a prep while it keeps, with one call that writes nothing", async () => {
    await household(["Ana"]);
    await plainLibrary();
    await card("Rice bowl", ["rice", "carrots"]);
    await card("Chickpea salad", ["chickpeas", "cucumber"]);
    // Made on Thursday and good for 3 days in the fridge.
    const rice = await prep("White rice", 3);
    const chickpeas = await prep("Chickpeas", 0);
    resetCallCounters();

    const state = await generatePlan(WEEK);
    expect(aiCallsMade()).toBe(1);
    expect(meals(state).filter((meal) => meal.slot === "dinner" && meal.source === "ai")).toEqual([]);
    inTime(report(state, rice));
    inTime(report(state, chickpeas));
    expect(report(state, rice)).toMatchObject({ from: day(3), until: day(6) });
  });

  it("asks the AI to write one meal for a prep no card uses, and keeps the cards if it fails", async () => {
    await household(["Ana"]);
    await plainLibrary();
    const dressing = await prep("Vinaigrette");
    resetCallCounters();
    const state = await generatePlan(WEEK);
    expect(aiCallsMade()).toBeLessThanOrEqual(2);
    expect(aiCallsMade()).toBeGreaterThanOrEqual(1);
    const asked = JSON.parse(mockAi.prompts[0].input) as {
      preps: { name: string; needed: boolean }[];
      slots: { write?: boolean }[];
    };
    expect(asked.preps).toEqual([expect.objectContaining({ name: "vinaigrette", needed: true })]);
    // The library fills every slot, so no slot as such is to be written.
    expect(asked.slots.filter((slot) => slot.write)).toEqual([]);
    inTime(report(state, dressing));
    expect(meals(state).filter((meal) => meal.source === "ai" && meal.kind === "idea")).toHaveLength(1);

    const next = day(7);
    const second = await prep("Vinaigrette", 0, next);
    mockAi.setResponse("plan-meals", { slots: "nothing usable" });
    const following = await generatePlan(next);
    expect(meals(following).every((meal) => meal.state === "ready")).toBe(true);
    expect(following.note).toContain("The AI didn't answer");
    expect(report(following, second).problem).toContain("No meal uses it yet");
  });

  it("still hands the AI a slot when another prep can't be used this week", async () => {
    await household(["Ana"]);
    await plainLibrary();
    const kraut = await prep("Sauerkraut");
    const dressing = await prep("Vinaigrette", 2);
    const state = await generatePlan(WEEK);
    inTime(report(state, dressing));
    expect(report(state, kraut).meals).toEqual([]);
    expect(report(state, kraut).problem).toContain("Not ready until");
  });

  it("never picks a card that would use a prep someone eating can't have", async () => {
    const [, sam] = await household(["Ana"], ["Sam", "sesame"]);
    await plainLibrary();
    await card("Dressed greens", ["lemon tahini dressing", "spinach"]);
    const tahini = await prep("Lemon tahini dressing");
    const state = await generatePlan(WEEK);
    expect(report(state, tahini).meals).toEqual([]);
    expect(meals(state).filter((meal) => eats(meal, /tahini|dressed/i))).toEqual([]);

    // Only where Sam isn't eating, and isn't eating the leftovers either, may it go.
    const everyoneElse = (await listPeople()).map((person) => person.id).filter((id) => id !== sam);
    await updateMeal(at(state, 1, "dinner").id, { attendees: everyoneElse });
    await updateMeal(at(state, 2, "lunch").id, { attendees: everyoneElse });
    const again = await replanWeek(WEEK);
    expect(report(again, tahini).meals.map((meal) => [meal.date, meal.slot])).toContainEqual([day(1), "dinner"]);
    for (const meal of meals(again)) {
      if (meal.eaters.includes(sam)) expect(eats(meal, /tahini|dressed/i), `${meal.date} ${meal.slot}`).toBe(false);
    }
  });

  it("keeps favoring a prep on swaps and re-plans, until told to leave it out", async () => {
    await household(["Ana"]);
    await plainLibrary();
    await card("Rice bowl", ["rice", "carrots"]);
    await card("Rice soup", ["rice", "celery"]);
    const rice = await prep("White rice");
    let state = await generatePlan(WEEK);
    const usingRice = () => meals(state).filter((meal) => meal.kind === "idea" && eats(meal, /^rice$/));
    expect(usingRice().length).toBeGreaterThan(0);

    // Isolate prep ranking from the higher-priority stored picks.
    await (await getDb()).update(planMeals).set({ altCards: [], lunchPicks: [] });
    // Leave just one rice meal, then swap it: the replacement uses the rice too, if one can.
    for (const meal of usingRice().slice(1)) state = await swapMeal(meal.id);
    const [last] = usingRice();
    if (last && usingRice().length === 1) {
      state = await swapMeal(last.id);
      expect(report(state, rice).meals.length).toBeGreaterThan(0);
    }
    state = await replanWeek(WEEK);
    inTime(report(state, rice));

    state = await setWeekPrep(WEEK, rice, false);
    expect(report(state, rice)).toMatchObject({ leftOut: true, problem: null });
    state = await setWeekPrep(WEEK, rice, true);
    expect(report(state, rice).leftOut).toBe(false);
  });

  it("offers the week's preps, moves an earlier one forward on its day, and skips an unticked one", async () => {
    await household(["Ana"]);
    const earlier = await prep("Quinoa", 0, day(-7));
    const here = await prep("White rice", 2);
    const choices = await getPrepChoices(WEEK);
    expect(choices.planned.map((choice) => [choice.batchId, choice.onThisWeek])).toEqual([
      [earlier, false],
      [here, true],
    ]);
    const state = await generatePlan(WEEK, undefined, { preps: { use: [{ id: earlier, day: day(3) }], skip: [here] } });
    expect(report(state, earlier)).toMatchObject({ from: day(3), leftOut: false });
    inTime(report(state, earlier));
    expect(report(state, here).leftOut).toBe(true);
    const [moved] = await (await getDb()).select().from(prepBatches).where(eq(prepBatches.id, earlier));
    expect(moved).toMatchObject({ weekStart: WEEK, prepDate: day(3) });
  });

  it("counts a planned prep only from its day and while it keeps, on the shopping list too", async () => {
    await household(["Ana"]);
    await plainLibrary();
    const rice = await prep("White rice", 4);
    const state = await generatePlan(WEEK, undefined, { preps: { use: [], skip: [rice] } });
    const monday = at(state, 0, "dinner");
    const dish = {
      title: "Plain rice",
      summary: "",
      cuisine: null,
      cookMinutes: 20,
      ingredients: [{ name: "rice", qty: 80, unit: "g" as const, grams: 80, query: "rice" }],
      extra: [],
      partial: false,
      sourceUrl: null,
      sourceType: null,
    };
    const set = (id: number) =>
      getDb().then((db) => db.update(planMeals).set({ cardId: null, source: "ai", idea: dish }).where(eq(planMeals.id, id)));
    await set(monday.id);
    let after = await getPlanState(WEEK);
    // Monday is before the rice is made, so it has to be bought.
    expect(after.shopping.some((line) => /rice/.test(line.name))).toBe(true);
    expect(at(after, 0, "dinner").preps).toEqual([]);

    after = await setPrepDay(WEEK, rice, WEEK).then(() => getPlanState(WEEK));
    expect(at(after, 0, "dinner").preps).toEqual(["cooked white rice"]);
  });
});

describe("cooking methods", () => {
  it("switching rice and beans between methods updates the water, time and yield", () => {
    const rice = starterRecipe(STARTERS.find((entry) => entry.name === "White rice")!);
    const water = (recipe: typeof rice) => recipe.inputs.find((input) => input.name === "water")!.grams;
    expect(rice.method).toBe("stovetop");
    const pressure = withMethod(rice, "pressure_cooker");
    const cooker = withMethod(rice, "rice_cooker");
    expect([water(rice), water(pressure), water(cooker)]).toEqual([463, 259, 315]);
    expect([rice.minutes, pressure.minutes, cooker.minutes]).toEqual([25, 20, 30]);
    expect(pressure.yieldGrams).not.toBe(rice.yieldGrams);
    expect(withMethod(rice, "oven")).toBe(rice);

    const beans = starterRecipe(STARTERS.find((entry) => entry.name === "Black beans")!);
    const quick = withMethod(beans, "pressure_cooker");
    expect([beans.minutes, quick.minutes]).toEqual([90, 55]);
    expect(water(quick)).toBeLessThan(water(beans)!);
    // Another bean keeps the method and takes that method's figures.
    expect(withMain(quick, "chickpeas")).toMatchObject({ method: "pressure_cooker", minutes: 70 });
  });

  it("starts with what the household has, and follows it until a starter is changed", async () => {
    await household(["Ana"]);
    expect((await template("White rice")).method).toBe("stovetop");
    await updateSettings({ equipment: ["Stovetop", "Oven", "Pressure cooker", "Rice cooker"] });
    const rice = await template("White rice");
    expect(rice).toMatchObject({ method: "rice_cooker", minutes: 30 });
    expect(rice.methods).toEqual(["rice_cooker", "stovetop", "pressure_cooker"]);
    expect(await template("Black beans")).toMatchObject({ method: "pressure_cooker", minutes: 55 });
    expect(await template("Chicken thighs")).toMatchObject({ method: "oven" });

    const saved = await updateTemplate(WEEK, rice.id, { ...draftOf(rice), method: "stovetop", yieldGrams: null });
    expect(saved.templates.find((entry) => entry.id === rice.id)).toMatchObject({ method: "stovetop", yieldGrams: 555 });
    // Changed by hand, it stays as it was changed.
    expect((await template("White rice")).method).toBe("stovetop");
    expect(() => complete({ ...draftOf(rice), method: "oven" })).toThrow(/doesn't suit/);
  });
});

describe("proteins, roasted vegetables, pickles and ferments", () => {
  const NEW = ["Chicken thighs", "Sheet-pan vegetables", "Pickled cucumbers", "Sauerkraut"];

  it("can each be planned and made, and the ferment waits until it is ready", async () => {
    await household(["Ana"]);
    for (const [name, grams] of [
      ["chicken thighs", 2000],
      ["broccoli", 2000],
      ["cucumbers", 2000],
      ["cabbage", 2000],
    ] as const) {
      await stock(name, grams);
    }
    const ids = [];
    for (const name of NEW) ids.push(await prep(name));
    expect((await makePreview(ids[3])).readyDays).toBe(21);
    for (const id of ids) await make(id);

    const pantry = await listPantry();
    const named = (name: string) => pantry.find((item) => item.name === name)!;
    expect(named("cooked chicken thighs").useBy).toBe(day(3));
    expect(named("sheet-pan vegetables").madeFrom!.contents).toContain("broccoli");
    expect(named("pickled cucumbers")).toMatchObject({ useBy: day(14), category: "produce" });
    expect(named("sauerkraut")).toMatchObject({ useBy: day(21 + 60) });
    expect(named("sauerkraut").madeFrom).toMatchObject({ madeOn: WEEK, readyOn: day(21) });

    const state = await generatePlan(WEEK);
    for (const id of ids.slice(0, 3)) inTime(report(state, id));
    expect(report(state, ids[3])).toMatchObject({ meals: [], problem: "Not ready until Jan 4, 2027, so no meal this week can use it." });
    expect(meals(state).filter((meal) => eats(meal, /kraut/))).toEqual([]);

    // A meal naming it early: it isn't taken, and it is on the list instead.
    const meal = at(state, 1, "dinner");
    await (await getDb())
      .update(planMeals)
      .set({
        cardId: null,
        source: "ai",
        idea: {
          title: "Sausage and sauerkraut",
          summary: "",
          cuisine: null,
          cookMinutes: 20,
          ingredients: [{ name: "sauerkraut", qty: 80, unit: "g", grams: 80, query: "sauerkraut" }],
          extra: [],
          partial: false,
          sourceUrl: null,
          sourceType: null,
        },
      })
      .where(eq(planMeals.id, meal.id));
    const early = await getPlanState(WEEK);
    expect(early.shopping.some((line) => line.name === "sauerkraut")).toBe(true);
    const preview = await cookPreview(meal.id);
    expect(preview.lines.map((line) => line.name)).not.toContain("sauerkraut");
    expect(preview.others.find((line) => line.name === "sauerkraut")!.warning).toContain("Not ready until");

    // Three weeks on, it is ready and the week is built to use it.
    const later = await generatePlan(day(21), undefined);
    inTime(report(later, ids[3]));
  });

  it("uses a ferment that is ready midweek only from that day", async () => {
    await household(["Ana"]);
    const kraut = await template("Sauerkraut");
    await updateTemplate(WEEK, kraut.id, { ...draftOf(kraut), readyDays: 3 });
    const batch = await prep("Sauerkraut");
    const state = await generatePlan(WEEK);
    expect(report(state, batch).from).toBe(day(3));
    inTime(report(state, batch));
    for (const meal of meals(state).filter((entry) => eats(entry, /kraut/))) expect(meal.date >= day(3)).toBe(true);
  });

  it("keeps a ferment's salt ratio when scaled and warns below the minimum", () => {
    const kraut = starterRecipe(STARTERS.find((entry) => entry.name === "Sauerkraut")!);
    expect(saltShare(kraut.inputs)).toBeCloseTo(0.0225, 3);
    for (const scale of [0.25, 1, 3.5]) expect(saltShare(scaled(kraut, scale).inputs)).toBeCloseTo(0.0225, 3);
    expect(warningFor(kraut.inputs, "ferment")).toBeNull();
    const less = kraut.inputs.map((input) => (input.name === "salt" ? { ...input, grams: 15 } : input));
    expect(warningFor(less, "ferment")).toMatch(/at least 2%/);
    const watered = [...kraut.inputs, { name: "water", qty: 500, unit: "g", grams: 500 }];
    expect(warningFor(watered, "ferment")).toMatch(/at least 2%/);
    // A swapped vegetable gets its own salt.
    expect(saltShare(withMain(kraut, "carrots").inputs)).toBeCloseTo(0.0225, 3);
    expect(kraut).toMatchObject({ readyDays: 21, minutes: 0, freezerDays: null });
  });

  it("never lets a boiled egg, a pickle or a ferment stand in for the plain food", () => {
    const keys = (kind: "protein" | "pickle" | "ferment", mainInput: string, name: string) =>
      coverKeys({ kind, mainInput, stockKind: null, names: [name] });
    expect(keys("protein", "eggs", "Hard-boiled eggs")).not.toContain("egg");
    expect(keys("protein", "eggs", "Eggs")).not.toContain("egg");
    expect(keys("pickle", "red onion", "Red onion")).not.toContain("red onion");
    expect(keys("ferment", "carrots", "Carrots")).not.toContain("carrot");
    expect(keys("ferment", "cabbage", "Sauerkraut")).toEqual(expect.arrayContaining(["sauerkraut", "kraut"]));
    expect(keys("protein", "chicken thighs", "Chicken thighs")).toContain("chicken thigh");
  });

  it("shows safe temperatures and swaps a mix's vegetables", () => {
    expect(safetyNote("protein", "chicken thighs")).toContain("165°F");
    expect(safetyNote("protein", "eggs")).toContain("firm");
    expect(safetyNote("protein", "pork loin")).toContain("145°F");
    expect(safetyNote("pickle", "cucumbers")).toContain("not canned");
    const mix = starterRecipe(STARTERS.find((entry) => entry.name === "Sheet-pan vegetables")!);
    expect(mix.method).toBe("oven");
    const swapped = withSwap(mix, "broccoli", "beets");
    expect(swapped.inputs.map((input) => input.name)).toContain("beets");
    expect(swapped.minutes).toBe(50);
    expect(swapped.guess).toBe(false);
    expect(withSwap(mix, "broccoli", "romanesco").guess).toBe(true);
    const pickle = starterRecipe(STARTERS.find((entry) => entry.name === "Pickled red onion")!);
    expect(pickle.inputs.map((input) => input.name)).toEqual(expect.arrayContaining(["white vinegar", "water", "salt"]));
    expect(pickle.freezerDays).toBeNull();
  });
});
