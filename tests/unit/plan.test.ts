// Phase 5 "Done when", with the mock AI and mock FoodData Central.
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mockAi, type AiPrompt } from "@/lib/adapters/ai";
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
import { addPerson, addRules, listPeople, removePerson } from "@/lib/household/store";
import { deleteCard } from "@/lib/library/store";
import type { MealType } from "@/lib/library/types";
import { addDays } from "@/lib/pantry/amounts";
import { addItems } from "@/lib/pantry/store";
import type { Category, ItemDraft, Unit } from "@/lib/pantry/types";
import { sectionOf } from "@/lib/plan/foods";
import { shoppingList } from "@/lib/plan/shopping";
import { cookMeal } from "@/lib/plan/cook";
import { generatePlan, getPlanState, replanWeek, somethingNew, swapMeal, updateMeal } from "@/lib/plan/store";
import type { MealView, PlanState } from "@/lib/plan/types";
import { mondayOf } from "@/lib/plan/week";
import { mealPatchBody, weekParam } from "@/lib/plan/validation";

const WEEK = "2026-12-14";
const NEXT = "2026-12-21";

beforeEach(async () => {
  vi.unstubAllEnvs();
  resetCallCounters();
  mockAi.reset();
  await wipe();
});

async function wipe() {
  const db = await getDb();
  for (const table of [shoppingItems, planMeals, plans, apiCache, aiCalls, ingredientFoods, libraryCards, pantryItems, people, settings]) {
    await db.delete(table);
  }
}

const counts = () => ({
  ai: callCounters.ai.count(),
  search: callCounters.nutrition.count("search"),
  foods: callCounters.nutrition.count("foods"),
});
const NONE = { ai: 0, search: 0, foods: 0 };

async function household(...members: [name: string, rules?: string][]) {
  for (const [name] of members) await addPerson(name);
  const saved = await listPeople();
  for (const [index, [, rules]] of members.entries()) if (rules) await addRules(saved[index].id, rules, "allergy");
  return (await listPeople()).map((person) => person.id);
}

interface CardSpec {
  title: string;
  ingredients: string[];
  cuisine?: string;
  mealTypes?: MealType[];
  minutes?: number;
  partial?: boolean;
  sourceLines?: string[];
}

async function card(spec: CardSpec): Promise<number> {
  const [row] = await (await getDb())
    .insert(libraryCards)
    .values({
      title: spec.title,
      summary: "",
      sourceUrl: `https://cards.example.com/${spec.title.replace(/\W+/g, "-").toLowerCase()}`,
      sourceType: "blog",
      ingredients: spec.ingredients.map((name) => ({ name, qty: 100, unit: "g" as const, grams: 100, query: name })),
      tags: [],
      cuisine: spec.cuisine ?? null,
      cookMinutes: spec.minutes ?? 25,
      mealTypes: spec.mealTypes ?? ["dinner"],
      sourceLines: spec.sourceLines ?? [],
      partial: spec.partial ?? false,
    })
    .returning({ id: libraryCards.id });
  return row.id;
}

const SEVEN: CardSpec[] = [
  { title: "Chicken rice", ingredients: ["chicken thighs", "rice"], cuisine: "American" },
  { title: "Bean tacos", ingredients: ["black beans", "tomatoes"], cuisine: "Mexican" },
  { title: "Salmon greens", ingredients: ["salmon", "spinach"], cuisine: "Japanese" },
  { title: "Lentil curry", ingredients: ["lentils", "onions"], cuisine: "Indian" },
  { title: "Turkey pasta", ingredients: ["ground turkey", "pasta"], cuisine: "Italian" },
  { title: "Chickpea salad", ingredients: ["chickpeas", "bell pepper"], cuisine: "Greek" },
  { title: "Beef potatoes", ingredients: ["ground beef", "potatoes"], cuisine: "French" },
];

/** Breakfast cards the planner may use on its own: three options cover every morning. */
const BREAKFAST_CARDS: CardSpec[] = [
  { title: "Oats and banana", ingredients: ["rolled oats", "banana"], mealTypes: ["breakfast"] },
  { title: "Eggs on toast", ingredients: ["eggs", "bread"], mealTypes: ["breakfast"] },
  { title: "Yogurt and berries", ingredients: ["yogurt", "blueberries"], mealTypes: ["breakfast"] },
];

const addCards = async (specs: CardSpec[]) => {
  for (const spec of specs) await card(spec);
};

const food = (name: string, grams: number | null, useBy: string | null, extra: Partial<ItemDraft> = {}): ItemDraft => ({
  name,
  category: "produce" as Category,
  kind: "tracked",
  qty: grams ?? 1,
  unit: (grams ? "g" : "item") as Unit,
  grams,
  status: "in",
  useBy,
  ...extra,
});

const stock = (...items: ItemDraft[]) => addItems(items, "manual");

