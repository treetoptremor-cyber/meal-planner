// A cook with nothing in the pantry can still get a planned week and a shopping list to work
// through, and is asked once which kitchen basics are already at home.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mockAi } from "@/lib/adapters/ai";
import { callCounters, resetCallCounters } from "@/lib/adapters/counter";
import { getDb } from "@/lib/db";
import {
  aiCalls,
  apiCache,
  ingredientFoods,
  libraryCards,
  pantryItems,
  people,
  planMeals,
  plans,
  settings,
  shoppingItems,
} from "@/lib/db/schema";
import { addPerson } from "@/lib/household/store";
import { BASICS } from "@/lib/pantry/basics";
import { getBasics, saveBasics } from "@/lib/pantry/basics-store";
import { addItems, deleteItem, listPantry } from "@/lib/pantry/store";
import { isStapleCategory } from "@/lib/pantry/types";
import { basicsBody } from "@/lib/pantry/validation";
import { setChecked } from "@/lib/plan/checkoff";
import { matchKey, sectionOf } from "@/lib/plan/foods";
import { generatePlan, getPlanState } from "@/lib/plan/store";
import type { PlanState } from "@/lib/plan/types";

const WEEK = "2026-12-14";

beforeEach(async () => {
  vi.unstubAllEnvs();
  resetCallCounters();
  mockAi.reset();
  const db = await getDb();
  for (const table of [shoppingItems, planMeals, plans, apiCache, aiCalls, ingredientFoods, libraryCards, pantryItems, people, settings]) {
    await db.delete(table);
  }
});

async function card(title: string, ingredients: string[], mealTypes: string[] = ["dinner"]) {
  await (await getDb()).insert(libraryCards).values({
    title,
    summary: "",
    sourceUrl: `https://cards.example.com/${title.replace(/\W+/g, "-").toLowerCase()}`,
    sourceType: "blog",
    ingredients: ingredients.map((name) => ({ name, qty: 100, unit: "g" as const, grams: 100, query: name })),
    tags: [],
    cuisine: null,
    cookMinutes: 25,
    mealTypes: mealTypes as never,
    sourceLines: [],
    partial: false,
  });
}

const DINNERS: [string, string[]][] = [
  ["Chicken rice", ["chicken thighs", "rice", "salt", "olive oil"]],
  ["Bean tacos", ["black beans", "tomatoes", "cumin", "salt"]],
  ["Salmon greens", ["salmon", "spinach", "olive oil"]],
  ["Lentil curry", ["lentils", "onions", "cumin"]],
  ["Turkey pasta", ["ground turkey", "pasta"]],
  ["Chickpea salad", ["chickpeas", "bell pepper", "olive oil"]],
  ["Beef potatoes", ["ground beef", "potatoes", "salt"]],
];

async function library() {
  for (const [title, ingredients] of DINNERS) await card(title, ingredients);
  for (const [title, ingredients] of [
    ["Oats and banana", ["rolled oats", "banana"]],
    ["Eggs on toast", ["eggs", "bread"]],
    ["Yogurt and berries", ["yogurt", "blueberries"]],
  ] as const) {
    await card(title, [...ingredients], ["breakfast"]);
  }
}

const meals = (state: PlanState) => state.days.flatMap((day) => day.meals);
const unticked = (state: PlanState) => state.shopping.filter((line) => !line.checked);
const eaten = (state: PlanState) => new Set(meals(state).flatMap((meal) => meal.ingredients.map((item) => matchKey(item.name))));

