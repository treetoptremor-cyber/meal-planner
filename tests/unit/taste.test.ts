// Taste learning: ratings and swaps are remembered, move what gets planned, keep "Not again"
// off the plan, rest recent dinners, and tell the AI what the household likes.
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { mockAi, type AiPrompt } from "@/lib/adapters/ai";
import { getDb } from "@/lib/db";
import {
  aiCalls,
  apiCache,
  cookEvents,
  ingredientFoods,
  libraryCards,
  mealSwaps,
  pantryItems,
  people,
  planMeals,
  plans,
  settings,
  shoppingItems,
} from "@/lib/db/schema";
import { addPerson } from "@/lib/household/store";
import type { MealType } from "@/lib/library/types";
import { addDays } from "@/lib/pantry/amounts";
import { cookMeal, undoCook } from "@/lib/plan/cook";
import { generatePlan, somethingNew, swapMeal, updateMeal } from "@/lib/plan/store";
import { TasteModel, type History, type PastMeal } from "@/lib/plan/taste";
import type { Dish, MealStatus, PlanState, Rating, Slot } from "@/lib/plan/types";
import { mealPatchBody } from "@/lib/plan/validation";

const WEEK = "2026-12-14";
const week = (offset: number) => addDays(WEEK, offset * 7);

const dish = (title: string, cuisine: string | null = null, food = "potatoes"): Dish => ({
  title,
  summary: "",
  cuisine,
  cookMinutes: 25,
  ingredients: [{ name: food, qty: 100, unit: "g", grams: 100, query: food }],
  extra: [],
  partial: false,
  sourceUrl: null,
  sourceType: null,
});