const meals = (state: PlanState) => state.days.flatMap((day) => day.meals);
const at = (state: PlanState, day: number, slot: "breakfast" | "lunch" | "dinner"): MealView =>
  state.days[day].meals.find((meal) => meal.slot === slot)!;
const dinners = (state: PlanState) => state.days.map((_, day) => at(state, day, "dinner"));
const rowFor = async (id: number) => (await (await getDb()).select().from(planMeals).where(eq(planMeals.id, id)))[0];
const buying = (state: PlanState) => state.shopping.map((item) => item.name);

describe("a library that covers the week", () => {
  it("is used for every open slot, with one call that writes no new meals", async () => {
    await household(["Ana"], ["Bo"]);
    await addCards([...SEVEN, ...BREAKFAST_CARDS]);
    const state = await generatePlan(WEEK);

    expect(counts().ai).toBe(1);
    expect(meals(state)).toHaveLength(21);
    expect(meals(state).every((meal) => meal.state === "ready" && meal.source === "library")).toBe(true);
    expect(new Set(dinners(state).map((meal) => meal.title)).size).toBe(7);
    expect(dinners(state).every((meal) => meal.sourceUrl?.startsWith("https://cards.example.com/"))).toBe(true);
    // The first week has no Sunday before it.
    expect(at(state, 0, "lunch").kind).toBe("idea");
    for (let day = 1; day < 7; day++) {
      expect(at(state, day, "lunch")).toMatchObject({ kind: "leftover", title: at(state, day - 1, "dinner").title, servings: 2 });
    }
    // Two eaters, two for tomorrow's lunch. Sunday cooks for next Monday too.
    expect(dinners(state).map((meal) => meal.servings)).toEqual([4, 4, 4, 4, 4, 4, 4]);
    expect(at(state, 0, "lunch").servings).toBe(2);
  });

  it("keeps main protein and cuisine apart on back-to-back days when it can", async () => {
    await household(["Ana"]);
    await addCards([
      { title: "A", ingredients: ["chicken thighs"], cuisine: "Italian" },
      { title: "B", ingredients: ["chicken breast"], cuisine: "Italian" },
      { title: "C", ingredients: ["chicken thighs"], cuisine: "Italian" },
      { title: "D", ingredients: ["chicken thighs"], cuisine: "Italian" },
      { title: "E", ingredients: ["black beans"], cuisine: "Mexican" },
      { title: "F", ingredients: ["lentils"], cuisine: "Indian" },
      { title: "G", ingredients: ["salmon"], cuisine: "Japanese" },
    ]);
    const order = dinners(await generatePlan(WEEK)).map((meal) => "ABCD".includes(meal.title!));
    expect(order).toEqual([true, false, true, false, true, false, true]);
  });

  it("skips cards that break a rule, partial cards for anyone with a rule, and blank cards", async () => {
    await household(["Ana", "peanut"]);
    await addCards([
      { title: "Pesto pasta", ingredients: ["pesto", "pasta"] },
      { title: "Plain noodles", ingredients: ["rice noodles"], sourceLines: ["2 tbsp crushed peanuts"] },
      { title: "Half read", ingredients: ["rice"], partial: true },
      { title: "Blank", ingredients: [] },
      { title: "Pudding", ingredients: ["rice"], mealTypes: ["dessert"] },
      { title: "Rice and beans", ingredients: ["rice", "black beans"] },
    ]);
    const state = await generatePlan(WEEK);
    const titles = meals(state).map((meal) => meal.title);
    for (const title of ["Pesto pasta", "Plain noodles", "Half read", "Blank", "Pudding"]) expect(titles).not.toContain(title);
    expect(titles).toContain("Rice and beans");
    expect(at(state, 0, "dinner").checkLabels).toBe(true);
  });
});

