import { eq, sql } from "drizzle-orm";
import { beforeEach, expect, it } from "vitest";
import { mockAi, type AiPrompt } from "@/lib/adapters/ai";
import { callCounters, resetCallCounters } from "@/lib/adapters/counter";
import { getDb } from "@/lib/db";
import { aiCalls, apiCache, ingredientFoods, libraryCards, mealSwaps, pantryItems, people, planMeals, plans, settings, shoppingItems } from "@/lib/db/schema";
import { addPerson, addRules, listPeople, updateSettings } from "@/lib/household/store";
import { blankRow } from "@/lib/plan/board";
import { dishFromCard } from "@/lib/plan/dish";
import { editPortion } from "@/lib/plan/portion-edit";
import { findMeal, getPlanState, listSwaps, loadContext, lookUpMeal, somethingNew, swapMeal } from "@/lib/plan/store";
import { rankSwaps } from "@/lib/plan/swap";
import type { Dish } from "@/lib/plan/types";

const week = "2032-02-02";
const line = (name: string) => ({ name, query: name, qty: 100, grams: 100, unit: "g" as const });
const original: Dish = {
  title: "Garden salad", ingredients: [line("radish")], extra: [], cuisine: null, cookMinutes: 10,
  partial: false, sourceType: null, sourceUrl: null, summary: "",
};
async function card(title: string, food: string, cookMinutes = 10) {
  const [result] = await (await getDb()).insert(libraryCards).values({
    title, cookMinutes, sourceType: "manual", sourceLines: [], tags: [], ingredients: [line(food)], mealTypes: ["dinner"],
  }).returning();
  return result;
}

beforeEach(async () => {
  const db = await getDb();
  mockAi.reset();
  for (const table of [apiCache, aiCalls, ingredientFoods, mealSwaps, shoppingItems, planMeals, plans, libraryCards, pantryItems, people, settings]) await db.delete(table);
  await addPerson("Bea");
  await updateSettings({ maxCookMinutesWeekday: 30 });
  const [plan] = await db.insert(plans).values({ weekStart: week }).returning();
  await db.insert(planMeals).values({ ...blankRow(1, week, "dinner", "idea"), idea: original, source: "ai", planId: plan.id });
  await db.insert(planMeals).values({ ...blankRow(2, "2032-02-03", "lunch", "leftover", 1), planId: plan.id });
  resetCallCounters();
});

it("rechecks leftover eaters, rejects stale choices, updates only the linked pair and honors eaten lunches", async () => {
  const db = await getDb();
  const peanuts = await card("Noodles", "peanuts");
  await card("Slow roast", "potatoes", 90);
  await card("Bean stew", "beans", 20);
  const first = (await listSwaps(1)).eligible[0];
  expect(first.key).toBe(`card:${peanuts.id}`);
  await editPortion(1, { action: "set", unit: "g", amount: 250 });
  await addPerson("Alex");
  const [bea, alex] = await listPeople();
  await db.update(planMeals).set({ attendees: [bea.id] }).where(eq(planMeals.id, 1));
  await addRules(alex.id, "peanut", "allergy");
  const before = await getPlanState(week);
  await expect(swapMeal(1, first.key)).rejects.toMatchObject({ status: 409 });
  expect(await getPlanState(week)).toEqual(before);
  const fresh = await listSwaps(1);
  expect(fresh.excluded).toEqual([
    { title: "Noodles", reason: "Contains peanuts · Household allergy" },
    { title: "Slow roast", reason: "90 min · Weekday limit 30 min" },
  ]);
  expect(fresh.eligible.map(c => c.title)).toEqual(["Bean stew"]);
  const next = await swapMeal(2, undefined, true);
  expect(next.days[0].meals[0]).toMatchObject({ title: "Bean stew", eaters: [bea.id], portion: { current: null } });
  expect(next.days[1].meals[0].title).toBe("Bean stew");
  expect(next.shopping).not.toEqual(before.shopping);
  expect(callCounters.ai.count()).toBe(0);
  await db.update(planMeals).set({ status: "eaten" }).where(eq(planMeals.id, 2));
  await expect(swapMeal(1)).rejects.toThrow("leftovers have been eaten");
});

it("rolls back the replacement and shopping when a derived write fails", async () => {
  const db = await getDb();
  await card("Pear salad", "pears");
  const before = await editPortion(1, { action: "set", unit: "g", amount: 180 });
  await db.execute(sql`CREATE FUNCTION reject_purchase() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'test'; END; $$`);
  await db.execute(sql`CREATE TRIGGER bad_purchase BEFORE INSERT ON shopping_items FOR EACH ROW EXECUTE FUNCTION reject_purchase()`);
  try {
    await expect(swapMeal(1)).rejects.toThrow();
  } finally {
    await db.execute(sql`DROP TRIGGER bad_purchase ON shopping_items`);
    await db.execute(sql`DROP FUNCTION reject_purchase()`);
  }
  expect(await getPlanState(week)).toEqual(before);
  expect(await db.select().from(mealSwaps)).toEqual([]);
});