describe("planning with an empty pantry", () => {
  it("plans a whole week from the library and lists every food it uses", async () => {
    await addPerson("Ana");
    await library();
    expect(await listPantry()).toEqual([]);

    const state = await generatePlan(WEEK);

    expect(callCounters.ai.count()).toBe(1);
    expect(state.planned).toBe(true);
    expect(meals(state)).toHaveLength(21);
    expect(meals(state).every((meal) => meal.state === "ready")).toBe(true);
    // Nothing is at home, so every food the week uses is on the list.
    const listed = new Set(state.shopping.map((line) => matchKey(line.name)));
    for (const food of eaten(state)) expect(listed, food).toContain(food);
    expect(state.shopping.every((line) => !line.checked)).toBe(true);
  });

  it("plans a week the AI writes when there is no library either", async () => {
    await addPerson("Ana");
    const state = await generatePlan(WEEK);

    expect(state.planned).toBe(true);
    expect(meals(state).every((meal) => meal.state === "ready")).toBe(true);
    expect(state.shopping.length).toBeGreaterThan(0);
    const listed = new Set(state.shopping.map((line) => matchKey(line.name)));
    for (const food of eaten(state)) expect(listed, food).toContain(food);
  });

  it("tells the AI the pantry is empty, and has nothing to use up first", async () => {
    await addPerson("Ana");
    await library();
    await generatePlan(WEEK);
    const asked = JSON.parse(mockAi.prompts.find((prompt) => prompt.purpose === "plan-meals")!.input) as {
      pantry: unknown[];
      use_first: unknown[];
    };
    expect(asked.pantry).toEqual([]);
    expect(asked.use_first).toEqual([]);
  });

  it("gives a list that can be ticked off to the end, each line going into the pantry", async () => {
    await addPerson("Ana");
    await library();
    let state = await generatePlan(WEEK);
    const lines = state.shopping.length;
    expect(lines).toBeGreaterThan(5);

    for (const line of state.shopping) state = (await setChecked(line.id, true, WEEK))!;

    expect(unticked(state)).toEqual([]);
    expect(state.shopping).toHaveLength(lines);
    expect(await listPantry()).toHaveLength(lines);
    // Opening the week again doesn't bring any of it back.
    expect(unticked(await getPlanState(WEEK))).toEqual([]);
  });

  it("takes a ticked line back out of the pantry when it is unticked", async () => {
    await addPerson("Ana");
    await library();
    const state = await generatePlan(WEEK);
    const [first] = state.shopping;
    await setChecked(first.id, true, WEEK);
    expect(await listPantry()).toHaveLength(1);
    const back = (await setChecked(first.id, false, WEEK))!;
    expect(await listPantry()).toEqual([]);
    expect(back.shopping.filter((line) => !line.checked)).toHaveLength(state.shopping.length);
  });
});

