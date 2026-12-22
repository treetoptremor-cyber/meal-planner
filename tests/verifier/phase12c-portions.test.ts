// Phase 12c independent tests. Run with npx vitest run tests/verifier/phase12c-portions.test.ts.
import { eq } from "drizzle-orm";
import { beforeEach, expect, it } from "vitest";
import { callCounters, resetCallCounters } from "@/lib/adapters/counter";
import { getDb } from "@/lib/db";
import { cookEvents, ingredientFoods, intakeLogs, libraryCards, pantryItems, people, planMeals, plans, shoppingItems } from "@/lib/db/schema";
import { addPerson, addRules, listPeople } from "@/lib/household/store";
import { getDiary } from "@/lib/intake/store";
import type { FoodRow } from "@/lib/nutrition/engine";
import { blankRow } from "@/lib/plan/board";
import { setChecked } from "@/lib/plan/checkoff";
import { cookMeal, undoCook } from "@/lib/plan/cook";
import { eatLeftovers, setAte } from "@/lib/plan/eat";
import { basisFor } from "@/lib/plan/portion-basis";
import { editPortion } from "@/lib/plan/portion-edit";
import { getPlanState, swapMeal } from "@/lib/plan/store";
import type { Dish, PlanState } from "@/lib/plan/types";

const week = "2035-03-05";
const next = "2035-03-06";
const line = (name: string, grams: number) => ({ name, grams, unit: "g" as const, qty: grams, query: name });
const plate: Dish = {
  title: "Garden plate", cuisine: null, summary: "", sourceUrl: null, sourceType: null,
  ingredients: [line("radish", 80), line("truffle", 170)], cookMinutes: 10, partial: false, extra: [],
};
const meal = (plan: PlanState, id = 91) => plan.days.flatMap(d => d.meals).find(m => m.id === id)!;
const weigh = (amount: number, id = 91) => editPortion(id, { action: "set", amount, unit: "g" });
const noCalls = () => {
  expect(Object.entries(callCounters).filter(([, counter]) => counter.count())).toEqual([]);
};
beforeEach(async () => {
  const db = await getDb();
  for (const table of [intakeLogs, cookEvents, shoppingItems, planMeals, plans, ingredientFoods, pantryItems, people, libraryCards]) {
    await db.delete(table);
  }
  for (const name of ["Jack", "Jill"]) await addPerson(name);
  const [plan] = await db.insert(plans).values({ weekStart: week }).returning();
  await db.insert(planMeals).values({
    ...blankRow(91, week, "lunch", "idea"), planId: plan.id, idea: plate, source: "ai",
  });
  await db.insert(libraryCards).values({
    title: "An apple", ingredients: [line("apple", 125)], sourceType: "manual", cookMinutes: 5,
    tags: [], sourceLines: [], aiRead: true, mealTypes: ["lunch", "dinner"],
  });
  // Different foods make up 220 + 170 = 390 kcal. Both supply 10 mg of calcium per 100 g.
  for (const name of ["radish", "truffle"]) {
    await db.insert(ingredientFoods).values({
      name, normalizedName: name, query: name, matchedAt: new Date(), source: "mock", fdcId: 1,
      nutrients: { kcal: name === "radish" ? 275 : 100, protein: 2.5, carbs: 11, fat: 2, fiber: 1 },
      allNutrients: [{ id: 1087, amount: 10, unit: "mg" }],
    });
  }
  resetCallCounters();
});

async function reserveLunch() {
  const db = await getDb();
  const [dinner] = await db.update(planMeals).set({ slot: "dinner" }).returning();
  await db.insert(planMeals).values({ ...blankRow(92, next, "lunch", "leftover", 91), planId: dinner.planId });
}