it("orders picks, prep use, coverage, taste, time, title and id deterministically", async () => {
  const pick = await card("Stored", "corn", 29);
  await card("Uses prep", "rice", 25);
  await card("In stock", "peas", 22);
  const loved = await card("Loved", "barley", 21);
  const a = await card("Alpha", "lemons");
  const b = await card("Alpha", "kiwi");
  await card("Beta", "mangoes");
  await card("Fast", "onions", 6);
  const ctx = await loadContext();
  const { board, row } = await findMeal(1);
  row.altCards = [pick.id];
  ctx.history = { meals: [{ id: 7, status: "cooked", date: "2032-01-01", dish: dishFromCard(loved),
    slot: "dinner", rating: "loved", cardId: loved.id }], swaps: [] };
  const stock = { id: 1, name: "peas", kind: "tracked", category: "produce", status: "in", qty: 500,
    grams: 500, unit: "g", useBy: null, source: "manual", addedAt: week } as const;
  ctx.pantry = [stock, { ...stock, id: 2, name: "rice", useBy: week, madeFrom: {
    recipeName: "Rice", mainInput: "rice", batchId: 1, kind: "grain", contents: ["rice"],
    stockKind: null, ratio: 2, yieldGrams: 500, inputs: [],
  } }];
  const ranked = rankSwaps(row, board, ctx).list;
  expect(ranked.eligible.map(c => c.title)).toEqual(["Stored", "Uses prep", "In stock", "Loved", "Fast", "Alpha", "Alpha", "Beta"]);
  expect(ranked.eligible.slice(5, 7).map(c => c.key)).toEqual([`card:${a.id}`, `card:${b.id}`]);
  ctx.cards = new Map([...ctx.cards].reverse());
  expect(rankSwaps(row, board, ctx).list).toEqual(ranked);
});

it("makes 50 seeded random selections safely, including a prep under an alias, with no AI", async () => {
  const [person] = await listPeople();
  for (const rule of ["peanut", "sesame", "shellfish", "vegetarian"]) await addRules(person.id, rule, "avoid");
  for (const food of ["peanut butter", "tahini", "shrimp", "beef", "house dressing", "beans", "oats", "peas", "corn"]) {
    await card(`Dish with ${food}`, food);
  }
  await (await getDb()).insert(pantryItems).values({
    name: "house dressing", normalizedName: "house dressing", category: "oils_condiments", kind: "tracked",
    unit: "g", qty: 1000, grams: 1000, source: "prep", madeFrom: {
      recipeName: "Original tahini dressing", mainInput: "tahini", batchId: 91, kind: "dressing", contents: ["tahini"],
      stockKind: null, ratio: null, yieldGrams: 1000, inputs: [],
    },
  });
  let seed = 18392;
  for (let i = 0; i < 50; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const { eligible, excluded } = await listSwaps(1);
    expect(excluded).toContainEqual({ title: "Dish with house dressing", reason: "Contains sesame · Household allergy" });
    expect(eligible.length).toBe(i ? 3 : 4);
    const next = eligible[seed % eligible.length];
    const result = await swapMeal(1, next.key);
    expect(result.days[0].meals[0].ingredients[0].name).toMatch(/^(beans|oats|peas|corn)$/);
    expect(result.days[1].meals[0].title).toBe(next.title);
  }
  expect(callCounters.ai.count()).toBe(0);
});

it("never writes AI meals through Swap, even with no choices", async () => {
  await expect(swapMeal(1)).rejects.toThrow("Something new");
  expect(callCounters.ai.count()).toBe(0);
  await somethingNew(1);
  expect(callCounters.ai.count()).toBe(1);
});

it("filters by readiness, duplicate recipes, course, review, meal type and packing before honoring stored picks", async () => {
  const db = await getDb();
  const [good, copy, unread, extra, review, breakfast, noTravel, spoils] = await Promise.all(
    ["Packed", "Packed", "Unread", "Extra", "Review", "Breakfast", "Hot soup", "Soft eggs"].map(title => card(title, "pear")),
  );
  const sorting = { mealTypes: ["dinner" as const], course: "main" as const };
  await db.update(libraryCards).set({ tags: ["packs well"] });
  await db.update(libraryCards).set({ aiRead: false, sourceLines: ["1 pear"] }).where(eq(libraryCards.id, unread.id));
  await db.update(libraryCards).set({ course: "side" }).where(eq(libraryCards.id, extra.id));
  await db.update(libraryCards).set({ check: { reason: "unsorted", keywords: sorting, ai: sorting } }).where(eq(libraryCards.id, review.id));
  await db.update(libraryCards).set({ mealTypes: ["breakfast"] }).where(eq(libraryCards.id, breakfast.id));
  await db.update(libraryCards).set({ tags: [] }).where(eq(libraryCards.id, noTravel.id));
  await db.update(libraryCards).set({ tags: ["doesn't keep", "packs well"] }).where(eq(libraryCards.id, spoils.id));
  await updateSettings({ packedLunchDays: [1] });
  await db.update(planMeals).set({ altCards: [spoils.id, noTravel.id, review.id] }).where(eq(planMeals.id, 1));
  const result = await listSwaps(1);
  expect(result.eligible.map(c => c.key)).toEqual([`card:${good.id}`]);
  expect(result.excluded).toHaveLength(6);
  for (const disallowed of [copy, unread, extra, review, breakfast, noTravel, spoils]) {
    await expect(swapMeal(1, `card:${disallowed.id}`)).rejects.toMatchObject({ status: 409 });
  }
  expect((await swapMeal(1)).days[0].meals[0].title).toBe("Packed");
  expect((await listSwaps(1)).eligible).toEqual([]);
  expect(callCounters.ai.count()).toBe(0);
});