describe("the kitchen basics", () => {
  it("are all staples, each in the store section it is listed under", () => {
    for (const basic of BASICS) {
      expect(isStapleCategory(basic.category), basic.name).toBe(true);
      expect(sectionOf(basic.name), basic.name).toBe(basic.category);
    }
    expect(new Set(BASICS.map((basic) => matchKey(basic.name))).size).toBe(BASICS.length);
    // A recipe's wording still lands on the basic.
    expect(matchKey("kosher salt")).toBe("salt");
    expect(matchKey("extra virgin olive oil")).toBe("olive oil");
  });

  it("all keep a recipe's ingredient off the list once they are at home", async () => {
    await addPerson("Ana");
    await card("Everything", ["chicken thighs", ...BASICS.map((basic) => basic.name)]);
    await card("Everything else", ["salmon", ...BASICS.map((basic) => basic.name)]);
    for (const title of ["Eggs on toast", "Oats", "Yogurt"]) await card(title, ["eggs"], ["breakfast"]);
    const bare = await generatePlan(WEEK);
    // Nothing is at home yet, so the basics are bought like anything else.
    const wanted = bare.shopping.map((line) => matchKey(line.name));
    for (const basic of BASICS) expect(wanted, basic.name).toContain(matchKey(basic.name));

    await (await getDb()).delete(shoppingItems);
    await (await getDb()).delete(planMeals);
    await (await getDb()).delete(plans);
    await saveBasics(BASICS.map((basic) => basic.name));
    const stocked = await generatePlan(WEEK);
    const left = stocked.shopping.map((line) => matchKey(line.name));
    for (const basic of BASICS) expect(left, basic.name).not.toContain(matchKey(basic.name));
    expect(left).toContain(matchKey("chicken thighs"));
  });

  it("are asked about once, for an empty pantry", async () => {
    await addPerson("Ana");
    const before = await getBasics();
    expect(before.needed).toBe(true);
    expect(before.basics).toEqual(BASICS);
    await saveBasics([]);
    expect((await getBasics()).needed).toBe(false);
  });

  it("go into the pantry as staples that are in, and keep them off the list", async () => {
    await addPerson("Ana");
    await library();
    const after = await saveBasics(["salt", "olive oil"]);
    expect(after.needed).toBe(false);
    expect(await listPantry()).toMatchObject([
      { name: "olive oil", kind: "staple", status: "in", category: "oils_condiments", source: "manual" },
      { name: "salt", kind: "staple", status: "in", category: "spices", source: "manual" },
    ]);

    const names = (await generatePlan(WEEK)).shopping.map((line) => line.name);
    expect(names).not.toContain("salt");
    expect(names).not.toContain("olive oil");
    // The ones that weren't chosen are still bought, if the week uses them.
    expect(names).toContain("cumin");
    expect(names).toContain("chicken thighs");
  });

  it("skipped, add nothing and are not asked again, and the list still has them", async () => {
    await addPerson("Ana");
    await library();
    await saveBasics([]);
    expect(await listPantry()).toEqual([]);
    expect((await getBasics()).needed).toBe(false);

    const state = await generatePlan(WEEK);
    expect(state.planned).toBe(true);
    expect(state.shopping.map((line) => line.name)).toEqual(expect.arrayContaining(["salt", "olive oil", "cumin"]));
  });

  it("answered twice, are not listed twice", async () => {
    await addPerson("Ana");
    await saveBasics(["salt", "honey"]);
    await saveBasics(["salt", "honey", "cumin"]);
    expect((await listPantry()).map((item) => item.name)).toEqual(["cumin", "honey", "salt"]);
  });

  it("stay answered when the user clears the pantry afterwards", async () => {
    await addPerson("Ana");
    await saveBasics(["salt"]);
    for (const item of await listPantry()) await deleteItem(item.id);
    expect((await getBasics()).needed).toBe(false);
  });

  it("aren't asked of a cook who already keeps staples", async () => {
    await addPerson("Ana");
    await addItems(
      [{ name: "paprika", category: "spices", kind: "staple", qty: null, unit: null, grams: null, status: "in", useBy: null }],
      "manual",
    );
    expect((await getBasics()).needed).toBe(false);
  });

  it("are asked of a cook whose pantry has only measured food", async () => {
    await addPerson("Ana");
    await addItems(
      [{ name: "carrots", category: "produce", kind: "tracked", qty: 500, unit: "g", grams: 500, status: "in", useBy: null }],
      "manual",
    );
    expect((await getBasics()).needed).toBe(true);
  });

  it("accept only the names listed", () => {
    expect(basicsBody.parse({ have: [] })).toEqual({ have: [] });
    expect(basicsBody.parse({ have: ["salt", "honey"] }).have).toEqual(["salt", "honey"]);
    expect(() => basicsBody.parse({ have: ["saffron"] })).toThrow("isn't one of the basics");
    expect(() => basicsBody.parse({ have: ["salt"], extra: 1 })).toThrow();
    expect(() => basicsBody.parse({})).toThrow();
  });

  it("don't keep planning waiting: a week plans whether or not they were answered", async () => {
    await addPerson("Ana");
    await library();
    expect((await getBasics()).needed).toBe(true);
    expect((await generatePlan(WEEK)).planned).toBe(true);
    // Planning didn't answer for the user.
    expect((await getBasics()).needed).toBe(true);
  });
});