it("retains purchases, exact sizes and all the original ingredients through repeated edits, remove and swap", async () => {
  const base = await getPlanState(week);
  expect(meal(base).portion?.current).toBeNull();
  const purchase = base.shopping.find(s => s.name === "radish")!;
  await setChecked(purchase.id, true, week);
  for (const grams of [1, 5000, 250.00025, 300, 300]) {
    const plan = await weigh(grams);
    const current = meal(plan).portion!.current!;
    expect(current.grams / current.baseGrams).toBe(grams / 250);
    expect(meal(plan).ingredients.map(i => i.grams)).toEqual([80 * (2 * (grams / 250)), 170 * (2 * (grams / 250))]);
    expect(meal(plan).macros?.totals.kcal).toBe(390 * (grams / 250));
    expect(plan.shopping).toContainEqual({ ...purchase, checked: true });
  }
  const changed = await getPlanState(week);
  expect(meal(changed).ingredients[0].grams).toBe(192);
  expect(meal(changed).macros?.totals.kcal).toBe(468);
  expect(changed.shopping.find(s => s.name === "radish" && !s.checked)?.qty).toBe(35);
  const removed = await editPortion(91, { action: "remove" });
  expect(meal(removed).ingredients).toEqual(meal(base).ingredients);
  expect(removed.shopping.filter(s => s.name === "radish")).toEqual([{ ...purchase, checked: true }]);
  await weigh(300);
  noCalls();
  const swapped = await swapMeal(91);
  expect(meal(swapped).portion?.current).toBeNull();
  expect(swapped.shopping).toContainEqual({ ...purchase, checked: true });
  // Review item 7: apples are counted. 2 × 125 g = 250 g at 182 g an apple rounds up to 2.
  expect(swapped.shopping.find(s => s.name === "apple")).toMatchObject({ qty: 2, unit: "item" });
});

it("validates unit boundaries on the server and preserves exact conversions without a new call", async () => {
  for (const grams of [0, -1, 0.999, 5000.001, 6000]) await expect(weigh(grams)).rejects.toThrow();
  const oz = await editPortion(91, { action: "set", amount: 10.5, unit: "g", from: "oz" });
  expect(meal(oz).portion?.current?.grams).toBe(297.6699928125);
  await expect(editPortion(91, { action: "set", amount: 1, unit: "cup" })).rejects.toThrow(/grams or ounces/);
  const measured = await editPortion(91, { action: "set", amount: 1.75, unit: "cup", measured: { grams: 300, cups: 2 } });
  expect(meal(measured).portion?.current?.grams).toBe(262.5);
  expect(meal(await getPlanState(week)).portion?.cup).toEqual({ grams: 150, source: "measured" });
  noCalls();
});

it("keeps checked purchases and stock fixed when correcting then undoing two different serving counts", async () => {
  const db = await getDb();
  const [a, b] = await listPeople();
  const base = await getPlanState(week);
  await setChecked(base.shopping[0].id, true, week);
  await cookMeal(91);
  const before = await setAte(91, [{ personId: a.id, servings: 1 }, { personId: b.id, servings: 2 }]);
  const stock = await db.select().from(pantryItems);
  const events = await db.select().from(cookEvents);
  for (const [action, kcal, calcium] of [["set", 312, 20], ["undo", 390, 25]] as const) {
    const after = action === "set" ? await weigh(200) : await editPortion(91, { action });
    expect(meal(after).ingredients).toEqual(meal(before).ingredients);
    expect(after.shopping).toEqual(before.shopping);
    expect(await db.select().from(pantryItems)).toEqual(stock);
    expect(await db.select().from(cookEvents)).toEqual(events);
    for (const [person, servings] of [[a, 1], [b, 2]] as const) {
      const diary = await getDiary(week, person.id);
      expect(diary.day.totals.kcal).toBe(kcal * servings);
      expect(diary.micros.find(n => n.label === "Calcium")?.amount).toBeCloseTo(calcium * servings, 10);
    }
  }
  noCalls();
});

it("does not change cooked ingredients when different dinner and reserved portions exactly offset", async () => {
  await reserveLunch();
  await weigh(300);
  const planned = await weigh(200, 92);
  // Two 300 g dinners and two 200 g lunches are exactly four 250 g servings.
  expect(meal(planned).ingredients[0].grams).toBe(320);
  const cooked = await cookMeal(91);
  expect.soft(meal(cooked).ingredients).toEqual(meal(planned).ingredients);
  const corrected = await weigh(150);
  expect.soft(meal(corrected).ingredients).toEqual(meal(planned).ingredients);
  expect(meal(corrected, 92)).toEqual(meal(cooked, 92));
  await eatLeftovers(92);
  const [a] = await listPeople();
  expect((await getDiary(next, a.id)).day.totals.kcal).toBe(312);
  expect(meal(await undoCook(91)).ingredients).toEqual(meal(planned).ingredients);
  noCalls();
});

it("clears the separate linked lunch on dinner swap and keeps hard-rule failures hidden", async () => {
  await reserveLunch();
  await weigh(275);
  await weigh(175, 92);
  const replaced = await swapMeal(91);
  for (const id of [91, 92]) expect(meal(replaced, id).portion?.current).toBeNull();
  await addRules((await listPeople())[0].id, "apple", "allergy");
  resetCallCounters();
  for (const id of [91, 92]) {
    await expect(weigh(150, id)).rejects.toThrow();
    expect(meal(await getPlanState(week), id)).toMatchObject({ title: null, ingredients: [], portion: null });
  }
  noCalls();
});