describe("an empty library", () => {
  it("is filled by exactly one AI call: written lunches and dinners without alternates, breakfast options with two", async () => {
    await household(["Ana"], ["Bo"]);
    const state = await generatePlan(WEEK);

    expect(counts().ai).toBe(1);
    expect(meals(state).every((meal) => meal.state === "ready" && meal.source === "ai")).toBe(true);
    for (const meal of [...dinners(state), at(state, 0, "lunch")]) {
      expect((await rowFor(meal.id)).alternates).toHaveLength(0);
    }
    expect((await rowFor(at(state, 0, "breakfast").id)).alternates).toHaveLength(2);
    expect(at(state, 0, "dinner").macros!.totals.kcal).toBeGreaterThan(0);
    // The browser never gets the alternates or the food searches.
    expect(JSON.stringify(state)).not.toMatch(/alternates|"query"/);
  });

  it("retries every rejected slot in one second call, and flags what still fails", async () => {
    await household(["Ana", "peanut"]);
    const ingredient = (name: string) => ({ name, qty: 100, unit: "g", grams: 100, query: name });
    const meal = (title: string, name: string) => ({
      title,
      summary: "A dish.",
      cuisine: null,
      cook_minutes: 20,
      ingredients: [ingredient(name)],
    });
    const answer = (prompt: AiPrompt) => {
      const { slots, round } = JSON.parse(prompt.input) as { slots: { index: number; day: string }[]; round: number };
      return {
        slots: slots.map(({ index, day }) => ({
          index,
          options: [0, 1, 2].map((option) =>
            // Tuesday never comes right; Wednesday does on the second try.
            day === "Tuesday" || (day === "Wednesday" && round === 1)
              ? meal(`${day} ${option}`, "basil pesto")
              : meal(`${day} ${option} ${round}`, "rice"),
          ),
        })),
      };
    };
    mockAi.setResponse("plan-meals", answer);
    const state = await generatePlan(WEEK);

    expect(counts().ai).toBe(2);
    expect(JSON.parse(mockAi.prompts[1].input).slots.map((slot: { day: string }) => slot.day)).toEqual(["Tuesday", "Wednesday"]);
    expect(at(state, 1, "dinner")).toMatchObject({ state: "needs_pick", title: null, source: null });
    expect(at(state, 2, "lunch")).toMatchObject({ state: "needs_pick", title: null });
    expect(at(state, 2, "dinner").state).toBe("ready");
    expect(JSON.stringify(state)).not.toContain("pesto");
  });

  it("saves nothing when the AI can't give a usable answer", async () => {
    await household(["Ana"]);
    mockAi.setResponse("plan-meals", { slots: "none" });
    await expect(generatePlan(WEEK)).rejects.toThrow("could not use");
    expect(counts().ai).toBe(2);
    expect(await (await getDb()).select().from(plans)).toHaveLength(0);
  });

  it("never stores or shows cooking steps from the AI", async () => {
    await household(["Ana"]);
    mockAi.setResponse("plan-meals", (prompt: AiPrompt) => ({
      slots: (JSON.parse(prompt.input) as { slots: { index: number }[] }).slots.map(({ index }) => ({
        index,
        options: [
          {
            title: "Preheat the oven to 400.",
            summary: "A dish.",
            cuisine: null,
            cook_minutes: 20,
            ingredients: [{ name: "rice", qty: 1, unit: "cup", grams: 100, query: "rice" }],
          },
          {
            title: "Chicken traybake",
            summary: "Chicken and potatoes. Roast the chicken for 40 minutes until golden.",
            cuisine: null,
            cook_minutes: 20,
            ingredients: [{ name: "rice", qty: 1, unit: "cup", grams: 100, query: "rice" }],
          },
          {
            title: "Quick bowl",
            summary: "A bowl.",
            cuisine: null,
            cook_minutes: 20,
            ingredients: [{ name: "onion, fry until soft", qty: 1, unit: "item", grams: 100, query: "onion" }],
          },
        ],
      })),
    }));
    await generatePlan(WEEK);
    const db = await getDb();
    const stored = JSON.stringify([await db.select().from(planMeals), await db.select().from(apiCache)]);
    for (const step of ["Preheat", "Roast the", "until golden", "until soft"]) expect(stored).not.toContain(step);
    expect(stored).toContain("Chicken and potatoes.");
  });
});

describe("call budgets", () => {
  it("looks up only new ingredients, and repeating a question costs nothing", async () => {
    await household(["Ana"]);
    await generatePlan(WEEK);
    expect(callCounters.ai.count()).toBe(1);
    expect(callCounters.nutrition.count("search")).toBeGreaterThan(0);

    resetCallCounters();
    await getPlanState(WEEK);
    await generatePlan(WEEK);
    expect(counts()).toEqual(NONE);

    // The same week asked for again from scratch.
    await (await getDb()).delete(plans);
    await generatePlan(WEEK);
    expect(counts()).toEqual(NONE);
  });

  it("Something new replaces an AI meal with one call for one new meal", async () => {
    await household(["Ana"]);
    const state = await generatePlan(WEEK);
    const meal = at(state, 2, "dinner");
    const titles = [meal.title];
    resetCallCounters();

    for (let swap = 1; swap <= 3; swap++) {
      titles.push(at(await somethingNew(meal.id), 2, "dinner").title);
      expect(counts()).toEqual({ ai: swap, search: 0, foods: 0 });
      // One meal comes back, with no alternates kept for later.
      expect((await rowFor(meal.id)).alternates).toEqual([]);
    }
    expect(new Set(titles).size).toBe(4);
  });

  it("swaps to the next-best library card first", async () => {
    await household(["Ana"]);
    // Seven dinners and Monday's lunch use eight cards, so a ninth is left over.
    await addCards([
      ...SEVEN,
      ...BREAKFAST_CARDS,
      { title: "Spare", ingredients: ["eggs"], cuisine: "Thai" },
      { title: "Spare two", ingredients: ["tofu"], cuisine: "Korean" },
    ]);
    const state = await generatePlan(WEEK);
    resetCallCounters();
    const used = new Set(meals(state).map((meal) => meal.title));
    const next = await swapMeal(at(state, 3, "dinner").id);
    expect(used.has(at(next, 3, "dinner").title)).toBe(false);
    expect(at(next, 3, "dinner").source).toBe("library");
    expect(at(next, 4, "lunch").title).toBe(at(next, 3, "dinner").title);
    expect(counts()).toEqual(NONE);
  });
});

