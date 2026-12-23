// Phase 10 "Done when": breakfast, with the mock AI and mock FoodData Central.
import { and, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { mockAi, type AiPrompt } from "@/lib/adapters/ai";
import { callCounters, resetCallCounters } from "@/lib/adapters/counter";
import { changeMine, getBreakfasts, readTyped, saveTyped } from "@/lib/breakfast/store";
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
import { addPerson, addRules, getHousehold, listPeople } from "@/lib/household/store";
import { addDays } from "@/lib/pantry/amounts";
import { addItems, listPantry } from "@/lib/pantry/store";
import type { ItemDraft } from "@/lib/pantry/types";
import { cookMeal, undoCook } from "@/lib/plan/cook";
import { generatePlan, getPlanState, replanWeek, swapMeal, updateMeal } from "@/lib/plan/store";
import type { MealView, PlanState } from "@/lib/plan/types";
import { getPrepState, makeBatch, planBatch, updateTemplate } from "@/lib/prep/store";
import type { TemplateDraft, TemplateView } from "@/lib/prep/types";

const WEEK = "2026-12-14";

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

async function household(...members: [name: string, rule?: string][]) {
  for (const [name] of members) await addPerson(name);
  const saved = await listPeople();
  for (const [index, [, rule]] of members.entries()) if (rule) await addRules(saved[index].id, rule, "allergy");
  return (await listPeople()).map((person) => person.id);
}

async function card(title: string, ingredients: string[], mealTypes: ("breakfast" | "lunch" | "dinner")[] = ["breakfast"]) {
  const [row] = await (await getDb())
    .insert(libraryCards)
    .values({
      title,
      summary: "",
      sourceUrl: null,
      sourceType: "manual",
      ingredients: ingredients.map((name) => ({ name, qty: 100, unit: "g" as const, grams: 100, query: name })),
      tags: [],
      cuisine: null,
      cookMinutes: 10,
      mealTypes,
      sourceLines: [],
      partial: false,
    })
    .returning({ id: libraryCards.id });
  return row.id;
}

const GOOD = [
  () => card("Oats and banana", ["rolled oats", "banana"]),
  () => card("Eggs on toast", ["eggs", "bread"]),
  () => card("Yogurt and berries", ["yogurt", "blueberries"]),
];
const dinners = async () => {
  for (const [title, food] of [
    ["Salmon greens", "salmon"],
    ["Turkey pasta", "ground turkey"],
    ["Beef potatoes", "ground beef"],
    ["Lentil curry", "lentils"],
    ["Pork noodles", "pork"],
    ["Shrimp corn", "shrimp"],
    ["Squash soup", "butternut squash"],
  ])
    await card(title, [food, "spinach"], ["dinner"]);
};

const calls = () => callCounters.ai.count();
const meals = (state: PlanState) => state.days.flatMap((day) => day.meals);
const mornings = (state: PlanState) => state.days.map((day) => day.meals.find((meal) => meal.slot === "breakfast")!);
const at = (state: PlanState, day: number, slot: "breakfast" | "lunch" | "dinner"): MealView =>
  state.days[day].meals.find((meal) => meal.slot === slot)!;
const titles = (state: PlanState) => mornings(state).map((meal) => meal.title);
const noRepeats = (list: (string | null)[]) => list.every((title, index) => index === 0 || title !== list[index - 1]);
const requests = () => mockAi.prompts.map((prompt) => JSON.parse(prompt.input) as { slots: { day: string; meal: string; index: number }[] });

describe("three meals a day", () => {
  it("makes 21 slots with a breakfast every day, never leftovers", async () => {
    await household(["Ana"]);
    const state = await generatePlan(WEEK);
    expect(meals(state)).toHaveLength(21);
    expect(state.days.map((day) => day.meals.map((meal) => meal.slot))).toEqual(
      Array(7).fill(["breakfast", "lunch", "dinner"]),
    );
    expect(mornings(state).every((meal) => meal.kind === "idea" && meal.state === "ready")).toBe(true);
    await expect(updateMeal(at(state, 2, "breakfast").id, { kind: "leftover" })).rejects.toThrow("Only a lunch");
    // Dinner servings are Ana's dinner plus tomorrow's lunch: breakfast adds nothing.
    expect(state.days.slice(0, 6).map((day) => at(state, state.days.indexOf(day), "dinner").servings)).toEqual([2, 2, 2, 2, 2, 2]);
    expect(at(state, 1, "lunch")).toMatchObject({ kind: "leftover", servings: 1 });
  });

  it("fills an empty library in one call, or two with the retry", async () => {
    await household(["Ana"]);
    const state = await generatePlan(WEEK);
    expect(calls()).toBe(1);
    expect(meals(state).every((meal) => meal.state === "ready")).toBe(true);
    // The AI was asked for options, not for seven mornings.
    const asked = requests()[0].slots.filter((slot) => slot.meal === "breakfast" || slot.day === "Any morning");
    expect(asked).toHaveLength(3);
    expect(new Set(titles(state)).size).toBe(3);
    expect(noRepeats(titles(state))).toBe(true);
  });

  it("keeps the retry within two calls when the first answer leaves slots empty", async () => {
    await household(["Ana"]);
    let first = true;
    mockAi.setResponse("plan-meals", (prompt: AiPrompt) => {
      const { slots, round } = JSON.parse(prompt.input) as { slots: { index: number }[]; round: number };
      const asked = first ? slots.slice(0, 1) : slots;
      first = false;
      void round;
      return {
        slots: asked.map(({ index }) => ({
          index,
          options: [0, 1, 2].map((option) => ({
            title: `Dish ${index}-${option}`,
            summary: "A simple dish.",
            cuisine: null,
            cook_minutes: 20,
            ingredients: [{ name: `food ${index}${option}`, qty: 100, unit: "g", grams: 100, query: "potatoes" }],
          })),
        })),
      };
    });
    const state = await generatePlan(WEEK);
    expect(calls()).toBe(2);
    expect(meals(state).every((meal) => meal.state === "ready")).toBe(true);
    expect(noRepeats(titles(state))).toBe(true);
  });
});

describe("My breakfasts", () => {
  it("rotates two chosen breakfasts and never asks the AI for any", async () => {
    await household(["Ana"]);
    const [oats, eggs] = [await GOOD[0](), await GOOD[1]()];
    await dinners();
    await changeMine({ add: [oats, eggs] });
    const state = await generatePlan(WEEK);
    expect(calls()).toBeLessThanOrEqual(1);
    expect(new Set(titles(state))).toEqual(new Set(["Oats and banana", "Eggs on toast"]));
    expect(noRepeats(titles(state))).toBe(true);
    expect(mornings(state).every((meal) => meal.source === "library")).toBe(true);
    for (const request of requests()) expect(request.slots.some((slot) => slot.meal === "breakfast")).toBe(false);
  });

  it("tops up from library cards tagged breakfast and doesn't use dinner cards", async () => {
    await household(["Ana"]);
    const [oats] = [await GOOD[0](), await GOOD[1](), await GOOD[2]()];
    await card("Only a dinner", ["tofu", "rice"], ["dinner"]);
    await changeMine({ add: [oats] });
    const state = await generatePlan(WEEK);
    expect(new Set(titles(state)).size).toBe(3);
    expect(titles(state)).not.toContain("Only a dinner");
  });

  it("never fills lunch or dinner from a card tagged only breakfast", async () => {
    await household(["Ana"]);
    for (const make of GOOD) await make();
    const state = await generatePlan(WEEK);
    for (const meal of meals(state)) {
      if (meal.slot !== "breakfast") expect(["Oats and banana", "Eggs on toast", "Yogurt and berries"]).not.toContain(meal.title);
    }
  });

  it("covers every slot from the library, with one call that writes nothing", async () => {
    await household(["Ana"]);
    for (const make of GOOD) await make();
    await dinners();
    const state = await generatePlan(WEEK);
    expect(calls()).toBe(1);
    expect(meals(state).every((meal) => meal.state === "ready" && meal.source !== "ai")).toBe(true);
  });

  it("is kept from week to week and cleared when a card is deleted", async () => {
    await household(["Ana"]);
    const [oats, eggs] = [await GOOD[0](), await GOOD[1]()];
    await changeMine({ add: [oats, eggs, oats] });
    expect((await getHousehold()).settings.myBreakfasts).toEqual([oats, eggs]);
    await generatePlan(WEEK);
    await generatePlan(addDays(WEEK, 7));
    expect((await getBreakfasts()).mine.map((entry) => entry.title)).toEqual(["Oats and banana", "Eggs on toast"]);
    await changeMine({ remove: [oats] });
    expect((await getBreakfasts()).mine.map((entry) => entry.id)).toEqual([eggs]);
  });
});

describe("rotation", () => {
  it("never repeats a breakfast on consecutive mornings while two safe options exist", async () => {
    for (let round = 0; round < 12; round++) {
      await household(["Ana"], ["Bo", round % 2 ? "peanut" : "sesame"]);
      const ids = [await card("Oats", ["rolled oats"]), await card("Eggs", ["eggs"]), await card("Toast peanut", ["peanut butter", "bread"]), await card("Tahini toast", ["tahini", "bread"])];
      await changeMine({ add: ids.slice(0, 1 + (round % 4)) });
      const state = await generatePlan(WEEK);
      expect(noRepeats(titles(state)), titles(state).join(" > ")).toBe(true);
      await replanWeek(WEEK);
      expect(noRepeats(titles(await getPlanState(WEEK)).map((title) => title))).toBe(true);
      const db = await getDb();
      for (const table of [planMeals, plans, libraryCards, people, settings, apiCache, aiCalls]) await db.delete(table);
      mockAi.reset();
    }
  });

  it("keeps locked breakfasts and rotates around them", async () => {
    await household(["Ana"]);
    for (const make of GOOD) await make();
    let state = await generatePlan(WEEK);
    const lockedTitle = at(state, 3, "breakfast").title;
    await updateMeal(at(state, 3, "breakfast").id, { locked: true });
    state = await replanWeek(WEEK);
    expect(at(state, 3, "breakfast").title).toBe(lockedTitle);
    expect(noRepeats(titles(state))).toBe(true);
  });
});

describe("hard rules in breakfast slots", () => {
  it("never places a breakfast with peanut, sesame or dairy for someone who can't have it, and says why", async () => {
    const [, bo] = await household(["Ana"], ["Bo", "peanut"]);
    void bo;
    const safe = await card("Oats", ["rolled oats", "banana"]);
    const nutty = await card("Peanut toast", ["peanut butter", "bread"]);
    const sneaky = await card("Satay oats", ["rolled oats", "satay sauce"]);
    await changeMine({ add: [safe, nutty, sneaky] });
    const view = await getBreakfasts();
    expect(view.mine.find((entry) => entry.id === nutty)!.breaks.join(" ")).toMatch(/Bo/);
    const state = await generatePlan(WEEK);
    expect(state.warnings.join(" ")).toMatch(/Peanut toast/);
    for (const meal of mornings(state)) {
      if (meal.eaters.length && meal.eaters.includes(bo)) {
        expect(`${meal.title} ${meal.ingredients.map((item) => item.name).join(" ")}`).not.toMatch(/peanut|satay/i);
      }
    }
  });

  it("says why when setting a morning to a card someone can't have, and sets one that is safe", async () => {
    await household(["Ana"], ["Bo", "dairy"]);
    const state = await generatePlan(WEEK);
    const cheesy = await card("Cheese omelet", ["eggs", "cheddar cheese"]);
    const plain = await card("Fruit bowl", ["apple", "banana"]);
    const id = at(state, 1, "breakfast").id;
    await expect(updateMeal(id, { cardId: cheesy })).rejects.toThrow(/Bo/);
    const next = await updateMeal(id, { cardId: plain });
    expect(at(next, 1, "breakfast").title).toBe("Fruit bowl");
    expect(at(next, 1, "breakfast").source).toBe("library");
  });

  it("vegetarian rules keep meat out of every breakfast slot, including swaps and alternates", async () => {
    await household(["Ana", "vegetarian"]);
    const bacon = await card("Bacon eggs", ["bacon", "eggs"]);
    const oats = await card("Oats", ["rolled oats"]);
    await changeMine({ add: [bacon, oats] });
    await card("Pear toast", ["pear", "bread"]);
    let state = await generatePlan(WEEK);
    for (let day = 0; day < 7; day++) {
      state = await swapMeal(at(state, day, "breakfast").id);
    }
    for (const meal of mornings(state)) {
      expect(`${meal.title} ${meal.ingredients.map((item) => item.name).join(" ")}`).not.toMatch(/bacon|ham|sausage/i);
    }
  });
});

describe("hard rules with the AI filling breakfasts", () => {
  const PATTERNS: Record<string, RegExp> = {
    peanut: /peanut|satay/i,
    sesame: /sesame|tahini|hummus/i,
    dairy: /milk|yogurt|yoghurt|cheese|butter\b|cream|whey/i,
    vegetarian: /bacon|ham\b|sausage|chicken|beef|turkey|salmon|pork/i,
  };

  it("puts no violating meal, alternate or swap in any breakfast slot, even when the AI sneaks them in", async () => {
    for (const [rule, pattern] of Object.entries(PATTERNS)) {
      const db = await getDb();
      for (const table of [planMeals, plans, libraryCards, people, settings, apiCache, aiCalls]) await db.delete(table);
      mockAi.reset();
      const [, bo] = await household(["Ana"], ["Bo", rule]);
      // Options that hide the food inside a compound ingredient, plus honest ones.
      const sneaky = [
        ["Tahini toast", ["tahini", "bread"]],
        ["Satay oats", ["satay sauce", "rolled oats"]],
        ["Cheesy eggs", ["cheddar cheese", "eggs"]],
        ["Bacon hash", ["bacon bits", "potatoes"]],
        ["Greek yogurt bowl", ["greek yogurt", "blueberries"]],
        ["Plain apple oats", ["rolled oats", "apple"]],
      ] as const;
      mockAi.setResponse("plan-meals", (prompt: AiPrompt) => {
        const { slots } = JSON.parse(prompt.input) as { slots: { index: number }[] };
        let next = 0;
        return {
          slots: slots.map(({ index }) => ({
            index,
            options: [0, 1, 2].map(() => {
              const [title, foods] = sneaky[next++ % sneaky.length];
              return {
                title,
                summary: "A simple breakfast.",
                cuisine: null,
                cook_minutes: 10,
                ingredients: foods.map((name) => ({ name, qty: 50, unit: "g", grams: 50, query: name })),
              };
            }),
          })),
        };
      });
      let state = await generatePlan(WEEK);
      for (let day = 0; day < 7; day++) {
        for (let times = 0; times < 2; times++) {
          // With nothing safe to offer, a swap says so and changes nothing.
          state = await swapMeal(at(state, day, "breakfast").id).catch((error: Error) => {
            expect(error.message).toMatch(/No safe recipe|isn't safe/);
            return state;
          });
        }
      }
      state = await replanWeek(WEEK);
      const textOf = (dish: { title: string; ingredients: { name: string }[] }) =>
        `${dish.title} ${dish.ingredients.map((item) => item.name).join(" ")}`;
      for (const meal of mornings(state)) {
        if (meal.eaters.includes(bo)) expect(textOf({ title: meal.title ?? "", ingredients: meal.ingredients }), `${rule}: ${meal.date}`).not.toMatch(pattern);
      }
      // The same holds for what is stored, spare ideas and all.
      for (const row of await (await getDb()).select().from(planMeals)) {
        if (row.slot !== "breakfast" || (row.attendees && !row.attendees.includes(bo))) continue;
        for (const dish of [row.idea, ...row.alternates]) {
          if (dish) expect(textOf(dish), `${rule}: stored ${row.date}`).not.toMatch(pattern);
        }
      }
    }
  });

  it("never places a prepped breakfast renamed to hide what is in it", async () => {
    await household(["Ana"], ["Bo", "egg"]);
    for (const make of GOOD) await make();
    const muffins = (await getPrepState(WEEK)).templates.find((entry) => entry.name === "Egg muffins")! as TemplateView;
    const { id, name, kind, method, mainInput, inputs, yieldGrams, minutes, readyDays, fridgeDays, freezerDays, note, breakfast, portions } = muffins;
    const draft: TemplateDraft = { name: "Sunrise bites", kind, method, mainInput, inputs, yieldGrams, minutes, readyDays, fridgeDays, freezerDays, note, breakfast, portions };
    void name;
    await updateTemplate(WEEK, id, draft);
    await addItems(
      [
        { name: "eggs", category: "dairy_eggs", kind: "tracked", qty: 600, unit: "g", grams: 600, status: "in", useBy: null } as ItemDraft,
        { name: "spinach", category: "produce", kind: "tracked", qty: 200, unit: "g", grams: 200, status: "in", useBy: null } as ItemDraft,
        { name: "bell pepper", category: "produce", kind: "tracked", qty: 400, unit: "g", grams: 400, status: "in", useBy: null } as ItemDraft,
        { name: "onion", category: "produce", kind: "tracked", qty: 400, unit: "g", grams: 400, status: "in", useBy: null } as ItemDraft,
      ],
      "manual",
    );
    const planned = await planBatch(WEEK, id, 1, WEEK);
    await makeBatch(WEEK, planned.batches.find((entry) => entry.status === "planned")!.id, { storage: "fridge", today: WEEK });
    const [ana, bo] = (await listPeople()).map((person) => person.id);
    let state = await generatePlan(WEEK, undefined, { today: WEEK });
    // Bo eats every morning, so the renamed egg dish goes on none of them.
    expect(mornings(state).filter((meal) => meal.source === "prep")).toEqual([]);
    expect(JSON.stringify(mornings(state))).not.toMatch(/Sunrise/);
    // Where only Ana eats, it may go.
    await updateMeal(at(state, 2, "breakfast").id, { attendees: [ana] });
    state = await replanWeek(WEEK, undefined, WEEK);
    const prepped = mornings(state).filter((meal) => meal.source === "prep");
    expect(prepped.map((meal) => meal.date)).toEqual([at(state, 2, "breakfast").date]);
    for (const meal of prepped) expect(meal.eaters).not.toContain(bo);
  });
});

describe("swap, lock and re-plan", () => {
  it("makes no AI call for the first two swaps after an AI fill", async () => {
    await household(["Ana"]);
    const state = await generatePlan(WEEK);
    resetCallCounters();
    await card("Pear toast", ["pear", "bread"]);
    await card("Rice pudding", ["rice", "milk"]);
    const before = at(state, 2, "breakfast").title;
    const one = await swapMeal(at(state, 2, "breakfast").id);
    const two = await swapMeal(at(one, 2, "breakfast").id);
    expect(calls()).toBe(0);
    expect(at(one, 2, "breakfast").title).not.toBe(before);
    expect(at(two, 2, "breakfast").title).not.toBe(at(one, 2, "breakfast").title);
    // Only that morning changed.
    expect(titles(two).filter((title, day) => title !== titles(state)[day])).toHaveLength(1);
  });

  it("locks and skips a breakfast like any meal", async () => {
    await household(["Ana"]);
    const state = await generatePlan(WEEK);
    const id = at(state, 0, "breakfast").id;
    await updateMeal(id, { locked: true });
    await expect(swapMeal(id)).rejects.toThrow();
    const skipped = await updateMeal(id, { locked: false, status: "skipped" });
    expect(at(skipped, 0, "breakfast").status).toBe("skipped");
  });

  it("opens a week planned before breakfasts, and re-planning adds them without touching other meals", async () => {
    await household(["Ana"]);
    for (const make of GOOD) await make();
    let state = await generatePlan(WEEK);
    const db = await getDb();
    const plan = (await db.select().from(plans))[0];
    await db.delete(planMeals).where(and(eq(planMeals.planId, plan.id), eq(planMeals.slot, "breakfast")));
    state = await getPlanState(WEEK);
    expect(meals(state)).toHaveLength(14);
    expect(state.noBreakfasts).toBe(true);
    const lunchBefore = at(state, 3, "lunch").title;
    await updateMeal(at(state, 3, "lunch").id, { locked: true });
    const dinnerId = at(state, 4, "dinner").id;
    await updateMeal(dinnerId, { locked: true });
    const dinnerBefore = at(state, 4, "dinner").title;
    state = await replanWeek(WEEK);
    expect(meals(state)).toHaveLength(21);
    expect(state.noBreakfasts).toBe(false);
    expect(at(state, 4, "dinner").title).toBe(dinnerBefore);
    expect(at(state, 3, "lunch").title).toBe(lunchBefore);
    expect(noRepeats(titles(state))).toBe(true);
  });
});

describe("typing breakfasts in", () => {
  const typed = "oatmeal with banana\neggs and toast";

  it("reads everything in one AI call, caches a repeat, and saves nothing until confirmed", async () => {
    await household(["Ana"]);
    const { drafts } = await readTyped(typed);
    expect(calls()).toBe(1);
    expect(drafts.map((draft) => draft.title)).toEqual(["Oatmeal with banana", "Eggs and toast"]);
    expect(drafts[0].ingredients.length).toBeGreaterThan(0);
    // Cancelling the review: nothing exists.
    expect(await (await getDb()).select().from(libraryCards)).toHaveLength(0);
    expect((await getHousehold()).settings.myBreakfasts).toEqual([]);

    resetCallCounters();
    await readTyped(typed);
    expect(calls()).toBe(0);
  });

  it("saves each as a manual card tagged breakfast and adds them to My breakfasts", async () => {
    await household(["Ana"]);
    const { drafts } = await readTyped(typed);
    resetCallCounters();
    const { ids, state } = await saveTyped(drafts.map(({ breaks, ...rest }) => (void breaks, rest)), true);
    expect(calls()).toBe(0);
    expect(ids).toHaveLength(2);
    expect(state.mine.map((entry) => entry.title)).toEqual(["Oatmeal with banana", "Eggs and toast"]);
    const rows = await (await getDb()).select().from(libraryCards);
    expect(rows.every((row) => row.sourceType === "manual" && row.tags.includes("breakfast") && row.mealTypes.includes("breakfast"))).toBe(true);
    expect(rows.every((row) => row.ingredients.length >= 1)).toBe(true);
  });

  it("needs at least one ingredient and checks typed breakfasts against the rules", async () => {
    await household(["Ana"], ["Bo", "sesame"]);
    await expect(saveTyped([{ title: "Nothing", cuisine: null, ingredients: [] }], false)).rejects.toThrow();
    const { drafts } = await readTyped("tahini toast");
    expect(drafts[0].breaks.join(" ")).toMatch(/Bo/);
    const { ids } = await saveTyped(drafts.map(({ breaks, ...rest }) => (void breaks, rest)), true);
    const state = await generatePlan(WEEK);
    for (const meal of mornings(state)) {
      if (meal.title === "Tahini toast") expect(meal.eaters).not.toContain((await listPeople())[1].id);
    }
    const view = await getBreakfasts();
    expect(view.mine.find((entry) => entry.id === ids[0])!.breaks.join(" ")).toMatch(/Bo/);
  });
});

describe("batch-prep breakfasts", () => {
  const stock = (name: string, grams: number): ItemDraft =>
    ({ name, category: "other", kind: "tracked", qty: grams, unit: "g", grams, status: "in", useBy: null }) as ItemDraft;

  it("fills more than one morning from a baked oatmeal batch, taking its portions only when cooked", async () => {
    await household(["Ana"]);
    for (const make of GOOD) await make();
    await dinners();
    const oatmeal = (await getPrepState(WEEK)).templates.find((entry) => entry.name === "Baked oatmeal")!;
    expect(oatmeal).toMatchObject({ breakfast: true, portions: 6 });
    await addItems(
      [stock("rolled oats", 1000), stock("milk", 2000), stock("eggs", 600), stock("banana", 1000), stock("maple syrup", 300), stock("baking powder", 100), stock("cinnamon", 100), stock("salt", 500)],
      "manual",
    );
    const planned = await planBatch(WEEK, oatmeal.id, 1, WEEK);
    const batch = planned.batches.find((entry) => entry.status === "planned")!;
    const made = await makeBatch(WEEK, batch.id, { storage: "fridge", today: WEEK });
    void made;
    const afterMaking = await listPantry();
    const oats = afterMaking.find((item) => item.name === "rolled oats")!;
    expect(oats.qty).toBeLessThan(1000);
    const prepped = afterMaking.find((item) => item.madeFrom)!;
    expect(prepped).toBeTruthy();

    const state = await generatePlan(WEEK, undefined, { today: WEEK });
    const fromPrep = mornings(state).filter((meal) => meal.source === "prep");
    expect(fromPrep.length).toBeGreaterThan(1);
    // Never an eaten-by date after use-by.
    for (const meal of fromPrep) expect(meal.date <= (prepped.useBy ?? "9999")).toBe(true);
    // Raw ingredients came off the shopping list once: nothing to buy for the batch itself.
    expect(state.shopping.map((item) => item.name)).not.toContain("rolled oats");

    const first = fromPrep[0];
    const before = (await listPantry()).find((item) => item.id === prepped.id)!;
    const cooked = await cookMeal(first.id);
    const during = (await listPantry()).find((item) => item.id === prepped.id)!;
    const perMorning = (before.grams ?? 0) - (during.grams ?? 0);
    expect(perMorning).toBeGreaterThan(0);
    expect(perMorning).toBeLessThan((before.grams ?? 0) / 2);
    expect(at(cooked, Math.max(0, state.days.findIndex((day) => day.meals.some((meal) => meal.id === first.id))), "breakfast").status).toBe("cooked");
    // The raw oats were not touched again.
    expect((await listPantry()).find((item) => item.name === "rolled oats")!.qty).toBe(oats.qty);

    await undoCook(first.id);
    const restored = (await listPantry()).find((item) => item.id === prepped.id)!;
    expect(restored.grams).toBe(before.grams);
    expect(restored.qty).toBe(before.qty);
  });

  it("never places a prepped breakfast for someone who can't have what is in it", async () => {
    await household(["Ana"], ["Bo", "egg"]);
    for (const make of GOOD) await make();
    const muffins = (await getPrepState(WEEK)).templates.find((entry) => entry.name === "Egg muffins")!;
    await addItems([stock("eggs", 600), stock("spinach", 200), stock("bell pepper", 400), stock("onion", 400)], "manual");
    const planned = await planBatch(WEEK, muffins.id, 1, WEEK);
    await makeBatch(WEEK, planned.batches.find((entry) => entry.status === "planned")!.id, { storage: "fridge", today: WEEK });
    const state = await generatePlan(WEEK, undefined, { today: WEEK });
    const bo = (await listPeople())[1].id;
    for (const meal of mornings(state)) {
      if (meal.source === "prep") expect(meal.eaters).not.toContain(bo);
    }
  });
});

describe("cooking and eating a breakfast", () => {
  it("leaves the expected pantry amounts, and the diary has it", async () => {
    const [ana] = await household(["Ana"]);
    await card("Oats and banana", ["rolled oats", "banana"]);
    await addItems(
      [
        { name: "rolled oats", category: "grains_pasta", kind: "tracked", qty: 500, unit: "g", grams: 500, status: "in", useBy: null } as ItemDraft,
        { name: "banana", category: "produce", kind: "tracked", qty: 500, unit: "g", grams: 500, status: "in", useBy: null } as ItemDraft,
      ],
      "manual",
    );
    const state = await generatePlan(WEEK);
    const target = at(state, 0, "breakfast");
    expect(target.title).toBe("Oats and banana");
    const cooked = await cookMeal(target.id);
    expect(at(cooked, 0, "breakfast")).toMatchObject({ status: "cooked", ate: [{ personId: ana, servings: 1 }] });
    const pantry = await listPantry();
    expect(pantry.find((item) => item.name === "rolled oats")!.qty).toBe(400);
    expect(pantry.find((item) => item.name === "banana")!.qty).toBe(400);
    const logs = await (await getDb()).select().from(intakeLogs);
    expect(logs.some((log) => log.planMealId === target.id && log.text === "Oats and banana")).toBe(true);
    await undoCook(target.id);
    expect((await listPantry()).find((item) => item.name === "rolled oats")!.qty).toBe(500);
  });
});
