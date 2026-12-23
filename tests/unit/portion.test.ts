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
import { cookMeal, cookPreview, undoCook } from "@/lib/plan/cook";
import { eatLeftovers, setAte } from "@/lib/plan/eat";
import { factorOf, weightOf } from "@/lib/plan/portion";
import { basisFor } from "@/lib/plan/portion-basis";
import { editPortion } from "@/lib/plan/portion-edit";
import { getPlanState, swapMeal } from "@/lib/plan/store";
import type { Dish, PlanState } from "@/lib/plan/types";
import { portionBody } from "@/lib/plan/validation";

const week = "2032-02-02";
const item = (name: string, grams: number) => ({ name, query: name, grams, qty: grams, unit: "g" as const });
const salad: Dish = {
  title: "Radish salad", summary: "", cuisine: null, cookMinutes: 5, sourceType: null, sourceUrl: null,
  ingredients: [item("radish", 80), item("beans", 170)], extra: [], partial: false,
};
const lunch = (state: PlanState) => state.days[0].meals[0];
const set = (amount: number) => editPortion(1, { action: "set", amount, unit: "g" });
const noCalls = () => expect(Object.values(callCounters).every((counter) => !counter.count())).toBe(true);

beforeEach(async () => {
  const db = await getDb();
  for (const table of [intakeLogs, cookEvents, shoppingItems, planMeals, plans, ingredientFoods, libraryCards, pantryItems, people]) await db.delete(table);
  await addPerson("Ana");
  await addPerson("Ben");
  const [plan] = await db.insert(plans).values({ weekStart: week }).returning();
  await db.insert(planMeals).values({
    ...blankRow(1, week, "lunch", "idea"), planId: plan.id, idea: salad, source: "ai",
  });
  await db.insert(libraryCards).values({
    title: "Pear", sourceType: "manual", ingredients: [item("pear", 220)], cookMinutes: 5,
    tags: [], sourceLines: [], mealTypes: ["lunch"],
  });
  for (const name of ["radish", "bean"]) {
    await db.insert(ingredientFoods).values({
      normalizedName: name, name, query: name, source: "mock", matchedAt: new Date(), fdcId: 10,
      nutrients: { kcal: 156, protein: 4, carbs: 10, fat: 3, fiber: 2 },
    });
  }
  resetCallCounters();
});

it("scales from the original every time, covers purchases and resets on remove and swap", async () => {
  const base = await getPlanState(week);
  expect(lunch(base).portion?.baseGrams).toBe(250);
  const checked = base.shopping.find((i) => i.name === "radish")!;
  await setChecked(checked.id, true, week);
  const plan = await set(300);
  expect(factorOf(lunch(plan).portion?.current)).toBe(1.2);
  expect(lunch(plan).ingredients[0].grams).toBe(192);
  expect(lunch(plan).macros?.totals).toMatchObject({ kcal: 468, protein: 12 });
  expect(plan.shopping).toContainEqual({ ...checked, checked: true });
  // Only the 32 g shortfall is still needed. The list rounds purchases up to 5 g.
  expect(plan.shopping.find((i) => !i.checked && i.name === "radish")?.qty).toBe(35);
  expect((await cookPreview(1)).lines[0].take).toBe(160);
  const edited = await set(250.001);
  expect(lunch(edited).ingredients[0].grams).toBeCloseTo(160.00064, 9);
  const restored = await editPortion(1, { action: "remove" });
  expect(lunch(restored).ingredients).toEqual(lunch(base).ingredients);
  expect(restored.shopping).toContainEqual({ ...checked, checked: true });
  await set(300);
  noCalls();
  const swapped = await swapMeal(1);
  expect(lunch(swapped).portion?.current).toBeNull();
  expect(lunch(swapped).ingredients[0].grams).toBe(440);
  expect(swapped.shopping).toContainEqual({ ...checked, checked: true });
});

it("corrects only nutrition for each eater and undoes the correction, even across reloads", async () => {
  const db = await getDb();
  const [a, b] = await listPeople();
  const base = await getPlanState(week);
  await setChecked(base.shopping[0].id, true, week);
  const cooked = await cookMeal(1);
  await setAte(1, [{ personId: a.id, servings: 1 }, { personId: b.id, servings: 1.5 }]);
  const before = await db.select().from(pantryItems);
  const events = await db.select().from(cookEvents);
  const plan = await set(200);
  expect(lunch(plan).ingredients).toEqual(lunch(cooked).ingredients);
  expect(lunch(plan).macros?.totals.kcal).toBe(312);
  expect(plan.shopping).toEqual(cooked.shopping);
  expect((await getDiary(week, a.id)).day.totals.kcal).toBe(312);
  expect((await getDiary(week, b.id)).day.totals.kcal).toBe(468);
  expect((await getPlanState(week)).days[0].meals[0].portion?.canUndo).toBe(true);
  await editPortion(1, { action: "undo" });
  expect((await getDiary(week, a.id)).day.totals.kcal).toBe(390);
  expect((await getDiary(week, b.id)).day.totals.kcal).toBe(585);
  expect(await db.select().from(cookEvents)).toEqual(events);
  expect(await db.select().from(pantryItems)).toEqual(before);
  noCalls();
});