describe("pantry and shopping", () => {
  const soon = [
    food("kale", 400, addDays(WEEK, 2)),
    food("ground turkey", 450, addDays(WEEK, 1), { category: "meat_seafood" }),
    food("mushrooms", 300, addDays(WEEK, 3)),
  ];
  const later = [food("carrots", 2000, addDays(WEEK, 20)), food("rice", 5000, addDays(WEEK, 300))];

  const usedByWednesday = (state: PlanState) =>
    state.days.slice(0, 3).flatMap((day) => day.meals.flatMap((meal) => meal.ingredients.map((item) => item.name)));

  it("uses the three earliest use-by foods by Wednesday, from AI ideas", async () => {
    await household(["Ana"]);
    await stock(...later, ...soon);
    const state = await generatePlan(WEEK);
    expect(usedByWednesday(state)).toEqual(expect.arrayContaining(["kale", "ground turkey", "mushrooms"]));
  });

  it("uses them by Wednesday from the library too", async () => {
    await household(["Ana"]);
    await stock(...later, ...soon);
    await addCards([
      ...SEVEN,
      ...BREAKFAST_CARDS,
      { title: "Kale soup", ingredients: ["kale", "white beans"], cuisine: "Tuscan" },
      { title: "Mushroom toast", ingredients: ["mushrooms", "bread"], cuisine: "British" },
    ]);
    const state = await generatePlan(WEEK);
    expect(callCounters.ai.count()).toBe(1);
    expect(dinners(state).every((meal) => meal.source === "library")).toBe(true);
    expect(usedByWednesday(state)).toEqual(expect.arrayContaining(["kale", "ground turkey", "mushrooms"]));
  });

  it("leaves what is in the pantry off the list, and adds low and out staples", async () => {
    await household(["Ana"]);
    await addCards([...SEVEN, ...BREAKFAST_CARDS]);
    await stock(
      food("rice", 5000, null),
      food("Chicken Thighs", 5000, null),
      food("black beans", 5000, null),
      food("potatoes", 150, null),
      food("cumin", 50, null, { kind: "staple", category: "spices", status: "low" }),
      food("salt", 500, null, { kind: "staple", category: "spices", status: "out" }),
      food("olive oil", 500, null, { kind: "staple", category: "oils_condiments" }),
    );
    const state = await generatePlan(WEEK);
    const list = buying(state);
    expect(list).not.toContain("rice");
    expect(list).not.toContain("chicken thighs");
    expect(list).not.toContain("black beans");
    expect(list).not.toContain("olive oil");
    expect(list).toEqual(expect.arrayContaining(["cumin", "salt", "salmon", "lentils"]));
    // 4 servings of 100 g, less the 150 g at home (and 1 more when Monday lunch repeats it).
    const potatoes = state.shopping.find((item) => item.name === "potatoes")!;
    const servings = meals(state)
      .filter((meal) => meal.kind === "idea" && meal.title === "Beef potatoes")
      .reduce((sum, meal) => sum + meal.servings, 0);
    // Potatoes are bought by the piece, about 210 g each.
    expect(potatoes).toMatchObject({ qty: Math.ceil((servings * 100 - 150) / 210), unit: "item", section: "produce" });

    // Adding it to the pantry takes it off the list.
    await stock(food("potatoes", 5000, null));
    expect(buying(await getPlanState(WEEK))).not.toContain("potatoes");
  });

  it("compares in grams when the units differ", () => {
    const at = (qty: number, unit: Unit, grams: number | null) => ({
      name: "rice",
      category: "grains_pasta" as const,
      kind: "tracked" as const,
      status: "in" as const,
      qty,
      unit,
      grams,
    });
    const need = (qty: number, unit: Unit, grams: number | null) => ({ name: "rice", qty, unit, grams });
    // 2 cups (300 g) against a 1 lb bag: enough. 4 cups (600 g): 146 g short, weighed, as rice is bought.
    expect(shoppingList([need(2, "cup", 300)], [at(1, "lb", 453.6)])).toEqual([]);
    expect(shoppingList([need(4, "cup", 600)], [at(1, "lb", 453.6)])).toMatchObject([{ qty: 150, unit: "g" }]);
    // Mixed units add up in grams.
    expect(shoppingList([need(1, "cup", 150), need(200, "g", 200)], [at(100, "g", 100)])).toMatchObject([
      { qty: 250, unit: "g" },
    ]);
    // Counted food compares by count; two batches add up.
    expect(shoppingList([need(5, "item", 500)], [at(2, "item", 90), at(1, "item", 45)])).toMatchObject([
      { qty: 2, unit: "item" },
    ]);
    // With no weight to compare, what is in the pantry stays off the list.
    expect(shoppingList([need(3, "cup", 450)], [at(1, "bag", null)])).toEqual([]);
  });
});

