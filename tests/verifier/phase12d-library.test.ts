// Independent swap checks. All selections use the real database and application store.
import { eq, sql } from "drizzle-orm";
import { beforeEach, expect, it, vi } from "vitest";
import { callCounters, resetCallCounters } from "@/lib/adapters/counter";
import { GET, POST } from "@/app/api/plan/meals/[id]/swap/route";
import { createSessionToken } from "@/lib/auth/session";
import { saveTyped } from "@/lib/breakfast/store";
import { getDb } from "@/lib/db";
import { apiCache, ingredientFoods, libraryCards, mealSwaps, pantryItems, people, planMeals, plans, settings, shoppingItems } from "@/lib/db/schema";
import { addPerson, addRules, listPeople, updateSettings } from "@/lib/household/store";
import { blankRow } from "@/lib/plan/board";
import { setChecked } from "@/lib/plan/checkoff";
import { editPortion } from "@/lib/plan/portion-edit";
import { getPlanState, listSwaps, somethingNew, swapMeal } from "@/lib/plan/store";
import type { Dish, PlanState } from "@/lib/plan/types";
import type { MadeFrom } from "@/lib/prep/types";

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => ({ value: createSessionToken() }) }) }));

const week = "2035-03-05", sunday = "2035-03-11", next = "2035-03-12";
const line = (name: string) => ({ name, query: name, qty: 100, unit: "g" as const, grams: 100 });
const original: Dish = {
  title: "Garden platter", ingredients: [line("radish")], cookMinutes: 12, extra: [],
  partial: false, summary: "", sourceType: null, sourceUrl: null, cuisine: null,
};
const meal = (plan: PlanState, id: number) => plan.days.flatMap(d => d.meals).find(m => m.id === id)!;
const key = (id: number) => "card:" + id;
const none = () => expect(Object.values(callCounters).map(c => c.count()).every(n => n === 0)).toBe(true);
const portion = (id: number, amount: number) => editPortion(id, { action: "set", amount, unit: "g" });

async function card(title: string, food: string, cookMinutes: number | null = 14, fields: Partial<typeof libraryCards.$inferInsert> = {}) {
  const [saved] = await (await getDb()).insert(libraryCards).values({
    title, ingredients: [line(food)], sourceType: "manual", tags: [], sourceLines: [], aiRead: true,
    mealTypes: ["dinner"], cookMinutes, ...fields,
  }).returning();
  return saved.id;
}
const dressing: MadeFrom = {
  batchId: 404, recipeName: "Velvet drizzle", mainInput: "lime", kind: "dressing",
  contents: ["lime"], stockKind: null, ratio: null, yieldGrams: 800, inputs: [],
};
async function stock(name: string, madeFrom: MadeFrom | null = null, grams = 800) {
  const [row] = await (await getDb()).insert(pantryItems).values({
    name, normalizedName: name, category: "produce", kind: "tracked", unit: "g", qty: grams,
    grams, source: madeFrom ? "prep" : "manual", madeFrom, useBy: next,
  }).returning();
  return row.id;
}

beforeEach(async () => {
  const db = await getDb();
  for (const table of [apiCache, shoppingItems, mealSwaps, planMeals, plans, people, settings, pantryItems, ingredientFoods, libraryCards]) await db.delete(table);
  await addPerson("Tess");
  const [tess] = await listPeople();
  await updateSettings({ maxCookMinutesWeekday: 30, maxCookMinutesWeekend: 45 });
  const [one, two] = await db.insert(plans).values([{ weekStart: week }, { weekStart: next }]).returning();
  await db.insert(planMeals).values([
    { ...blankRow(40, week, "dinner", "idea"), source: "ai", idea: original, planId: one.id },
    { ...blankRow(41, sunday, "dinner", "idea"), source: "ai", idea: original, attendees: [tess.id], planId: one.id },
    { ...blankRow(42, next, "lunch", "leftover", 41), planId: two.id },
  ]);
  resetCallCounters();
});

