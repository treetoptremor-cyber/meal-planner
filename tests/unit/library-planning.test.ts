// Phase 11 "Done when" for planning: the week's shortlist and one call that chooses from it,
// swaps and Something new, lunches of their own, prep bowls, packed days and "doesn't keep".
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { mockAi, type AiPrompt } from "@/lib/adapters/ai";
import { callCounters, resetCallCounters } from "@/lib/adapters/counter";
import { changeMine } from "@/lib/breakfast/store";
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
import { findViolations } from "@/lib/household/match";
import { addPerson, addRules, listPeople, updateSettings } from "@/lib/household/store";
import type { Person } from "@/lib/household/types";
import type { CardCheck, Course, MealType } from "@/lib/library/types";
import { addDays } from "@/lib/pantry/amounts";
import { addItems, listPantry } from "@/lib/pantry/store";
import type { ItemDraft } from "@/lib/pantry/types";
import { cookMeal, undoCook } from "@/lib/plan/cook";
import {
  generatePlan,
  getPlanState,
  replanWeek,
  somethingNew,
  swapMeal,
  updateMeal,
} from "@/lib/plan/store";
import type { MealView, PlanState, Slot } from "@/lib/plan/types";
import { createTemplate, getPrepState, makeBatch, planBatch, updateTemplate } from "@/lib/prep/store";
import type { TemplateDraft, TemplateView } from "@/lib/prep/types";

const WEEK = "2026-12-14";
const day = (offset: number) => addDays(WEEK, offset);

async function wipe() {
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
}

beforeEach(async () => {
  mockAi.reset();
  await wipe();
  resetCallCounters();
});

const calls = () => callCounters.ai.count();

async function household(...members: [name: string, allergies?: string, diet?: string][]) {
  for (const [name] of members) await addPerson(name);
  const saved = await listPeople();
  for (const [index, [, allergies, diet]] of members.entries()) {
    if (allergies) await addRules(saved[index].id, allergies, "allergy");
    if (diet) await addRules(saved[index].id, diet, "diet");
  }
  return (await listPeople()).map((person) => person.id);
}

interface Spec {
  title: string;
  foods: string[];
  cuisine?: string;
  mealTypes?: MealType[];
  minutes?: number;
  tags?: string[];
  course?: Course;
  check?: CardCheck;
  /** Ingredient lines of a recipe the AI hasn't read yet. */
  unread?: string[];
}

async function card(spec: Spec): Promise<number> {
  const [row] = await (await getDb())
    .insert(libraryCards)
    .values({
      title: spec.title,
      summary: "",
      sourceUrl: `https://cards.example.com/${spec.title.replace(/\W+/g, "-").toLowerCase()}`,
      sourceType: "blog",
      ingredients: spec.unread
        ? []
        : spec.foods.map((name) => ({ name, qty: 100, unit: "g" as const, grams: 100, query: name })),
      tags: spec.tags ?? [],
      cuisine: spec.cuisine ?? null,
      cookMinutes: spec.minutes ?? 25,
      mealTypes: spec.mealTypes ?? ["dinner"],
      sourceLines: spec.unread ?? [],
      partial: false,
      aiRead: !spec.unread,
      course: spec.course ?? "main",
      check: spec.check ?? null,
    })
    .returning({ id: libraryCards.id });
  return row.id;
}

const FOODS = [
  "chicken thighs",
  "black beans",
  "salmon",
  "lentils",
  "ground turkey",
  "chickpeas",
  "ground beef",
  "tofu",
  "eggs",
  "white fish",
];
const CUISINES = ["American", "Mexican", "Japanese", "Indian", "Italian", "Greek", "French", "Korean", "Thai", "Spanish"];

/** Dinners of 25 minutes, so none of them is quick enough to be a lunch of its own. */
async function dinners(count: number): Promise<number[]> {
  const ids: number[] = [];
  for (let index = 0; index < count; index++) {
    ids.push(
      await card({
        title: `Dinner ${index + 1}`,
        foods: [FOODS[index % FOODS.length], "onions"],
        cuisine: CUISINES[(index * 3) % CUISINES.length],
      }),
    );
  }
  return ids;
}

/** Three breakfasts, so the mornings need nothing written. */
async function breakfasts() {
  await card({ title: "Oats and banana", foods: ["rolled oats", "banana"], mealTypes: ["breakfast"] });
  await card({ title: "Eggs on toast", foods: ["eggs", "bread"], mealTypes: ["breakfast"] });
  await card({ title: "Yogurt and berries", foods: ["yogurt", "blueberries"], mealTypes: ["breakfast"] });
}

const meals = (state: PlanState) => state.days.flatMap((entry) => entry.meals);
const at = (state: PlanState, offset: number, slot: Slot): MealView =>
  state.days[offset].meals.find((meal) => meal.slot === slot)!;
const dinnersOf = (state: PlanState) => state.days.map((_, offset) => at(state, offset, "dinner"));
const rowFor = async (id: number) => (await (await getDb()).select().from(planMeals).where(eq(planMeals.id, id)))[0];