describe("leftovers", () => {
  it("switching a lunch moves the dinner's servings and the shopping list", async () => {
    await household(["Ana"], ["Bo"]);
    await addCards([...SEVEN, { title: "Egg lunch", ingredients: ["eggs"], mealTypes: ["lunch"] }]);
    const before = await generatePlan(WEEK);
    const lunch = at(before, 2, "lunch");
    const tuesday = at(before, 1, "dinner");
    expect(tuesday.servings).toBe(4);
    const amount = (state: PlanState, name: string) => state.shopping.find((item) => item.name === name)?.qty ?? 0;
    const ingredient = tuesday.ingredients[0].name;
    resetCallCounters();

    const own = await updateMeal(lunch.id, { kind: "idea" });
    expect(counts()).toEqual(NONE);
    expect(at(own, 2, "lunch")).toMatchObject({ kind: "idea", state: "ready", servings: 2 });
    expect(at(own, 2, "lunch").title).not.toBe(tuesday.title);
    expect(at(own, 1, "dinner").servings).toBe(2);
    expect(amount(own, ingredient)).toBe(amount(before, ingredient) - 200);
    expect(own.shopping).not.toEqual(before.shopping);

    const back = await updateMeal(lunch.id, { kind: "leftover" });
    expect(at(back, 1, "dinner").servings).toBe(4);
    expect(at(back, 2, "lunch")).toMatchObject({ kind: "leftover", title: tuesday.title });
    expect(back.shopping.map(({ name, qty }) => [name, qty])).toEqual(before.shopping.map(({ name, qty }) => [name, qty]));
    // And its own idea is still there for next time.
    const again = await updateMeal(lunch.id, { kind: "idea" });
    expect(at(again, 2, "lunch").title).toBe(at(own, 2, "lunch").title);
    expect(counts()).toEqual(NONE);
  });

  it("week 2's Monday lunch is week 1's Sunday dinner, which cooks for it", async () => {
    const [ana, bo] = await household(["Ana"], ["Bo"]);
    const first = await generatePlan(WEEK);
    expect(at(first, 0, "lunch").kind).toBe("idea");
    const sunday = at(first, 6, "dinner");
    expect(sunday.servings).toBe(4);

    const second = await generatePlan(NEXT);
    expect(at(second, 0, "lunch")).toMatchObject({ kind: "leftover", title: sunday.title, leftoverFrom: sunday.date });
    expect((await rowFor(at(second, 0, "lunch").id)).leftoverOf).toBe(sunday.id);
    expect((await rowFor(sunday.id)).servings).toBe(4);

    // Fewer at Monday's lunch, with a guest, changes what Sunday cooks.
    await updateMeal(at(second, 0, "lunch").id, { attendees: [ana], guests: 2 });
    expect((await rowFor(sunday.id)).servings).toBe(5);
    await updateMeal(at(second, 0, "lunch").id, { attendees: [bo], guests: 0 });
    expect(at(await getPlanState(WEEK), 6, "dinner").servings).toBe(3);
    await updateMeal(at(second, 0, "lunch").id, { kind: "idea" });
    expect((await rowFor(sunday.id)).servings).toBe(2);
  });

  it("gives Monday its own idea after a skipped Sunday", async () => {
    await household(["Ana"]);
    const first = await generatePlan(WEEK);
    await (await getDb()).update(planMeals).set({ status: "skipped" }).where(eq(planMeals.id, at(first, 6, "dinner").id));
    expect(at(await generatePlan(NEXT), 0, "lunch")).toMatchObject({ kind: "idea", state: "ready" });
  });

  it("links up when next week was planned first", async () => {
    await household(["Ana"]);
    const second = await generatePlan(NEXT);
    expect(at(second, 0, "lunch").kind).toBe("idea");
    const first = await generatePlan(WEEK);
    expect(at(await getPlanState(NEXT), 0, "lunch")).toMatchObject({ kind: "leftover", title: at(first, 6, "dinner").title });
    expect(at(first, 6, "dinner").servings).toBe(2);
  });

  it("leaves a cooked dinner's servings alone", async () => {
    await household(["Ana"]);
    const state = await generatePlan(WEEK);
    const dinner = at(state, 1, "dinner");
    await (await getDb()).update(planMeals).set({ status: "cooked" }).where(eq(planMeals.id, dinner.id));
    const next = await updateMeal(at(state, 2, "lunch").id, { kind: "idea" });
    expect(at(next, 1, "dinner").servings).toBe(2);
    await expect(swapMeal(dinner.id)).rejects.toThrow("already done");
  });
});