it("ranks even the excluded rows by stored picks and time and refuses hidden rows", async () => {
  const db = await getDb();
  await addRules((await listPeople())[0].id, "peanut", "allergy");
  const peanut = await card("Satay", "peanuts", 20);
  const roast = await card("Roast", "potatoes", 90);
  const forbidden = [];
  for (let i = 13; i > 0; --i) forbidden.push(await card("Slow " + i, "pear", i + 30));
  await db.update(planMeals).set({ altCards: [roast] }).where(eq(planMeals.id, 40));
  const list = await listSwaps(40);
  expect(list.eligible).toEqual([]);
  expect(list.remaining).toBe(5);
  expect(list.excluded).toEqual([
    { title: "Roast", reason: "90 min · Weekday limit 30 min" },
    { title: "Satay", reason: "Contains peanuts · Household allergy" },
    ...Array.from({ length: 8 }, (_, i) => ({ title: "Slow " + (i + 1), reason: (i + 31) + " min · Weekday limit 30 min" })),
  ]);
  for (const id of [peanut, roast, forbidden[0]]) await expect(swapMeal(40, key(id))).rejects.toMatchObject({ status: 409 });
  await expect(swapMeal(40)).rejects.toThrow(/Something new/);
  none();
});

it.each(["breakfast", "lunch", "dinner"] as const)("Something new on %s uses only one AI call and changes one slot", async slot => {
  await (await getDb()).update(planMeals).set({ slot }).where(eq(planMeals.id, 40));
  const result = await somethingNew(40);
  expect(callCounters.ai.count()).toBe(1);
  expect(callCounters.nutrition.count(), "Something new with an empty food cache").toBe(0);
  for (const service of ["storage", "fetcher", "youtube"] as const) expect(callCounters[service].count()).toBe(0);
  expect(meal(result, 40)).toMatchObject({ source: "ai", state: "ready" });
  expect(meal(result, 41).title).toBe(original.title);
});

it("rechecks the eater and the contents of an edited, renamed prep across Sunday, then commits 50 safe choices", async () => {
  const db = await getDb();
  const prep = await stock("picnic drizzle", dressing);
  const safe = ["oats", "barley", "squash", "pear", "apple", "potatoes"];
  const danger = ["peanut butter", "tahini", "shrimp", "beef", "picnic drizzle"];
  const ids = [];
  for (const food of [...danger, ...safe]) ids.push(await card("Plate with " + food, food));
  const first = await listSwaps(42, true);
  expect(first.eligible).toHaveLength(11);
  await addPerson("Lou");
  const [tess, lou] = await listPeople();
  for (const allergy of ["peanut", "sesame", "shellfish"]) await addRules(lou.id, allergy, "allergy");
  await addRules(lou.id, "vegetarian", "diet");
  expect((await listSwaps(41)).eligible.map(c => c.key)).toContain(key(ids[4]));
  await db.update(pantryItems).set({ madeFrom: { ...dressing, contents: ["lime", "tahini"] } }).where(eq(pantryItems.id, prep));
  for (const id of ids.slice(0, 5)) await expect(swapMeal(42, key(id), true)).rejects.toMatchObject({ status: 409 });
  expect((await listSwaps(42, true)).excluded).toContainEqual({ title: "Plate with picnic drizzle", reason: "Contains sesame · Household allergy" });
  let seed = 924317;
  for (let i = 0; i < 50; ++i) {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    const { eligible } = await listSwaps(41);
    expect(eligible).toHaveLength(i ? 5 : 6);
    const option = eligible[seed % eligible.length];
    const viewed = await swapMeal(42, option.key, true);
    expect(viewed.week).toBe(next);
    const lunch = meal(viewed, 42);
    expect(lunch).toMatchObject({ title: option.title, eaters: [tess.id, lou.id], date: next, state: "ready" });
    expect(safe).toContain(lunch.ingredients[0].name);
    const prior = await getPlanState(week);
    expect(meal(prior, 41)).toMatchObject({ title: option.title, eaters: [tess.id], servings: 3, date: sunday });
    expect(meal(prior, 40).title).toBe(original.title);
  }
  expect(await db.select().from(mealSwaps)).toHaveLength(50);
  await db.update(planMeals).set({ status: "eaten" }).where(eq(planMeals.id, 42));
  await expect(swapMeal(41)).rejects.toThrow(/leftovers have been eaten/);
  await expect(somethingNew(41)).rejects.toThrow(/leftovers have been eaten/);
  none();
});