it("counts reserved servings, freezes dinner and linked leftovers independently, and undoes cooking", async () => {
  const db = await getDb();
  const [dinner] = await db.update(planMeals).set({ slot: "dinner" }).returning();
  await db.insert(planMeals).values({ ...blankRow(2, "2032-02-03", "lunch", "leftover", 1), planId: dinner.planId });
  const planned = await set(300);
  expect(lunch(planned).ingredients[0].grams).toBe(384);
  const cooked = await cookMeal(1);
  const corrected = await set(200);
  expect(corrected.days[1].meals).toEqual(cooked.days[1].meals);
  expect(lunch(corrected).ingredients).toEqual(lunch(planned).ingredients);
  const logged = await eatLeftovers(2);
  const eaten = await editPortion(2, { action: "set", unit: "g", amount: 200 });
  expect(eaten.days[1].meals[0].macros?.totals.kcal).toBe(312);
  expect(lunch(eaten)).toEqual(lunch(logged));
  const undone = await undoCook(1);
  expect(lunch(undone).portion?.current?.grams).toBe(300);
  noCalls();
});

it("refuses invalid, unknown, and unsafe amounts server-side and preserves exact conversions", async () => {
  const db = await getDb();
  for (const amount of [0, -1, "", "1,2.5", Infinity]) {
    expect(portionBody.safeParse({ action: "set", unit: "g", amount }).success).toBe(false);
  }
  for (const amount of [0.999, 5000.01, 6000]) await expect(set(amount)).rejects.toThrow(/5,000/);
  await expect(editPortion(1, { action: "set", amount: 2, unit: "cup" })).rejects.toThrow(/grams or ounces/);
  const oz = await editPortion(1, { action: "set", amount: 10.5, unit: "oz" });
  expect(lunch(oz).portion?.current?.grams).toBe(10.5 * 28.349523125);
  expect(weightOf("oz", null)).toBe(28.349523125);
  await db.update(planMeals).set({ idea: { ...salad, ingredients: [{ ...item("radish", 80), grams: null }] } }).where(eq(planMeals.id, 1));
  await expect(set(300)).rejects.toThrow(/yield/);
  const cups = await editPortion(1, { action: "set", amount: 1.5, unit: "cup", measured: { grams: 250, cups: 2 } });
  expect(lunch(cups).portion?.current?.grams).toBe(187.5);
  expect(lunch(cups).portion?.cup?.source).toBe("measured");
  noCalls();
  await addRules((await listPeople())[0].id, "radish", "allergy");
  resetCallCounters();
  await expect(set(310)).rejects.toThrow(/Choose a meal/);
  expect(lunch(await getPlanState(week)).portion).toBeNull();
  noCalls();
});

it("prefers measured, then form-matched, then estimated cups and avoids borrowing raw weights", () => {
  const rice = { ...salad, title: "Rice bowl", ingredients: [item("cooked rice", 200)] };
  const food = { description: "Rice, cooked", portions: [{ label: "1 cup", grams: 173.45 }] } as FoodRow;
  const cache = new Map([["cooked rice", food]]);
  expect(basisFor(rice, cache, { grams: 250, cups: 2 }).cup).toEqual({ source: "measured", grams: 125 });
  expect(basisFor(rice, cache).cup).toEqual({ source: "matched", grams: 173.45 });
  food.description = "Rice, raw";
  expect(basisFor(rice, cache).cup).toBeNull();
  const estimate = { ...salad, ingredients: [{ ...item("radish", 150), unit: "cup" as const, qty: 1 }] };
  expect(basisFor(estimate, cache).cup).toEqual({ source: "estimated", grams: 150 });
  expect(basisFor(salad, cache).cup).toBeNull();
});

it("uses the original logged serving for corrections on a meal cooked before snapshots", async () => {
  const db = await getDb();
  const [person] = await listPeople();
  await cookMeal(1);
  // Simulate a pre-migration meal whose available recipe has changed since cooking.
  await db.update(planMeals).set({ portion: null, idea: { ...salad, ingredients: [item("radish", 160), item("beans", 340)] } });
  expect(lunch(await getPlanState(week)).portion?.baseGrams).toBe(250);
  const corrected = await set(200);
  expect(lunch(corrected).macros?.totals.kcal).toBe(312);
  expect((await getDiary(week, person.id)).day.totals.kcal).toBe(312);
  const restored = await editPortion(1, { action: "undo" });
  expect(lunch(restored).macros?.totals.kcal).toBe(390);
  expect((await getDiary(week, person.id)).day.totals.kcal).toBe(390);
  noCalls();
});