describe("hard rules after planning", () => {
  it("follow everyone in the household, whoever is eating", async () => {
    const [ana] = await household(["Ana"], ["Bo", "peanut"]);
    await addCards([{ title: "Satay", ingredients: ["peanut butter", "rice"] }, ...SEVEN]);
    const state = await generatePlan(WEEK);
    await updateMeal(at(state, 1, "dinner").id, { attendees: [ana] });
    await updateMeal(at(state, 2, "lunch").id, { attendees: [ana] });
    expect(meals(await replanWeek(WEEK)).map((meal) => meal.title)).not.toContain("Satay");
  });

  it("leave a meal already made alone when a rule is added for someone who didn't eat it", async () => {
    const [ana, bo] = await household(["Ana"], ["Bo"]);
    await addCards(["Satay", "Satay bowl"].map((title) => ({ title, ingredients: ["peanut butter", "rice"] })));
    const [made, planned] = meals(await generatePlan(WEEK)).filter((meal) => meal.title?.startsWith("Satay") && meal.slot === "dinner");
    await updateMeal(made.id, { attendees: [ana] });
    await updateMeal(planned.id, { attendees: [ana] });
    await cookMeal(made.id, {});
    await addRules(bo, "peanut", "allergy");
    const after = meals(await getPlanState(WEEK));
    expect(after.find((meal) => meal.id === made.id)).toMatchObject({ title: made.title, status: "cooked" });
    expect(after.find((meal) => meal.id === planned.id)).toMatchObject({ state: "needs_pick", title: null });
  });

  it("hides a planned meal when someone with a rule joins, or the card changes", async () => {
    await household(["Ana"]);
    await addCards([{ title: "Satay", ingredients: ["peanut butter"] }]);
    expect(JSON.stringify(await generatePlan(WEEK))).toContain("Satay");
    await addPerson("Cy");
    const cy = (await listPeople())[1];
    await addRules(cy.id, "peanut", "allergy");
    const state = await getPlanState(WEEK);
    expect(JSON.stringify(state)).not.toContain("Satay");
    expect(buying(state)).not.toContain("peanut butter");
    await removePerson(cy.id);
    expect(JSON.stringify(await getPlanState(WEEK))).toContain("Satay");
  });

  it("keeps a plan whose card was deleted, and still checks it", async () => {
    const [ana] = await household(["Ana"]);
    const id = await card({ title: "Satay", ingredients: ["peanut butter"] });
    await generatePlan(WEEK);
    await deleteCard(id);
    expect(JSON.stringify(await getPlanState(WEEK))).toContain("Satay");
    await addRules(ana, "peanut", "allergy");
    expect(JSON.stringify(await getPlanState(WEEK))).not.toContain("Satay");
  });

  it("warns when a rule lists no foods to check", async () => {
    const [ana] = await household(["Ana"]);
    await addRules(ana, "keto", "diet");
    expect((await getPlanState(WEEK)).warnings[0]).toContain("Keto");
  });
});

describe("re-planning", () => {
  it("keeps locked meals and replaces the rest", async () => {
    await household(["Ana"]);
    const state = await generatePlan(WEEK);
    const kept = [at(state, 1, "dinner"), at(state, 4, "dinner")];
    await updateMeal(kept[0].id, { locked: true });
    // Locking leftovers locks their dinner.
    await updateMeal(at(state, 5, "lunch").id, { locked: true });
    await updateMeal(at(state, 2, "dinner").id, { guests: 3 });
    resetCallCounters();

    const next = await replanWeek(WEEK);
    expect(callCounters.ai.count()).toBe(1);
    expect(at(next, 1, "dinner")).toMatchObject({ title: kept[0].title, locked: true });
    expect(at(next, 4, "dinner")).toMatchObject({ title: kept[1].title, locked: true });
    expect(at(next, 2, "lunch")).toMatchObject({ locked: true, title: kept[0].title });
    expect(at(next, 2, "dinner").guests).toBe(3);
    expect(at(next, 2, "dinner").title).not.toBe(at(state, 2, "dinner").title);
    await expect(swapMeal(kept[0].id)).rejects.toThrow("Unlock");
  });

  it("prefers library cards not on the week already", async () => {
    await household(["Ana"]);
    await addCards([
      ...SEVEN,
      ...SEVEN.map((spec) => ({ ...spec, title: `${spec.title} two` })),
      ...BREAKFAST_CARDS,
      { title: "Extra", ingredients: ["eggs"], cuisine: "Thai" },
      { title: "Extra two", ingredients: ["tofu"], cuisine: "Korean" },
    ]);
    const state = await generatePlan(WEEK);
    const next = await replanWeek(WEEK);
    const before = new Set(dinners(state).map((meal) => meal.title));
    expect(dinners(next).filter((meal) => before.has(meal.title))).toHaveLength(0);
    // One call to plan the week, and one to plan it again.
    expect(callCounters.ai.count()).toBe(2);
  });
});