describe("the taste model", () => {
  let nextId = 1;
  const past = (
    what: Dish,
    rating: Rating | null,
    options: { date?: string; status?: MealStatus; cardId?: number | null; slot?: Slot } = {},
  ): PastMeal => ({
    id: nextId++,
    date: options.date ?? addDays(WEEK, -40),
    slot: options.slot ?? "dinner",
    status: options.status ?? "cooked",
    rating,
    cardId: options.cardId ?? null,
    dish: what,
  });
  const model = (meals: PastMeal[], swaps: History["swaps"] = []) => new TasteModel({ meals, swaps }, WEEK, new Map());

  it("says nothing with no history", () => {
    const empty = model([]);
    expect(empty.liking(dish("Green curry", "Thai"), 1)).toBe(0);
    expect(empty.restPenalty(dish("Green curry", "Thai"), 1, WEEK)).toBe(0);
    expect(empty.rejected(dish("Green curry", "Thai"), 1)).toBe(false);
    expect(empty.summary()).toBeNull();
    expect(empty.canExplore).toBe(false);
  });

  it("ranks loved above cooked, cooked above fine, and fine above never", () => {
    const score = (rating: Rating | null) => model([past(dish("Stew"), rating)]).liking(dish("Stew"), null);
    expect(score("loved")).toBeGreaterThan(score(null));
    expect(score(null)).toBeGreaterThan(score("fine"));
    expect(score("fine")).toBeGreaterThan(0);
    expect(score("never")).toBeLessThan(0);
  });

  it("counts cooking a dish again as liking it more", () => {
    const once = model([past(dish("Stew"), null)]);
    const thrice = model([1, 2, 3].map(() => past(dish("Stew"), null)));
    expect(thrice.liking(dish("Stew"), null)).toBeGreaterThan(once.liking(dish("Stew"), null));
  });

  it("carries a liking over to other dishes of the same cuisine, protein and style", () => {
    const thai = model([past(dish("Green curry", "Thai"), "loved"), past(dish("Larb", "Thai"), "loved")]);
    expect(thai.liking(dish("Basil stir fry", "Thai"), null)).toBeGreaterThan(0);
    expect(thai.liking(dish("Schnitzel", "German"), null)).toBe(0);

    const salmon = model([past(dish("Miso salmon", null, "salmon"), "loved")]);
    expect(salmon.liking(dish("Salmon cakes", null, "salmon"), null)).toBeGreaterThan(0);

    const soups = model([past(dish("Leek soup"), "loved")]);
    expect(soups.liking(dish("Barley soup"), null)).toBeGreaterThan(0);
    expect(soups.liking(dish("Barley risotto"), null)).toBe(0);
  });

  it("counts a swap a little against a dish, and a skip less than that", () => {
    const stew = dish("Stew");
    const swapped = model([], [{ date: WEEK, cardId: null, dish: stew }]).liking(stew, null);
    const skipped = model([past(stew, null, { status: "skipped", date: WEEK })]).liking(stew, null);
    expect(swapped).toBeLessThan(skipped);
    expect(skipped).toBeLessThan(0);
    expect(skipped).toBeGreaterThan(-1);
  });

  it("counts older meals for less", () => {
    const recent = model([past(dish("Stew"), "loved", { date: addDays(WEEK, -10) })]);
    const old = model([past(dish("Stew"), "loved", { date: addDays(WEEK, -360) })]);
    expect(recent.liking(dish("Stew"), null)).toBeGreaterThan(old.liking(dish("Stew"), null) * 2);
  });

  it("goes by the latest rating for whether a dish is turned down", () => {
    const stew = dish("Stew");
    const soured = model([past(stew, "loved", { date: "2026-10-01" }), past(stew, "never", { date: "2026-11-01" })]);
    expect(soured.rejected(stew, null)).toBe(true);
    const redeemed = model([past(stew, "never", { date: "2026-10-01" }), past(stew, "fine", { date: "2026-11-01" })]);
    expect(redeemed.rejected(stew, null)).toBe(false);
  });

  it("knows a dish by its card, and by its title when there is no card", () => {
    const history = model([past(dish("Stew"), "never", { cardId: 7 })]);
    expect(history.rejected(dish("Renamed stew"), 7)).toBe(true);
    expect(history.rejected(dish("stew"), null)).toBe(true);
    expect(history.rejected(dish("Other stew"), 8)).toBe(false);
  });

  it("rests a dinner for having been planned lately, less as it gets further off", () => {
    const stew = dish("Stew");
    const had = (days: number) =>
      model([past(stew, null, { status: "planned", date: addDays(WEEK, -days) })]).restPenalty(stew, null, WEEK);
    expect(had(5)).toBeGreaterThan(had(12));
    expect(had(12)).toBeGreaterThan(had(19));
    expect(had(19)).toBeGreaterThan(0);
    expect(had(25)).toBe(0);
  });

  it("does not rest for skipped meals, breakfasts, or meals of the week being planned", () => {
    const stew = dish("Stew");
    const rest = (meal: PastMeal) => model([meal]).restPenalty(stew, null, WEEK);
    expect(rest(past(stew, null, { status: "skipped", date: addDays(WEEK, -3) }))).toBe(0);
    expect(rest(past(stew, null, { slot: "breakfast", date: addDays(WEEK, -3) }))).toBe(0);
    expect(rest(past(stew, null, { status: "planned", date: addDays(WEEK, 2) }))).toBe(0);
  });

  it("describes clear likes and dislikes for the AI", () => {
    const summary = model([
      past(dish("Green curry", "Thai"), "loved", { date: WEEK }),
      past(dish("Larb", "Thai"), "loved", { date: WEEK }),
      past(dish("Borscht", "Russian"), "never", { date: WEEK }),
    ]).summary();
    expect(summary?.enjoys).toContain("thai");
    expect(summary?.less_keen_on).toContain("russian");
  });
});

// ---- Against the planner and the database. ----

async function wipe() {
  const db = await getDb();
  for (const table of [
    mealSwaps,
    cookEvents,
    shoppingItems,
    planMeals,
    plans,
    apiCache,
    aiCalls,
    ingredientFoods,
    libraryCards,
    pantryItems,
    people,
    settings,
  ]) {
    await db.delete(table);
  }
}

async function card(title: string, cuisine: string, food: string, mealTypes: MealType[] = ["dinner"]): Promise<number> {
  const [row] = await (await getDb())
    .insert(libraryCards)
    .values({
      title,
      summary: "",
      sourceUrl: `https://cards.example.com/${title.replace(/\W+/g, "-").toLowerCase()}`,
      sourceType: "blog",
      ingredients: [{ name: food, qty: 100, unit: "g" as const, grams: 100, query: food }],
      tags: [],
      cuisine,
      cookMinutes: 25,
      mealTypes,
      sourceLines: [],
      partial: false,
    })
    .returning({ id: libraryCards.id });
  return row.id;
}

const FOODS = ["chicken thighs", "black beans", "salmon", "lentils", "ground turkey", "chickpeas", "ground beef", "tofu"];
const CUISINES = ["American", "Mexican", "Japanese", "Indian", "Italian", "Greek", "French", "Korean"];