it("scales the originally logged recipe even if the library card was subsequently edited", async () => {
  const db = await getDb();
  const [card] = await db.insert(libraryCards).values({
    title: plate.title, sourceType: "blog", tags: [], mealTypes: ["lunch"], sourceLines: [], ingredients: plate.ingredients,
  }).returning();
  await db.update(planMeals).set({ source: "library", cardId: card.id });
  await cookMeal(91);
  const [person] = await listPeople();
  expect((await getDiary(week, person.id)).day.totals.kcal).toBe(390);
  // The original 250 g dish remains the diary's base even after a 500 g revision.
  await db.update(libraryCards).set({ ingredients: [line("radish", 160), line("truffle", 340)] }).where(eq(libraryCards.id, card.id));
  await weigh(200);
  expect.soft((await getDiary(week, person.id)).day.totals.kcal).toBe(312);
  await editPortion(91, { action: "undo" });
  expect((await getDiary(week, person.id)).day.totals.kcal).toBe(390);
  noCalls();
});

it("prioritizes a measured ratio over a matching food, and only then a labelled estimate", () => {
  const cucumber = { ...plate, ingredients: [{ ...line("cucumber", 100), query: "cucumber sliced", qty: 1, unit: "cup" as const }] };
  const cache = new Map([["cucumber", { description: "Cucumber", portions: [
    { label: "1 cup, chopped", grams: 180 }, { label: "1/2 cup, sliced", grams: 55 },
  ] } as FoodRow]]);
  expect(basisFor(cucumber, cache, { grams: 250, cups: 2 }).cup).toEqual({ grams: 125, source: "measured" });
  expect(basisFor(cucumber, cache).cup).toEqual({ grams: 110, source: "matched" });
  expect(basisFor(cucumber, new Map()).cup).toEqual({ grams: 100, source: "estimated" });
  expect(basisFor(plate, cache).cup).toBeNull();
  expect(basisFor({ ...plate, partial: true }, cache).baseGrams).toBeNull();
});

it("does not give mashed potatoes a raw potato cup weight", () => {
  const mashed = { ...plate, title: "Mashed potatoes", ingredients: [{ ...line("potato", 250), query: "potato raw" }] };
  const cache = new Map([["potato", { description: "Potato, raw", portions: [{ label: "1 cup", grams: 130 }] } as FoodRow]]);
  expect(basisFor(mashed, cache).cup).toBeNull();
});

it("checks frozen dinner and leftover history against new rules after the library recipe changes", async () => {
  const db = await getDb();
  await reserveLunch();
  const [card] = await db.insert(libraryCards).values({
    title: plate.title, sourceType: "blog", tags: [], mealTypes: ["dinner"], sourceLines: [], ingredients: plate.ingredients,
  }).returning();
  await db.update(planMeals).set({ source: "library", cardId: card.id }).where(eq(planMeals.id, 91));
  await weigh(300);
  await weigh(225, 92);
  await cookMeal(91);
  const before = await eatLeftovers(92);
  await db.update(libraryCards).set({ title: "Revised dish", ingredients: [line("truffle", 500)] }).where(eq(libraryCards.id, card.id));
  const reopened = await getPlanState(week);
  for (const id of [91, 92]) {
    expect(meal(reopened, id).title).toBe(plate.title);
    expect(meal(reopened, id).ingredients).toEqual(meal(before, id).ingredients);
    expect(meal(reopened, id).portion?.baseGrams).toBe(250);
  }
  const [person] = await listPeople();
  const corrected = await weigh(200, 92);
  expect(meal(corrected, 91)).toEqual(meal(reopened, 91));
  expect((await getDiary(next, person.id)).day.totals.kcal).toBe(312);
  await editPortion(92, { action: "undo" });
  expect((await getDiary(next, person.id)).day.totals.kcal).toBe(351);
  expect((await getDiary(week, person.id)).day.totals.kcal).toBe(468);
  noCalls();
  await addRules(person.id, "radish", "allergy");
  resetCallCounters();
  for (const id of [91, 92]) {
    expect(meal(await getPlanState(week), id)).toMatchObject({ title: null, ingredients: [], portion: null });
    await expect(weigh(150, id)).rejects.toThrow();
  }
  noCalls();
});