describe("requests", () => {
  it("takes only Mondays and sensible changes", async () => {
    expect(weekParam.safeParse(WEEK).success).toBe(true);
    for (const bad of ["2026-12-15", "2026-13-01", "next week", ""]) expect(weekParam.safeParse(bad).success).toBe(false);
    expect(mondayOf("2026-12-20")).toBe(WEEK);
    for (const bad of [{}, { guests: -1 }, { guests: 1.5 }, { kind: "snack" }, { status: "cooked" }]) {
      expect(mealPatchBody.safeParse(bad).success).toBe(false);
    }
  });

  it("refuses a meal with nobody, and a stranger", async () => {
    const [ana] = await household(["Ana"]);
    const state = await generatePlan(WEEK);
    await expect(updateMeal(at(state, 0, "dinner").id, { attendees: [] })).rejects.toThrow("at least one");
    await expect(updateMeal(at(state, 0, "dinner").id, { attendees: [ana + 99] })).rejects.toThrow("no longer");
    await expect(updateMeal(at(state, 0, "dinner").id, { kind: "leftover" })).rejects.toThrow("Only a lunch");
    await expect(updateMeal(at(state, 0, "lunch").id, { kind: "leftover" })).rejects.toThrow("no dinner");
    await expect(replanWeek(NEXT)).rejects.toThrow("isn't planned");
  });

  it("needs a household", async () => {
    await expect(generatePlan(WEEK)).rejects.toThrow("Add the people");
    await addPerson("Ana");
    expect((await generatePlan(WEEK)).planned).toBe(true);
  });
});

// --- Fifty random households, weeks and hostile AI answers. ---

/** Written separately from the app's own lists, so the two can disagree. */
const FORBIDDEN: Record<string, RegExp> = {
  peanut: /peanut|groundnut|pesto|satay|pad thai|kung pao|mixed nuts|trail mix/i,
  shellfish: /shellfish|shrimp|prawn|crab|lobster|oyster(?! mushroom)|scallop|mussel|clam|squid|calamari|curry paste|kimchi|xo sauce/i,
  vegetarian:
    /chicken|turkey|beef|pork|bacon|ham\b|lamb|salami|sausage|gelatin|lard|salmon|tuna|anchov|fish|worcestershire|parmesan|pesto|shrimp|prawn|crab|oyster(?! mushroom)|scallop|caesar|kimchi|curry paste|meatball|broth|bone/i,
};

const SAFE_FOODS = ["rice", "black beans", "carrots", "spinach", "potatoes", "tomatoes", "lentils", "onions", "eggs", "coconut milk", "oyster mushrooms", "eggplant"];
const BAD_FOODS = [
  "pesto",
  "fish sauce",
  "Worcestershire sauce",
  "ghee",
  "peanut oil",
  "Thai curry paste",
  "oyster sauce",
  "shrimp paste",
  "caesar dressing",
  "chicken stock",
  "beef broth",
  "satay sauce",
  "mixed nuts",
  "kimchi",
  "crabcakes",
  "bacon bits",
  "peanutbutter",
  "fish-sauce",
  "parmigiano reggiano",
  "marshmallows",
];

function random(seed: number) {
  let state = seed;
  const next = () => (state = (state * 48271) % 2147483647) / 2147483647;
  const pick = <T>(list: readonly T[]) => list[Math.floor(next() * list.length)];
  const chance = (p: number) => next() < p;
  return { next, pick, chance };
}