async function dinners(count: number): Promise<void> {
  for (let index = 0; index < count; index++) {
    await card(`Dinner ${index + 1}`, CUISINES[index % CUISINES.length], FOODS[index % FOODS.length]);
  }
}

async function breakfasts(): Promise<void> {
  await card("Oats and banana", "American", "rolled oats", ["breakfast"]);
  await card("Eggs on toast", "American", "eggs", ["breakfast"]);
  await card("Yogurt and berries", "American", "yogurt", ["breakfast"]);
}

const at = (state: PlanState, offset: number, slot: Slot = "dinner") =>
  state.days[offset].meals.find((meal) => meal.slot === slot)!;
const dinnerTitles = (state: PlanState) => state.days.map((_, offset) => at(state, offset).title!);

/** Cooked dinners from long enough ago that nothing is resting. */
async function history(meals: { what: Dish; rating: Rating | null }[]): Promise<void> {
  const db = await getDb();
  const [plan] = await db.insert(plans).values({ weekStart: week(-12) }).returning();
  await db.insert(planMeals).values(
    meals.map(({ what, rating }, index) => ({
      planId: plan.id,
      date: addDays(week(-12), index),
      slot: "dinner" as const,
      kind: "idea" as const,
      idea: what,
      source: "ai" as const,
      status: "cooked" as const,
      rating,
      alternates: [],
      seen: [],
    })),
  );
}

interface Asked {
  taste?: { enjoys?: string[]; less_keen_on?: string[] };
  avoid: string[];
  dinner_cards?: { id: number; title: string; history?: string }[];
  slots: { day: string; meal: Slot; something_different?: boolean }[];
}
const asked = (index = 0) => JSON.parse(mockAi.prompts[index].input) as Asked;