it("rolls both portions and a purchase back on a history failure, then refreshes nutrition, coverage and shopping", async () => {
  const db = await getDb();
  await card("Fruit", "apple");
  await stock("apple", null, 60);
  await db.insert(ingredientFoods).values({
    name: "apple", normalizedName: "apple", query: "apple", source: "mock", fdcId: 1, matchedAt: new Date(),
    nutrients: { kcal: 52, protein: 0, carbs: 13, fat: 0, fiber: 2 }, allNutrients: [],
  });
  const plan = await portion(41, 300);
  await portion(42, 250);
  await setChecked(plan.shopping[0].id, true, week);
  const before = await getPlanState(week), afterWeek = await getPlanState(next);
  const bought = before.shopping.find(p => p.checked)!;
  expect(bought).toBeDefined();
  await db.execute(sql`CREATE FUNCTION reject_history() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'test'; END; $$`);
  await db.execute(sql`CREATE TRIGGER stop_history BEFORE INSERT ON meal_swaps FOR EACH ROW EXECUTE FUNCTION reject_history()`);
  try {
    await expect(swapMeal(42, undefined, true)).rejects.toThrow(/meal_swaps/);
  } finally {
    await db.execute(sql`DROP TRIGGER stop_history ON meal_swaps`);
    await db.execute(sql`DROP FUNCTION reject_history()`);
  }
  expect(await getPlanState(week)).toEqual(before);
  expect(await getPlanState(next)).toEqual(afterWeek);
  expect(await db.select().from(mealSwaps)).toHaveLength(0);
  const result = await swapMeal(41);
  expect(result.shopping).toContainEqual(bought);
  // Review item 7: apples are counted. 140 g short at 182 g an apple rounds up to 1.
  expect(result.shopping.find(s => s.name === "apple")).toMatchObject({ qty: 1, unit: "item" });
  for (const row of [meal(result, 41), meal(await getPlanState(next), 42)]) {
    expect(row.portion?.current).toBeNull();
    expect(row.macros?.totals.kcal).toBe(52);
  }
  none();
});

it("keeps reviewed typed breakfasts with no duration, filters other unknowns and rejects a batch with too little left", async () => {
  const db = await getDb();
  await db.update(planMeals).set({ slot: "breakfast" }).where(eq(planMeals.id, 40));
  const { ids } = await saveTyped([{ title: "Sunrise", ingredients: [line("banana")], cuisine: null }], true);
  await card("Other", "corn", null, { mealTypes: ["breakfast"] });
  await card("Cooked", "rice", 10, { mealTypes: ["breakfast"] });
  const made = { ...dressing, kind: "other" as const, recipeName: "Morning squares", breakfast: true, portions: 4 };
  const prep = await stock("morning squares", made);
  resetCallCounters();
  const list = await listSwaps(40);
  expect(list.eligible.map(c => c.title)).toEqual(["Morning squares", "Cooked", "Sunrise"]);
  expect(list.eligible.at(-1)).toMatchObject({ key: key(ids[0]), minutes: null });
  expect(list.excluded).toEqual([{ title: "Other", reason: "Cooking time unknown" }]);
  await db.update(pantryItems).set({ grams: 100 }).where(eq(pantryItems.id, prep));
  await expect(swapMeal(40, list.eligible[0].key)).rejects.toMatchObject({ status: 409 });
  expect((await listSwaps(40)).excluded).toContainEqual({ title: "Morning squares", reason: "Not enough portions" });
  expect(meal(await swapMeal(40, key(ids[0])), 40).title).toBe("Sunrise");
  none();
});