interface Asked {
  dinner_cards?: { id: number; title: string; not_on?: string[] }[];
  lunch_cards?: { id: number; title: string }[];
  slots: { index: number; day: string; meal: Slot; write?: boolean; packed?: boolean; suggested?: (number | null)[] }[];
}
const asked = (index = 0) => JSON.parse(mockAi.prompts[index].input) as Asked;

const written = (title: string, food = "potatoes") => ({
  title,
  summary: "A simple dish.",
  cuisine: null,
  cook_minutes: 20,
  ingredients: [{ name: food, qty: 100, unit: "g", grams: 100, query: food }],
});

/** An AI that answers every slot with the same ids, and writes plain meals where asked. */
function choosing(pick: (slot: Asked["slots"][number]) => number | null, alternates: number[] = []) {
  mockAi.setResponse("plan-meals", (prompt: AiPrompt) => {
    const request = JSON.parse(prompt.input) as Asked;
    return {
      slots: request.slots.map((slot) =>
        slot.meal === "lunch"
          ? { index: slot.index, lunch_picks: [{ card: pick(slot), packs: true }], options: [written(`Lunch ${slot.index}`)] }
          : slot.meal === "dinner"
            ? { index: slot.index, pick: pick(slot), alternates, options: [written(`Written ${slot.index}`)] }
            : { index: slot.index, options: [0, 1, 2].map((n) => written(`Morning ${slot.index}-${n}`, "rolled oats")) },
      ),
    };
  });
}