it.each([
  ["Swap", false], ["Swap", true], ["Something new", false], ["Something new", true],
] as const)("%s uses only local nutrition (already matched: %s)", async (action, matched) => {
  const db = await getDb();
  const imported = await card("Imported apple", "apple");
  await db.update(libraryCards).set({ sourceType: "import" }).where(eq(libraryCards.id, imported.id));
  if (matched) {
    // A different value from the mock provider proves we retained the local correction.
    await db.insert(ingredientFoods).values({
      name: "apple", normalizedName: "apple", query: "apple", source: "mock", matchedAt: new Date(), fdcId: 100,
      userConfirmed: true, nutrients: { kcal: 63, fat: 0, protein: 1, carbs: 15, fiber: 3 },
    });
  }
  if (action === "Something new") {
    mockAi.queueResponses("plan-meals", (prompt: AiPrompt) => ({
      slots: (JSON.parse(prompt.input) as { slots: { index: number }[] }).slots.map(({ index }) => ({
        index, options: [{ title: "Fresh apple", summary: "Fruit.", cuisine: null, cook_minutes: 5, ingredients: [line("apple")] }],
      })),
    }));
  }
  resetCallCounters();
  const state = action === "Swap" ? await swapMeal(1, (await listSwaps(1)).eligible[0].key) : await somethingNew(1);
  for (const [name, counter] of Object.entries(callCounters)) {
    expect(counter.count(), name).toBe(name === "ai" && action === "Something new" ? 1 : 0);
  }
  for (const meal of [state.days[0].meals[0], state.days[1].meals[0]]) {
    expect(meal.needsLookup).toBe(!matched);
    expect(meal.macros?.totals.kcal).toBe(matched ? 63 : null);
    expect(meal.macros?.unmatched).toEqual(matched ? [] : ["apple"]);
  }
  if (!matched) {
    const lookedUp = await lookUpMeal(1);
    expect(callCounters.nutrition.count()).toBeGreaterThan(0);
    expect(lookedUp.days[0].meals[0].needsLookup).toBe(false);
    expect(lookedUp.days[1].meals[0].macros?.totals.kcal).toBe(52);
  }
});

const dinnerOn = async (id: number, date: string, cardId: number) => {
  const db = await getDb();
  const [plan] = await db.select().from(plans);
  await db.insert(planMeals).values({ ...blankRow(id, date, "dinner", "idea"), cardId, source: "library", planId: plan.id });
};

it("offers recipes not yet in the week before ones already planned, and says where they are planned", async () => {
  const stew = await card("Vegetable stew", "potatoes", 5);
  const pie = await card("Leek pie", "leeks", 20);
  const soup = await card("Bean soup", "beans", 25);
  // Friday 2032-02-06 already has the stew, which would otherwise lead on time.
  await dinnerOn(3, "2032-02-06", stew.id);
  const list = (await listSwaps(1)).eligible;
  expect(list.map((item) => item.key)).toEqual([`card:${pie.id}`, `card:${soup.id}`, `card:${stew.id}`]);
  expect(list[2].reason).toBe("Also on Friday");
  await dinnerOn(4, "2032-02-08", stew.id);
  expect((await listSwaps(1)).eligible[2].reason).toBe("Also on Friday and Sunday");
  // It stays eligible.
  await swapMeal(1, `card:${stew.id}`);
  expect((await getPlanState(week)).days[0].meals[0].title).toBe("Vegetable stew");
});

it("keeps the eligible copy when recipes share a title and ingredients", async () => {
  const db = await getDb();
  const [unread, extra, good] = [await card("Twin bake", "potatoes"), await card("Twin bake", "potatoes"), await card("Twin bake", "potatoes", 20)];
  await db.update(libraryCards).set({ aiRead: false, sourceLines: ["potatoes"] }).where(eq(libraryCards.id, unread.id));
  await db.update(libraryCards).set({ course: "side" }).where(eq(libraryCards.id, extra.id));
  const list = await listSwaps(1);
  expect(list.eligible.map((item) => item.key)).toEqual([`card:${good.id}`]);
  expect(list.excluded).toEqual([]);
});