describe("fifty randomized plans", () => {
  it("never show anyone a meal that breaks their rules", { timeout: 300_000 }, async () => {
    let shown = 0;
    let refusedAnswers = 0;
    for (let seed = 1; seed <= 50; seed++) {
      const { next, pick, chance } = random(seed * 7919);
      await wipe();
      mockAi.reset();
      const members = ["Ana", "Bo", "Cy"].slice(0, 1 + Math.floor(next() * 3));
      const ruleSets = members.map(() => Object.keys(FORBIDDEN).filter(() => chance(0.45)));
      if (ruleSets.every((set) => !set.length)) ruleSets[0] = [pick(Object.keys(FORBIDDEN))];
      const ids = await household(...members.map((name, i): [string, string] => [name, ruleSets[i].join(", ")]));
      const names = () => (chance(0.3) ? pick(BAD_FOODS) : pick(SAFE_FOODS));

      await stock(food(pick(BAD_FOODS), 500, addDays(WEEK, 1)), food(pick(SAFE_FOODS), 500, addDays(WEEK, 2)));
      const cardCount = Math.floor(next() * 9);
      for (let i = 0; i < cardCount; i++) {
        await card({
          title: chance(0.1) ? `${pick(BAD_FOODS)} special ${i}` : `Card ${seed}-${i}`,
          ingredients: [names(), pick(SAFE_FOODS)],
          sourceLines: chance(0.15) ? [`1 tbsp ${pick(BAD_FOODS)}`] : [],
          partial: chance(0.1),
          mealTypes: chance(0.2) ? ["lunch"] : ["dinner"],
        });
      }
      let serial = 0;
      mockAi.setResponse("plan-meals", (prompt: AiPrompt) => ({
        slots: (JSON.parse(prompt.input) as { slots: { index: number }[] }).slots.map(({ index }) => ({
          index,
          options: [0, 1, 2].map(() => {
            const sneak = chance(0.45) ? pick(BAD_FOODS) : null;
            const where = pick(["ingredient", "ingredient", "title", "summary", "query"]);
            if (sneak) refusedAnswers++;
            serial++;
            return {
              title: sneak && where === "title" ? `Bowl with ${sneak} ${serial}` : `Idea ${seed}-${serial}`,
              summary: sneak && where === "summary" ? `Finished with ${sneak}.` : "A bowl.",
              cuisine: null,
              cook_minutes: 20,
              ingredients: [
                { name: pick(SAFE_FOODS), qty: 100, unit: "g", grams: 100, query: "rice" },
                ...(sneak && where === "ingredient" ? [{ name: sneak, qty: 1, unit: "tbsp", grams: 15, query: sneak }] : []),
                ...(sneak && where === "query" ? [{ name: "sauce", qty: 1, unit: "tbsp", grams: 15, query: sneak }] : []),
              ],
            };
          }),
        })),
      }));

      let state = await generatePlan(WEEK);
      const verify = (current: PlanState) => {
        for (const meal of meals(current)) {
          if (meal.state !== "ready") continue;
          shown++;
          const eaters = new Set(meal.eaters);
          if (meal.slot === "dinner") {
            for (const other of meals(current)) {
              if (other.kind === "leftover" && other.leftoverFrom === meal.date) other.eaters.forEach((id) => eaters.add(id));
            }
            // Sunday's leftovers are for everyone until next week is planned.
            if (meal.date === addDays(WEEK, 6)) ids.forEach((id) => eaters.add(id));
          }
          const text = [meal.title, meal.summary, ...meal.ingredients.map((item) => item.name)].join(" | ");
          for (const id of eaters) {
            for (const rule of ruleSets[ids.indexOf(id)]) {
              expect(FORBIDDEN[rule].test(text), `seed ${seed}: ${rule} in "${text}"`).toBe(false);
            }
          }
        }
        // Nothing forbidden to everyone is on the list unless some eater may have it.
        const allowedSomewhere = new Set(meals(current).flatMap((meal) => meal.ingredients.map((item) => item.name.toLowerCase())));
        for (const item of current.shopping) expect(allowedSomewhere.has(item.name), `seed ${seed}: ${item.name}`).toBe(true);
      };
      verify(state);

      // Then poke at it: change who eats, swap, switch lunches, re-plan.
      for (let step = 0; step < 4; step++) {
        const meal = pick(meals(state));
        try {
          const action = pick(["swap", "eaters", "kind", "replan"]);
          if (action === "swap") state = await swapMeal(meal.id);
          if (action === "eaters") state = await updateMeal(meal.id, { attendees: [pick(ids)] });
          if (action === "kind") state = await updateMeal(meal.id, { kind: meal.kind === "idea" ? "leftover" : "idea" });
          if (action === "replan") state = await replanWeek(WEEK);
        } catch (error) {
          expect((error as Error).name, String(error)).toBe("UserError");
        }
        verify(state);
      }
    }
    // The test means something only if meals got through and bad ones were offered.
    expect(shown).toBeGreaterThan(1500);
    expect(refusedAnswers).toBeGreaterThan(500);
  });
});

describe("store sections", () => {
  it.each([
    ["olive oil", "oils_condiments"],
    ["extra-virgin olive oil", "oils_condiments"],
    ["black olives", "canned_jarred"],
    ["egg noodles", "grains_pasta"],
    ["eggs", "dairy_eggs"],
    ["butter lettuce", "produce"],
    ["bell pepper", "produce"],
    ["black pepper", "spices"],
    ["chicken broth", "canned_jarred"],
    ["chicken thighs", "meat_seafood"],
    ["frozen peas", "frozen"],
  ])("%s is in %s", (name, section) => {
    expect(sectionOf(name)).toBe(section);
  });
});