it("orders eligible ties and variety deterministically, honoring stored picks, preps, pantry, then ratings", async () => {
  const db = await getDb();
  const stored = await card("Stored", "cucumber", 30);
  const used = await card("With prep", "picnic drizzle", 27);
  const covered = await card("Covered", "pear", 25);
  const liked = await card("Liked", "carrot", 23);
  const fast = await card("Quick", "corn", 6);
  const a = await card("Alpha", "lime"), b = await card("Alpha", "lemon"), z = await card("Zulu", "garlic");
  const repeated = await card("Again", "fennel", 5);
  await stock("picnic drizzle", dressing);
  await stock("pear");
  await db.update(planMeals).set({ altCards: [stored] }).where(eq(planMeals.id, 40));
  await db.update(planMeals).set({ idea: { ...original, title: "Again" } }).where(eq(planMeals.id, 41));
  const [old] = await db.insert(plans).values({ weekStart: "2035-02-05" }).returning();
  await db.insert(planMeals).values({
    ...blankRow(45, "2035-02-05", "dinner", "idea"), planId: old.id, status: "cooked", rating: "loved",
    cardId: liked, idea: { ...original, title: "Liked", ingredients: [line("carrot")] }, source: "library",
  });
  const list = await listSwaps(40);
  expect(list.eligible.map(c => c.key)).toEqual([stored, used, covered, liked, fast, a, b, z, repeated].map(key));
  expect(await listSwaps(40)).toEqual(list);
  expect(meal(await swapMeal(40), 40).title).toBe(list.eligible[0].title);
  none();
});

it("the authenticated route never accepts either selection format after the eater or recipe changes", async () => {
  vi.stubEnv("APP_PASSWORD", "verifier-password");
  vi.stubEnv("SESSION_SECRET", "verifier-session-secret");
  try {
    const id = await card("Dipping sauce dinner", "tahini");
    const other = await card("Rice dinner", "rice");
    const url = "http://localhost/api/plan/meals/40/swap";
    const context = { params: Promise.resolve({ id: "40" }) };
    const get = async () => (await GET(new Request(url), context)).json();
    const post = async (data: object) => POST(new Request(url, { method: "POST", body: JSON.stringify(data) }), context);
    expect((await get()).eligible).toHaveLength(2);
    await addPerson("Jules");
    await addRules((await listPeople())[1].id, "sesame", "allergy");
    await (await getDb()).update(libraryCards).set({ ingredients: [line("sesame oil")] }).where(eq(libraryCards.id, other));
    for (const cardId of [id, other]) {
      for (const body of [{ cardId }, { choice: key(cardId) }]) expect((await post(body)).status).toBe(409);
    }
    const after = await get();
    expect(after.eligible).toEqual([]);
    expect(after.excluded).toEqual(["Dipping sauce dinner", "Rice dinner"].map(title => ({ title, reason: "Contains sesame · Household allergy" })));
    expect(meal(await getPlanState(week), 40).title).toBe(original.title);
    none();
  } finally {
    vi.unstubAllEnvs();
  }
});

it("first selection and re-selection of an imported recipe respect the zero-call swap budget", async () => {
  const id = await card("Fruit bowl", "apple", 10, { sourceType: "import" });
  const other = await card("Pear plate", "pear");
  await listSwaps(40);
  await listSwaps(40);
  none();
  await swapMeal(40, key(id));
  expect(callCounters.ai.count()).toBe(0);
  expect(callCounters.nutrition.count(), "Swap with an unlooked-up import").toBe(0);
  none();
  resetCallCounters();
  await swapMeal(40, key(other));
  await swapMeal(40, key(id));
  none();
});