describe("taste in the planner", () => {
  beforeEach(async () => {
    mockAi.reset();
    await wipe();
    await addPerson("Ana");
    await breakfasts();
  });

  it("saves a rating on a cooked meal, changes it, and takes it back", async () => {
    await dinners(10);
    const meal = at(await generatePlan(WEEK), 0);
    expect(meal.rating).toBeNull();
    await cookMeal(meal.id);
    expect(at(await updateMeal(meal.id, { rating: "loved" }), 0).rating).toBe("loved");
    expect(at(await updateMeal(meal.id, { rating: "fine" }), 0).rating).toBe("fine");
    expect(at(await updateMeal(meal.id, { rating: null }), 0).rating).toBeNull();
  });

  it("refuses a rating on a meal that isn't cooked, and a rating that isn't one", async () => {
    await dinners(10);
    const meal = at(await generatePlan(WEEK), 0);
    await expect(updateMeal(meal.id, { rating: "loved" })).rejects.toThrow(/Mark this meal cooked/);
    expect(mealPatchBody.safeParse({ rating: "amazing" }).success).toBe(false);
    expect(mealPatchBody.safeParse({ rating: "never" }).success).toBe(true);
  });

  it("drops the rating when the cooking is undone", async () => {
    await dinners(10);
    const meal = at(await generatePlan(WEEK), 0);
    await cookMeal(meal.id);
    await updateMeal(meal.id, { rating: "never" });
    expect(at(await undoCook(meal.id), 0).rating).toBeNull();
  });

  it("remembers what was swapped away from, by Swap and by Something new", async () => {
    await dinners(15);
    const state = await generatePlan(WEEK);
    const first = at(state, 2);
    const swapped = at(await swapMeal(first.id), 2);
    let rows = await (await getDb()).select().from(mealSwaps);
    expect(rows.map((row) => row.dish.title)).toEqual([first.title]);
    expect(rows[0].cardId).not.toBeNull();

    await somethingNew(first.id);
    rows = await (await getDb()).select().from(mealSwaps);
    expect(rows.map((row) => row.dish.title).sort()).toEqual([first.title, swapped.title].sort());
  });

  it("doesn't bring last week's dinners back while there are enough others", async () => {
    await dinners(20);
    const one = dinnerTitles(await generatePlan(week(0)));
    const two = dinnerTitles(await generatePlan(week(1)));
    expect(two.filter((title) => one.includes(title))).toEqual([]);
  });

  it("still fills the week when the library is too small to rest anything", async () => {
    await dinners(7);
    await generatePlan(week(0));
    const two = await generatePlan(week(1));
    expect(new Set(dinnerTitles(two)).size).toBe(7);
    expect(two.days.every((_, offset) => at(two, offset).source === "library")).toBe(true);
  });

  it("never plans a recipe marked Not again, in a new week or by swapping", async () => {
    await dinners(9);
    const state = await generatePlan(week(0));
    const meal = at(state, 0);
    await cookMeal(meal.id);
    await updateMeal(meal.id, { rating: "never" });

    // Far enough on that resting plays no part.
    const later = await generatePlan(week(8));
    expect(dinnerTitles(later)).not.toContain(meal.title);
    let next = later;
    for (let turn = 0; turn < 4; turn++) {
      next = await swapMeal(at(next, 1).id).catch(() => next);
      expect(dinnerTitles(next)).not.toContain(meal.title);
    }
  });

  it("doesn't place a written meal marked Not again, and tells the AI not to write it", async () => {
    await history([{ what: dish("Liver and onions"), rating: "never" }]);
    mockAi.setResponse("plan-meals", (prompt: AiPrompt) => ({
      slots: (JSON.parse(prompt.input) as Asked).slots.map((slot, index) => ({
        index,
        options: ["Liver and onions", `Potato dish ${index}`].map((title) => ({
          title,
          summary: "A simple dish.",
          cuisine: null,
          cook_minutes: 20,
          ingredients: [{ name: "potatoes", qty: 100, unit: "g", grams: 100, query: "potatoes" }],
        })),
      })),
    }));
    const state = await generatePlan(WEEK);
    expect(asked().avoid).toContain("Liver and onions");
    expect(dinnerTitles(state)).not.toContain("Liver and onions");
  });

  it("plans more of a cuisine the household has loved", async () => {
    // Twenty dinners alike in everything but cuisine; ten are Thai, and they come last by id.
    for (let index = 0; index < 10; index++) await card(`Plain ${index + 1}`, `Elsewhere ${index}`, "potatoes");
    for (let index = 0; index < 10; index++) await card(`Siam ${index + 1}`, "Thai", "potatoes");
    const thai = (state: PlanState) => dinnerTitles(state).filter((title) => title.startsWith("Siam")).length;
    const before = thai(await generatePlan(week(-30)));

    await (await getDb()).delete(planMeals);
    await (await getDb()).delete(plans);
    await history(["A", "B", "C", "D"].map((name) => ({ what: dish(`Old Thai ${name}`, "Thai"), rating: "loved" })));
    expect(thai(await generatePlan(WEEK))).toBeGreaterThan(before);
  });

  it("tells the AI nothing about taste until there is something to tell", async () => {
    await dinners(20);
    await generatePlan(WEEK);
    expect(asked().taste).toBeUndefined();
    expect(asked().dinner_cards!.every((line) => line.history === undefined)).toBe(true);
    expect(asked().slots.some((slot) => slot.something_different)).toBe(false);
  });

  it("tells the AI what is enjoyed and how a recipe has gone before", async () => {
    await dinners(8);
    const state = await generatePlan(week(0));
    const meal = at(state, 0);
    await cookMeal(meal.id);
    await updateMeal(meal.id, { rating: "loved" });

    mockAi.reset();
    await generatePlan(week(1));
    expect(asked().taste?.enjoys?.length).toBeGreaterThan(0);
    const line = asked().dinner_cards!.find((item) => item.title === meal.title);
    expect(line?.history).toContain("loved");
  });

  it("asks for something different on Saturday once enough meals have been cooked", async () => {
    await dinners(20);
    await history(["A", "B", "C", "D", "E", "F"].map((name) => ({ what: dish(`Old favorite ${name}`), rating: null })));
    await generatePlan(WEEK);
    const marked = asked().slots.filter((slot) => slot.something_different);
    expect(marked).toEqual([expect.objectContaining({ day: "Saturday", meal: "dinner" })]);
  });

  it("sets no day aside with only a few meals cooked", async () => {
    await dinners(20);
    await history(["A", "B", "C"].map((name) => ({ what: dish(`Old favorite ${name}`), rating: "loved" })));
    await generatePlan(WEEK);
    expect(asked().slots.some((slot) => slot.something_different)).toBe(false);
  });
});

describe("deleting a planned meal", () => {
  it("takes its swaps with it", async () => {
    mockAi.reset();
    await wipe();
    await addPerson("Ana");
    await breakfasts();
    await dinners(15);
    const meal = at(await generatePlan(WEEK), 2);
    await swapMeal(meal.id);
    await (await getDb()).delete(planMeals).where(eq(planMeals.id, meal.id));
    expect(await (await getDb()).select().from(mealSwaps)).toEqual([]);
  });
});