describe("a week from the library", () => {
  it("takes one call with a shortlist of at most 40 dinners and 15 lunches, and writes nothing", async () => {
    await household(["Ana"], ["Bo"]);
    await dinners(55);
    for (let index = 0; index < 25; index++) {
      await card({ title: `Lunch ${index + 1}`, foods: [FOODS[index % FOODS.length], "bread"], mealTypes: ["lunch"] });
    }
    await breakfasts();
    resetCallCounters();

    const state = await generatePlan(WEEK);
    expect(calls()).toBe(1);
    const request = asked();
    expect(request.dinner_cards).toHaveLength(40);
    expect(request.lunch_cards).toHaveLength(15);
    expect(request.slots.filter((slot) => slot.write)).toEqual([]);
    expect(meals(state).every((meal) => meal.state === "ready" && meal.source === "library")).toBe(true);
    expect(new Set(dinnersOf(state).map((meal) => meal.title)).size).toBe(7);
    expect(state.note).toBeNull();
    // Each card is sent in compact form.
    expect(Object.keys(request.dinner_cards![0]).sort()).toEqual(
      expect.arrayContaining(["cuisine", "id", "main", "minutes", "tags", "title"]),
    );
  });

  it("gives every library dinner 3 alternates, and its first 3 swaps make no calls", async () => {
    await household(["Ana"]);
    await dinners(45);
    await breakfasts();
    const state = await generatePlan(WEEK);
    for (const meal of dinnersOf(state)) expect((await rowFor(meal.id)).altCards).toHaveLength(3);

    resetCallCounters();
    const target = at(state, 2, "dinner");
    const stored = (await rowFor(target.id)).altCards;
    const titles = [target.title];
    let next = state;
    for (let swap = 0; swap < 3; swap++) {
      next = await swapMeal(target.id);
      titles.push(at(next, 2, "dinner").title);
      expect(at(next, 2, "dinner").source).toBe("library");
    }
    expect(calls()).toBe(0);
    expect(new Set(titles).size).toBe(4);
    expect(stored).toContain((await rowFor(target.id)).cardId);
    // The leftovers follow the dinner.
    expect(at(next, 3, "lunch").title).toBe(at(next, 2, "dinner").title);
  });

  it("uses the AI's choice of card for a day", async () => {
    await household(["Ana"]);
    const ids = await dinners(12);
    await breakfasts();
    mockAi.setResponse("plan-meals", (prompt: AiPrompt) => {
      const request = JSON.parse(prompt.input) as Asked;
      let dinner = 0;
      return {
        slots: request.slots.map((slot) =>
          slot.meal === "dinner"
            ? { index: slot.index, pick: ids[11 - dinner++] }
            : { index: slot.index, lunch_picks: [], options: [written(`Lunch ${slot.index}`)] },
        ),
      };
    });
    const state = await generatePlan(WEEK);
    expect(dinnersOf(state).map((meal) => meal.title)).toEqual(
      [12, 11, 10, 9, 8, 7, 6].map((number) => `Dinner ${number}`),
    );
  });

  it("puts code's next-best card where the AI names one that isn't on the shortlist", async () => {
    await household(["Ana"]);
    await dinners(10);
    await breakfasts();
    const hidden = await card({ title: "Caesar dressing", foods: ["olive oil"], course: "dressing" });
    choosing(() => hidden, [hidden, 424242]);
    const state = await generatePlan(WEEK);
    expect(calls()).toBeLessThanOrEqual(2);
    for (const meal of dinnersOf(state)) {
      expect(meal.state).toBe("ready");
      expect(meal.source).toBe("library");
      expect((await rowFor(meal.id)).altCards).not.toContain(hidden);
    }
    expect(new Set(dinnersOf(state).map((meal) => meal.title)).size).toBe(7);
    expect(meals(state).map((meal) => meal.title)).not.toContain("Caesar dressing");
  });

  it("never lets a card onto a day when someone eating it can't have it, whatever the AI says", async () => {
    const [ana] = await household(["Ana"], ["Bo", "peanut"]);
    await dinners(10);
    await breakfasts();
    const peanut = await card({ title: "Peanut noodles", foods: ["peanuts", "noodles"] });
    const first = await generatePlan(WEEK);
    // Bo is out on Thursday, and for Friday's leftovers, so it is safe on that day only.
    await updateMeal(at(first, 3, "dinner").id, { attendees: [ana] });
    await updateMeal(at(first, 4, "lunch").id, { attendees: [ana] });
    mockAi.reset();
    choosing(() => peanut, [peanut]);
    const state = await replanWeek(WEEK);
    const request = asked();
    expect(request.dinner_cards!.find((entry) => entry.id === peanut)?.not_on).toEqual(
      expect.arrayContaining(["Monday", "Tuesday"]),
    );
    const having = meals(state).filter((meal) => meal.title === "Peanut noodles");
    for (const meal of having) expect([`${day(3)} dinner`, `${day(4)} lunch`]).toContain(`${meal.date} ${meal.slot}`);
    expect(at(state, 3, "dinner").title).toBe("Peanut noodles");
  });

  it("fills the week from code's scores when the call fails, and says so", async () => {
    await household(["Ana"]);
    await dinners(10);
    await breakfasts();
    mockAi.setResponse("plan-meals", { slots: "not an answer" });
    const state = await generatePlan(WEEK);
    expect(state.planned).toBe(true);
    expect(dinnersOf(state).every((meal) => meal.state === "ready" && meal.source === "library")).toBe(true);
    expect(state.note).toMatch(/AI didn't answer/);
    expect((await getPlanState(WEEK)).note).toBe(state.note);

    // Planned again with the AI answering, the note goes.
    mockAi.reset();
    expect((await replanWeek(WEEK)).note).toBeNull();
  });

  it("has nothing to show, and saves nothing, when the call fails with an empty library", async () => {
    await household(["Ana"]);
    mockAi.setResponse("plan-meals", { slots: "not an answer" });
    await expect(generatePlan(WEEK)).rejects.toThrow();
    expect((await getPlanState(WEEK)).planned).toBe(false);
  });

  it("asks the AI to write only the dinners the shortlist can't fill", async () => {
    await household(["Ana"]);
    await dinners(5);
    await card({ title: "Quick soup", foods: ["carrots"], mealTypes: ["lunch"] });
    await breakfasts();
    resetCallCounters();
    const state = await generatePlan(WEEK);
    expect(calls()).toBe(1);
    expect(asked().slots.filter((slot) => slot.write).map((slot) => slot.meal)).toEqual(["dinner", "dinner"]);
    const ai = dinnersOf(state).filter((meal) => meal.source === "ai");
    expect(ai).toHaveLength(2);
    for (const meal of ai) expect((await rowFor(meal.id)).alternates).toEqual([]);
  });

  it("leaves out unread cards, extras and cards on the Check these list", async () => {
    await household(["Ana"]);
    await dinners(8);
    await breakfasts();
    await card({ title: "Waiting stew", foods: [], unread: ["1 lb. beef chuck", "2 carrots"] });
    await card({ title: "Green sauce", foods: ["basil"], course: "sauce" });
    await card({ title: "Chocolate cake", foods: ["flour"], course: "dessert" });
    const sorting = { mealTypes: ["dinner" as const], course: "main" as const };
    await card({ title: "Disputed dish", foods: ["rice"], check: { reason: "disagree", keywords: sorting, ai: sorting } });
    const state = await generatePlan(WEEK);
    const offered = (asked().dinner_cards ?? []).map((entry) => entry.title);
    for (const title of ["Waiting stew", "Green sauce", "Chocolate cake", "Disputed dish"]) {
      expect(offered).not.toContain(title);
      expect(meals(state).map((meal) => meal.title)).not.toContain(title);
    }
  });

  it("has no hard-rule violations in 50 plans, whatever cards the AI names", async () => {
    const risky: Spec[] = [
      { title: "Peanut stew", foods: ["peanuts", "sweet potato"] },
      { title: "Satay tofu", foods: ["tofu", "peanut butter"] },
      { title: "Tahini bowl", foods: ["tahini", "rice"] },
      { title: "Sesame greens", foods: ["sesame oil", "bok choy"] },
      { title: "Shrimp pasta", foods: ["shrimp", "pasta"] },
      { title: "Crab cakes", foods: ["crab", "breadcrumbs"] },
      { title: "Chicken pie", foods: ["chicken thighs", "potatoes"] },
      { title: "Beef chili", foods: ["ground beef", "kidney beans"] },
      { title: "Salmon rice", foods: ["salmon", "rice"] },
    ];
    const safe: Spec[] = [
      { title: "Lentil soup", foods: ["lentils", "carrots"], cuisine: "French" },
      { title: "Bean tacos", foods: ["black beans", "tomatoes"], cuisine: "Mexican" },
      { title: "Mushroom risotto", foods: ["mushrooms", "arborio rice"], cuisine: "Italian" },
      { title: "Chickpea salad", foods: ["chickpeas", "cucumber"], cuisine: "Greek" },
    ];
    const profiles: [string, string?, string?][][] = [
      [["Ana", "peanut"], ["Bo"]],
      [["Ana", "sesame"], ["Bo", "shellfish"]],
      [["Ana", "shellfish"], ["Bo", undefined, "vegetarian"]],
      [["Ana", "peanut, sesame"], ["Bo", "shellfish", "vegetarian"]],
      [["Ana", undefined, "vegetarian"], ["Bo", "peanut"], ["Cy", "sesame"]],
    ];
    let state = 1;
    const random = () => ((state = (state * 48271) % 2147483647) / 2147483647);
    let checked = 0;

    for (let run = 0; run < 50; run++) {
      mockAi.reset();
      await wipe();
      await household(...profiles[run % profiles.length]);
      const ids: number[] = [];
      for (const spec of [...risky, ...safe]) if (random() < 0.85) ids.push(await card(spec));
      choosing(
        () => (ids.length ? ids[Math.floor(random() * ids.length)] : null),
        ids.slice(0, 3),
      );
      let plan: PlanState;
      try {
        plan = await generatePlan(WEEK);
      } catch {
        continue;
      }
      const eaters = new Map<number, Person>((await listPeople()).map((person) => [person.id, person]));
      for (const meal of meals(plan)) {
        if (meal.state !== "ready" || !meal.title) continue;
        const texts = [meal.title, ...meal.ingredients.map((item) => item.name)];
        for (const id of meal.eaters) {
          const person = eaters.get(id)!;
          expect(findViolations(texts, person.hardRules), `run ${run}: ${meal.date} ${meal.slot} ${meal.title} for ${person.name}`).toEqual([]);
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(500);
  }, 240_000);
});

describe("swapping and Something new", () => {
  it("swaps a meal the AI wrote from the library without a call", async () => {
    await household(["Ana"]);
    await breakfasts();
    const state = await generatePlan(WEEK);
    const meal = at(state, 2, "dinner");
    expect(meal.source).toBe("ai");
    resetCallCounters();
    mockAi.reset();
    await card({ title: "Pear salad", foods: ["pears"] });
    const next = await swapMeal(meal.id);
    expect(calls()).toBe(0);
    expect(at(next, 2, "dinner").source).toBe("library");
    expect(at(next, 2, "dinner").title).not.toBe(meal.title);
    expect((await rowFor(meal.id)).alternates).toEqual([]);
  });

  it("says so when no other saved recipe fits a library dinner", async () => {
    await household(["Ana"]);
    await dinners(1);
    await card({ title: "Quick soup", foods: ["carrots"], mealTypes: ["lunch"] });
    await breakfasts();
    const state = await generatePlan(WEEK);
    const only = dinnersOf(state).find(meal => meal.source === "library")!;
    resetCallCounters();
    await expect(swapMeal(only.id)).rejects.toThrow(/Something new/);
    expect(calls()).toBe(0);
    expect(dinnersOf(await getPlanState(WEEK)).find(meal => meal.id === only.id)?.title).toBe(only.title);
  });

  it("replaces a library dinner with a meal the AI writes, with one call", async () => {
    await household(["Ana"]);
    await dinners(10);
    await breakfasts();
    const state = await generatePlan(WEEK);
    const meal = at(state, 2, "dinner");
    resetCallCounters();
    mockAi.reset();
    const next = await somethingNew(meal.id);
    expect(calls()).toBe(1);
    expect(at(next, 2, "dinner").source).toBe("ai");
    expect(at(next, 3, "lunch")).toMatchObject({ kind: "leftover", title: at(next, 2, "dinner").title });
  });

  it("gives a lunch on leftovers a new meal of its own", async () => {
    await household(["Ana"]);
    await dinners(10);
    await breakfasts();
    const state = await generatePlan(WEEK);
    const lunch = at(state, 3, "lunch");
    expect(lunch.kind).toBe("leftover");
    const before = at(state, 2, "dinner").servings;
    resetCallCounters();
    mockAi.reset();
    const next = await somethingNew(lunch.id);
    expect(calls()).toBe(1);
    expect(at(next, 3, "lunch")).toMatchObject({ kind: "idea", source: "ai" });
    expect(at(next, 2, "dinner").servings).toBeLessThan(before!);
  });

  it("changes nothing on a locked meal", async () => {
    await household(["Ana"]);
    await dinners(10);
    await breakfasts();
    const state = await generatePlan(WEEK);
    const meal = at(state, 2, "dinner");
    await updateMeal(meal.id, { locked: true });
    resetCallCounters();
    await expect(somethingNew(meal.id)).rejects.toThrow(/Unlock/);
    expect(calls()).toBe(0);
  });

  it("never puts a written meal that breaks an eater's rule in the slot", async () => {
    await household(["Ana", "peanut"]);
    await dinners(10);
    await breakfasts();
    const state = await generatePlan(WEEK);
    const meal = at(state, 2, "dinner");
    mockAi.setResponse("plan-meals", (prompt: AiPrompt) => {
      const request = JSON.parse(prompt.input) as Asked;
      return { slots: request.slots.map((slot) => ({ index: slot.index, options: [written("Peanut potatoes", "peanuts")] })) };
    });
    await expect(somethingNew(meal.id)).rejects.toThrow(/No safe new idea/);
    expect(at(await getPlanState(WEEK), 2, "dinner").title).toBe(meal.title);
  });
});

const template = async (name: string): Promise<TemplateView> =>
  (await getPrepState(WEEK)).templates.find((entry) => entry.name === name)!;

/** Plans a batch of a template for a day, and makes it on that day. */
async function made(name: string, on = 0, grams = 3000): Promise<number> {
  const found = await template(name);
  await addItems(
    found.inputs.map(
      (input) =>
        ({ name: input.name, category: "other", kind: "tracked", qty: grams, unit: "g", grams, status: "in", useBy: null }) as ItemDraft,
    ),
    "manual",
  );
  const state = await planBatch(WEEK, found.id, 2, day(on));
  const id = Math.max(...state.batches.filter((batch) => batch.status === "planned").map((batch) => batch.id));
  await makeBatch(WEEK, id, { storage: "fridge", today: day(on) });
  return id;
}

/** A week of dinners from the library, none of them using the preps. */
async function plannedWeek(): Promise<PlanState> {
  await dinners(10);
  await breakfasts();
  return generatePlan(WEEK);
}

describe("lunches of their own", () => {
  it("takes a quick library recipe with no call, and switching back restores servings and shopping", async () => {
    await household(["Ana"], ["Bo"]);
    await card({ title: "Tomato toast", foods: ["tomatoes", "bread"], mealTypes: ["lunch"], minutes: 10 });
    await card({ title: "Fast noodles", foods: ["noodles", "scallions"], mealTypes: ["dinner"], minutes: 15 });
    const state = await plannedWeek();
    const lunch = at(state, 3, "lunch");
    expect(lunch.kind).toBe("leftover");
    const dinnerBefore = at(state, 2, "dinner");
    resetCallCounters();

    const switched = await updateMeal(lunch.id, { kind: "idea" });
    expect(calls()).toBe(0);
    expect(at(switched, 3, "lunch")).toMatchObject({ kind: "idea", source: "library" });
    expect(["Tomato toast", "Fast noodles"]).toContain(at(switched, 3, "lunch").title);
    expect(at(switched, 2, "dinner").servings).toBe(dinnerBefore.servings! - 2);

    const back = await updateMeal(lunch.id, { kind: "leftover" });
    expect(calls()).toBe(0);
    expect(at(back, 2, "dinner").servings).toBe(dinnerBefore.servings);
    expect(back.shopping.map(({ name, qty }) => [name, qty])).toEqual(state.shopping.map(({ name, qty }) => [name, qty]));
  });

  it("keeps the AI's picks for each lunch, so the switch uses them", async () => {
    await household(["Ana"]);
    await dinners(10);
    await breakfasts();
    const soup = await card({ title: "Carrot soup", foods: ["carrots"], mealTypes: ["lunch"] });
    const toast = await card({ title: "Tomato toast", foods: ["tomatoes", "bread"], mealTypes: ["lunch"] });
    mockAi.setResponse("plan-meals", (prompt: AiPrompt) => {
      const request = JSON.parse(prompt.input) as Asked;
      return {
        slots: request.slots.map((slot) =>
          slot.meal === "lunch"
            ? {
                index: slot.index,
                lunch_picks: (slot.day === "Friday" ? [toast, soup] : [soup, toast]).map((id) => ({ card: id, packs: true })),
              }
            : { index: slot.index, pick: slot.suggested![0] },
        ),
      };
    });
    const state = await generatePlan(WEEK);
    resetCallCounters();
    const friday = await updateMeal(at(state, 4, "lunch").id, { kind: "idea" });
    expect(at(friday, 4, "lunch").title).toBe("Tomato toast");
    expect(calls()).toBe(0);
  });

  it("makes one call when neither a bowl nor a quick recipe fits", async () => {
    await household(["Ana"]);
    const state = await plannedWeek();
    resetCallCounters();
    mockAi.reset();
    const switched = await updateMeal(at(state, 3, "lunch").id, { kind: "idea" });
    expect(calls()).toBe(1);
    expect(at(switched, 3, "lunch")).toMatchObject({ kind: "idea", source: "ai", state: "ready" });
  });

  /** Answers every slot asked about with a lunch that has tahini in it. */
  const withTahini = (prompt: AiPrompt) => ({
    slots: (JSON.parse(prompt.input) as Asked).slots.map((slot) => ({ index: slot.index, options: [written("Sesame noodles", "tahini")] })),
  });

  it("still makes one call when the lunch it gets breaks an eater's rule, and leaves it needing a pick", async () => {
    await household(["Ana", "sesame"]);
    const state = await plannedWeek();
    const lunch = at(state, 3, "lunch");
    expect(lunch.kind).toBe("leftover");
    resetCallCounters();
    mockAi.reset();
    mockAi.queueResponses("plan-meals", withTahini);
    const switched = await updateMeal(lunch.id, { kind: "idea" });
    expect(calls()).toBe(1);
    expect(at(switched, 3, "lunch")).toMatchObject({ kind: "idea", state: "needs_pick", title: null });
    expect(JSON.stringify(switched)).not.toMatch(/tahini|sesame noodles/i);
    expect(await rowFor(lunch.id)).toMatchObject({ idea: null, cardId: null, alternates: [] });

    // "Find a meal" on the card is how it is asked again: one new question, one call.
    const found = await somethingNew(lunch.id);
    expect(calls()).toBe(2);
    expect(at(found, 3, "lunch")).toMatchObject({ kind: "idea", source: "ai", state: "ready" });
  });

  it("gives an answer that doesn't match the schema its one retry", async () => {
    await household(["Ana"]);
    const state = await plannedWeek();
    resetCallCounters();
    mockAi.reset();
    mockAi.queueResponses("plan-meals", { not: "an answer" });
    const switched = await updateMeal(at(state, 3, "lunch").id, { kind: "idea" });
    expect(calls()).toBe(2);
    expect(at(switched, 3, "lunch")).toMatchObject({ kind: "idea", source: "ai", state: "ready" });
  });

  it("stays on leftovers, with a clear error, when the retry doesn't match the schema either", async () => {
    await household(["Ana"]);
    const state = await plannedWeek();
    resetCallCounters();
    mockAi.reset();
    mockAi.setResponse("plan-meals", { not: "an answer" });
    await expect(updateMeal(at(state, 3, "lunch").id, { kind: "idea" })).rejects.toThrow(/could not use/);
    expect(calls()).toBe(2);
    expect(at(await getPlanState(WEEK), 3, "lunch").kind).toBe("leftover");
  });

  it("is also one call for Monday's lunch when Sunday's dinner is skipped and no recipe fits", async () => {
    await household(["Ana", "sesame"]);
    // No dinner recipes: Monday's lunch could otherwise take one.
    await breakfasts();
    const state = await generatePlan(WEEK);
    const next = addDays(WEEK, 7);
    expect(at(await generatePlan(next), 0, "lunch").kind).toBe("leftover");
    resetCallCounters();
    mockAi.reset();
    mockAi.queueResponses("plan-meals", withTahini);
    await updateMeal(at(state, 6, "dinner").id, { status: "skipped" });
    expect(calls()).toBe(1);
    expect(at(await getPlanState(next), 0, "lunch")).toMatchObject({ kind: "idea", state: "needs_pick", title: null });
  });

  it("takes a prep bowl first, with no call", async () => {
    await household(["Ana"]);
    await made("White rice");
    await made("Chickpeas");
    await card({ title: "Tomato toast", foods: ["tomatoes", "bread"], mealTypes: ["lunch"], minutes: 10 });
    const state = await plannedWeek();
    resetCallCounters();
    const switched = await updateMeal(at(state, 3, "lunch").id, { kind: "idea" });
    expect(calls()).toBe(0);
    const lunch = at(switched, 3, "lunch");
    expect(lunch).toMatchObject({ kind: "idea", source: "prep", state: "ready" });
    expect(lunch.title).toMatch(/^Prep bowl: /);
    expect(lunch.ingredients.map((item) => item.name).join(" ")).toMatch(/rice/);
    expect(lunch.ingredients.map((item) => item.name).join(" ")).toMatch(/chickpeas/);
  });

  it("takes a bowl of preps made after the week was planned, ahead of the picks made without them", async () => {
    await household(["Ana"]);
    await card({ title: "Tomato toast", foods: ["tomatoes", "bread"], mealTypes: ["lunch"], minutes: 10 });
    const state = await plannedWeek();
    expect((await rowFor(at(state, 3, "lunch").id)).lunchPicks.length).toBeGreaterThan(0);
    await made("White rice");
    await made("Chickpeas");
    resetCallCounters();
    const switched = await updateMeal(at(state, 3, "lunch").id, { kind: "idea" });
    expect(calls()).toBe(0);
    expect(at(switched, 3, "lunch")).toMatchObject({ kind: "idea", source: "prep", state: "ready" });
    expect(at(switched, 3, "lunch").title).toMatch(/^Prep bowl: /);
  });

  it("won't go back to leftovers of a dinner that doesn't keep", async () => {
    await household(["Ana"]);
    await card({ title: "Tomato toast", foods: ["tomatoes", "bread"], mealTypes: ["lunch"], minutes: 10 });
    const state = await plannedWeek();
    const lunch = at(state, 3, "lunch");
    await updateMeal(lunch.id, { kind: "idea" });
    const dinner = await rowFor(at(state, 2, "dinner").id);
    await (await getDb()).update(libraryCards).set({ tags: ["doesn't keep"] }).where(eq(libraryCards.id, dinner.cardId!));
    await expect(updateMeal(lunch.id, { kind: "leftover" })).rejects.toThrow(/doesn't keep/);
  });
});

describe("prep bowls", () => {
  const bowlOf = async (state: PlanState, offset: number) => {
    const switched = await updateMeal(at(state, offset, "lunch").id, { kind: "idea" });
    return at(switched, offset, "lunch");
  };

  it("never uses a tahini dressing for someone with a sesame rule, however it is named", async () => {
    await household(["Ana", "sesame"]);
    await made("White rice");
    await made("Chickpeas");
    const draft: TemplateDraft = {
      name: "House dressing",
      kind: "dressing",
      mainInput: "",
      inputs: [
        { name: "tahini", qty: 120, unit: "g", grams: 120 },
        { name: "lemon juice", qty: 60, unit: "g", grams: 60 },
      ],
      yieldGrams: 180,
      minutes: 5,
      fridgeDays: 5,
      freezerDays: null,
      note: "",
    };
    await createTemplate(WEEK, draft);
    await made("House dressing");
    await made("Lemon tahini dressing");
    const state = await plannedWeek();
    // Wednesday takes the bowl there is; Thursday can't have the same one again.
    const lunches = [await bowlOf(state, 2), await bowlOf(state, 3)];
    expect(lunches[0].source).toBe("prep");
    for (const lunch of lunches) {
      expect(lunch.ingredients.map((item) => item.name).join(" ")).not.toMatch(/dressing|tahini/i);
      expect(lunch.title ?? "").not.toMatch(/dressing|tahini/i);
    }
  });

  it("uses a safe dressing where there is one", async () => {
    await household(["Ana"]);
    await made("White rice");
    await made("Chickpeas");
    await made("Vinaigrette");
    const state = await plannedWeek();
    const lunch = await bowlOf(state, 3);
    expect(lunch.source).toBe("prep");
    expect(lunch.ingredients.map((item) => item.name).join(" ")).toMatch(/vinaigrette/i);
  });

  it("never uses a prep before it is ready or after its use-by date", async () => {
    await household(["Ana"]);
    await made("Chickpeas", 0);
    // Cooked on Thursday, and it keeps three or four days.
    const rice = await template("White rice");
    const planned = await planBatch(WEEK, rice.id, 1, day(3));
    const batch = planned.batches.find((entry) => entry.status === "planned")!;
    const state = await plannedWeek();
    const before = await bowlOf(state, 1);
    expect(before.source).not.toBe("prep");
    const inTime = await bowlOf(state, 4);
    expect(inTime.source).toBe("prep");

    // Past the date the pantry gives for it, nothing uses it.
    await makeBatch(WEEK, batch.id, { storage: "fridge", today: day(3) });
    await (await getDb()).update(pantryItems).set({ useBy: day(4) }).where(eq(pantryItems.name, "cooked white rice"));
    const late = await bowlOf(state, 6);
    expect(late.source).not.toBe("prep");
  });

  it("differs from the bowl the day before", async () => {
    await household(["Ana"]);
    await made("White rice");
    await made("Chickpeas");
    await made("Black beans");
    const state = await plannedWeek();
    const wednesday = await bowlOf(state, 2);
    const thursday = await bowlOf(state, 3);
    expect([wednesday.source, thursday.source]).toEqual(["prep", "prep"]);
    expect(thursday.title).not.toBe(wednesday.title);
  });

  it("takes its portions from the template's own figure when there is one", async () => {
    await household(["Ana"]);
    await made("White rice");
    await made("Chickpeas");
    const rice = await template("White rice");
    const { name, kind, method, mainInput, inputs, yieldGrams, minutes, readyDays, fridgeDays, freezerDays, note } = rice;
    await updateTemplate(WEEK, rice.id, { name, kind, method, mainInput, inputs, yieldGrams, minutes, readyDays, fridgeDays, freezerDays, note, bowlGrams: 90 });
    const state = await plannedWeek();
    const lunch = await bowlOf(state, 3);
    expect(lunch.source).toBe("prep");
    expect(lunch.ingredients.find((item) => /rice/.test(item.name))?.grams).toBe(90);
  });

  it("takes only its portions out of the pantry when cooked, and undo puts them back exactly", async () => {
    await household(["Ana"]);
    await made("White rice");
    await made("Chickpeas");
    const state = await plannedWeek();
    const lunch = await bowlOf(state, 3);
    expect(lunch.source).toBe("prep");
    const snapshot = async () =>
      (await listPantry())
        .map(({ id, name, qty, unit, grams, status, useBy }) => ({ id, name, qty, unit, grams, status, useBy }))
        .sort((a, b) => a.id - b.id);
    const before = await snapshot();
    await cookMeal(lunch.id);
    const after = await snapshot();
    const portion = lunch.ingredients.find((item) => /chickpeas/.test(item.name))!.grams!;
    const chickpeas = (list: typeof before) => list.find((item) => item.name === "cooked chickpeas")!;
    expect(chickpeas(before).grams! - chickpeas(after).grams!).toBeCloseTo(portion, 0);
    await undoCook(lunch.id);
    expect(await snapshot()).toEqual(before);
  });
});

describe("packed lunch days and dinners that don't keep", () => {
  it("gives a packed day a lunch that packs well", async () => {
    await household(["Ana"]);
    await updateSettings({ packedLunchDays: [3] });
    await card({ title: "Soft omelet", foods: ["eggs"], mealTypes: ["lunch"], minutes: 10 });
    await card({ title: "Grain salad", foods: ["farro", "cucumber"], mealTypes: ["lunch"], minutes: 20, tags: ["packs well"] });
    const state = await plannedWeek();
    expect(asked().slots.find((slot) => slot.meal === "lunch" && slot.day === "Thursday")?.packed).toBe(true);
    const thursday = await updateMeal(at(state, 3, "lunch").id, { kind: "idea" });
    expect(at(thursday, 3, "lunch").title).toBe("Grain salad");
    const friday = await updateMeal(at(state, 4, "lunch").id, { kind: "idea" });
    expect(at(friday, 4, "lunch").source).toBe("library");
  });

  it("writes a packed day's lunch when nothing saved packs well", async () => {
    await household(["Ana"]);
    await updateSettings({ packedLunchDays: [3] });
    await card({ title: "Soft omelet", foods: ["eggs"], mealTypes: ["lunch"], minutes: 10 });
    mockAi.setResponse("plan-meals", (prompt: AiPrompt) => {
      const request = JSON.parse(prompt.input) as Asked;
      return {
        slots: request.slots.map((slot) =>
          slot.meal === "lunch"
            ? { index: slot.index, lunch_picks: [], options: [written("Potato salad")] }
            : { index: slot.index, pick: slot.suggested?.[0] ?? null, options: [written(`Meal ${slot.index}`)] },
        ),
      };
    });
    const state = await plannedWeek();
    const thursday = await updateMeal(at(state, 3, "lunch").id, { kind: "idea" });
    expect(at(thursday, 3, "lunch")).toMatchObject({ source: "ai", title: "Potato salad" });
  });

  it("doesn't bring a remembered lunch back on a day that has become a packed day", async () => {
    await household(["Ana"]);
    await card({ title: "Soft omelet", foods: ["eggs"], mealTypes: ["lunch"], minutes: 10 });
    await dinners(9);
    await breakfasts();
    const state = await generatePlan(WEEK);
    const id = at(state, 3, "lunch").id;
    expect(at(await updateMeal(id, { kind: "idea" }), 3, "lunch").title).toBe("Soft omelet");
    await updateMeal(id, { kind: "leftover" });
    // With no packed days, the same lunch comes back.
    expect(at(await updateMeal(id, { kind: "idea" }), 3, "lunch").title).toBe("Soft omelet");
    await updateMeal(id, { kind: "leftover" });
    await updateSettings({ packedLunchDays: [3] });
    await card({ title: "Grain salad", foods: ["farro", "cucumber"], mealTypes: ["lunch"], minutes: 20, tags: ["packs well"] });
    expect(at(await updateMeal(id, { kind: "idea" }), 3, "lunch").title).toBe("Grain salad");
  });

  it("never plans a card that doesn't keep the night before a leftover lunch", async () => {
    await household(["Ana"]);
    const fragile = await card({ title: "Crispy fish", foods: ["white fish"], tags: ["doesn't keep"] });
    await dinners(9);
    await breakfasts();
    choosing(() => fragile, [fragile]);
    const state = await generatePlan(WEEK);
    for (let offset = 0; offset < 7; offset++) {
      expect(at(state, offset, "dinner").title).not.toBe("Crispy fish");
      expect((await rowFor(at(state, offset, "dinner").id)).altCards).not.toContain(fragile);
    }
    // With the next day's lunch a meal of its own, it can be that day's dinner.
    mockAi.reset();
    await card({ title: "Tomato toast", foods: ["tomatoes", "bread"], mealTypes: ["lunch"], minutes: 10 });
    await updateMeal(at(state, 3, "lunch").id, { kind: "idea" });
    await updateMeal(at(state, 3, "lunch").id, { locked: true });
    choosing((slot) => (slot.day === "Wednesday" ? fragile : null), [fragile]);
    const again = await replanWeek(WEEK);
    expect(at(again, 2, "dinner").title).toBe("Crispy fish");
    expect(at(again, 3, "lunch").kind).toBe("idea");
  });
});

describe("recipes still waiting to be read", () => {
  it("is read with one call when it is set on a morning by hand", async () => {
    await household(["Ana"]);
    await dinners(8);
    await breakfasts();
    const state = await generatePlan(WEEK);
    const id = await card({ title: "Pear porridge", foods: [], mealTypes: ["breakfast"], unread: ["1 cup rolled oats", "1 pear"] });
    resetCallCounters();
    const next = await updateMeal(at(state, 2, "breakfast").id, { cardId: id });
    expect(calls()).toBe(1);
    expect(at(next, 2, "breakfast").title).toBe("Pear porridge");
    const [row] = await (await getDb()).select().from(libraryCards).where(eq(libraryCards.id, id));
    expect(row.aiRead).toBe(true);
    expect(row.ingredients.length).toBeGreaterThan(0);
  });

  it("is refused, with no call, when its lines break an eater's rule", async () => {
    await household(["Ana", "sesame"]);
    await dinners(8);
    await breakfasts();
    const state = await generatePlan(WEEK);
    const id = await card({ title: "Morning toast", foods: [], mealTypes: ["breakfast"], unread: ["2 slices bread", "2 Tbsp. tahini"] });
    resetCallCounters();
    await expect(updateMeal(at(state, 2, "breakfast").id, { cardId: id })).rejects.toThrow(/isn't safe/);
    expect(calls()).toBe(0);
  });

  it("is read with one call when it is added to My breakfasts", async () => {
    await household(["Ana"]);
    const id = await card({ title: "Pear porridge", foods: [], mealTypes: ["breakfast"], unread: ["1 cup rolled oats", "1 pear"] });
    resetCallCounters();
    const result = await changeMine({ add: [id] });
    expect(calls()).toBe(1);
    expect(result.mine.map((entry) => entry.title)).toEqual(["Pear porridge"]);
  });
});
