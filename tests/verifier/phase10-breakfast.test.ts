// Verifier (phase 10): breakfast, checked independently of the builder's tests. Mock AI and mock
// FoodData Central only; call budgets from the adapters' call counters.
import { readFileSync } from "node:fs";
import path from "node:path";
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
import { addPerson, addRules, getHousehold, listPeople, updateSettings } from "@/lib/household/store";
import { getDiary } from "@/lib/intake/store";
import { addItems, listPantry } from "@/lib/pantry/store";
import type { ItemDraft } from "@/lib/pantry/types";
import { cookMeal, undoCook } from "@/lib/plan/cook";
import { generatePlan, getPlanState, replanWeek, swapMeal, updateMeal } from "@/lib/plan/store";
import type { MealView, PlanState } from "@/lib/plan/types";
import { getPrepState, makeBatch, planBatch, updateTemplate } from "@/lib/prep/store";
import type { TemplateDraft } from "@/lib/prep/types";

const WEEK = "2027-05-03";
const NEXT = "2027-05-10";
const AFTER = "2027-05-17";

async function wipe() {
  const db = await getDb();
  for (const table of [
    cookEvents, intakeLogs, shoppingItems, planMeals, plans, apiCache, aiCalls, ingredientFoods,
    libraryCards, pantryItems, prepBatches, prepRecipes, prepSeed, people, settings,
  ]) {
    await db.delete(table);
  }
}

beforeEach(async () => {
  mockAi.reset();
  await wipe();
  resetCallCounters();
});

const ai = () => callCounters.ai.count();
const external = () => ({
  ai: callCounters.ai.count(),
  nutrition: callCounters.nutrition.count(),
  fetcher: callCounters.fetcher.count(),
  youtube: callCounters.youtube.count(),
});

async function household(...members: [string, string?][]): Promise<number[]> {
  for (const [name] of members) await addPerson(name);
  const saved = await listPeople();
  for (const [index, [, rule]] of members.entries()) if (rule) await addRules(saved[index].id, rule, "allergy");
  return (await listPeople()).map((person) => person.id);
}

let serial = 0;
async function card(title: string, foods: string[], mealTypes: ("breakfast" | "lunch" | "dinner")[] = ["breakfast"], cuisine: string | null = null) {
  serial++;
  const [row] = await (await getDb())
    .insert(libraryCards)
    .values({
      title,
      summary: "",
      sourceUrl: `https://verifier.example.com/p10-${serial}`,
      sourceType: "blog",
      ingredients: foods.map((name) => ({ name, qty: 100, unit: "g" as const, grams: 100, query: name })),
      tags: [],
      cuisine,
      cookMinutes: 10,
      mealTypes,
      sourceLines: [],
      partial: false,
    })
    .returning({ id: libraryCards.id });
  return row.id;
}

const SEVEN_DINNERS: [string, string, string][] = [
  ["V Bean tacos", "black beans", "Mexican"],
  ["V Lentil dal", "lentils", "Indian"],
  ["V Chickpea stew", "chickpeas", "Greek"],
  ["V Tofu stir fry", "firm tofu", "Chinese"],
  ["V Mushroom risotto", "mushrooms", "Italian"],
  ["V Egg fried rice", "eggs", "Korean"],
  ["V Potato curry", "potatoes", "Thai"],
  ["V Squash soup", "butternut squash", "French"],
];
const addDinners = async () => {
  for (const [title, food, cuisine] of SEVEN_DINNERS) await card(title, [food, "onions"], ["dinner"], cuisine);
};

const meals = (state: PlanState) => state.days.flatMap((day) => day.meals);
const mornings = (state: PlanState) => state.days.map((day) => day.meals.find((meal) => meal.slot === "breakfast")!);
const at = (state: PlanState, day: number, slot: "breakfast" | "lunch" | "dinner"): MealView =>
  state.days[day].meals.find((meal) => meal.slot === slot)!;
const titles = (state: PlanState) => mornings(state).map((meal) => meal.title);
const consecutiveRepeats = (list: (string | null)[]) =>
  list.flatMap((title, index) => (index > 0 && title !== null && title === list[index - 1] ? [index] : []));
const slotsAsked = (prompt: AiPrompt) => (JSON.parse(prompt.input) as { slots: { index: number; day: string; meal: string }[] }).slots;
const planPrompts = () => mockAi.prompts.filter((prompt) => prompt.purpose === "plan-meals");
/**
 * Phase 11: a week the library and preps cover makes exactly 1 call (the pick call) that writes no
 * new meals: no slot in it is marked "write", no breakfast option is asked for, and no meal is AI-written.
 */
const pickCallOnly = (state: PlanState) => {
  expect(ai()).toBe(1);
  for (const prompt of planPrompts()) {
    const slots = JSON.parse(prompt.input).slots as { meal: string; write?: boolean }[];
    expect(slots.filter((slot) => slot.write)).toEqual([]);
    expect(slots.filter((slot) => slot.meal === "breakfast")).toEqual([]);
  }
  expect(meals(state).filter((meal) => meal.source === "ai").map((meal) => `${meal.date} ${meal.slot}`)).toEqual([]);
};
const textOf = (dish: { title: string | null; ingredients: { name: string }[] }) =>
  `${dish.title ?? ""} ${dish.ingredients.map((item) => item.name).join(" ")}`;
const stock = (name: string, grams: number, extra: Partial<ItemDraft> = {}): ItemDraft =>
  ({ name, category: "other", kind: "tracked", qty: grams, unit: "g", grams, status: "in", useBy: null, ...extra }) as ItemDraft;
const snapshot = async () =>
  (await listPantry())
    .map((item) => `${item.name}|${item.qty}|${item.unit}|${item.grams}|${item.status}|${item.useBy}`)
    .sort()
    .join("\n");
const draftsOf = (drafts: Awaited<ReturnType<typeof readTyped>>["drafts"]) => drafts.map(({ breaks, ...rest }) => (void breaks, rest));

// -----------------------------------------------------------------------------------------------
describe("Done when: 21 slots, breakfast never leftovers", () => {
  it("a new week has 21 slots in breakfast, lunch, dinner order; no breakfast is or can become leftovers", async () => {
    await household(["Ana"], ["Bo"]);
    await addDinners();
    const state = await generatePlan(WEEK);
    expect(meals(state)).toHaveLength(21);
    expect(state.days.map((day) => day.meals.map((meal) => meal.slot))).toEqual(Array(7).fill(["breakfast", "lunch", "dinner"]));
    for (const meal of mornings(state)) {
      expect(meal).toMatchObject({ kind: "idea", leftoverFrom: null, state: "ready" });
      await expect(updateMeal(meal.id, { kind: "leftover" })).rejects.toThrow(/Only a lunch/);
    }
    // Stored rows say the same.
    const rows = await (await getDb()).select().from(planMeals);
    expect(rows.filter((row) => row.slot === "breakfast").every((row) => row.kind === "idea" && row.leftoverOf === null)).toBe(true);
    // No dinner's servings include a breakfast: 2 eaters + 2 at the next lunch.
    for (let day = 0; day < 7; day++) expect(at(state, day, "dinner").servings).toBe(4);
  });
});

describe("Done when: the AI call budget with breakfasts", () => {
  it("empty library: 1 call fills all 21 slots, asking for 3 breakfast options (not 7 mornings) with 2 alternates each", async () => {
    await household(["Ana"]);
    const state = await generatePlan(WEEK);
    expect(ai()).toBe(1);
    expect(meals(state).every((meal) => meal.state === "ready")).toBe(true);
    const asked = slotsAsked(planPrompts()[0]).filter((slot) => slot.meal === "breakfast");
    expect(asked).toHaveLength(3);
    const set = new Set(titles(state));
    expect(set.size).toBe(3);
    expect(consecutiveRepeats(titles(state))).toEqual([]);
    for (const title of set) expect(titles(state).filter((t) => t === title).length).toBeGreaterThanOrEqual(2);
    expect(mornings(state).every((meal) => meal.source === "ai")).toBe(true);
    // Each morning holds 2 spare ideas.
    const rows = (await (await getDb()).select().from(planMeals)).filter((row) => row.slot === "breakfast");
    for (const row of rows) expect(row.alternates.length).toBe(2);
    // An exact repeat (plan wiped, same inputs) makes no external call at all.
    const db = await getDb();
    for (const table of [shoppingItems, planMeals, plans]) await db.delete(table);
    resetCallCounters();
    const again = await generatePlan(WEEK);
    expect(external()).toEqual({ ai: 0, nutrition: 0, fetcher: 0, youtube: 0 });
    expect(titles(again)).toEqual(titles(state));
  });

  it("a rejected breakfast option and a rejected dinner go into ONE batched retry: 2 calls in all", async () => {
    await household(["Ana", "sesame"]);
    let round = 0;
    mockAi.setResponse("plan-meals", (prompt: AiPrompt) => {
      round++;
      return {
        slots: slotsAsked(prompt).map(({ index, meal }) => ({
          index,
          options: [0, 1, 2].map((n) => ({
            title: round === 1 && n === 0 ? `Tahini ${meal} ${index}` : `Plain ${meal} ${index}-${round}-${n}`,
            summary: "A simple dish.",
            cuisine: null,
            cook_minutes: 10,
            ingredients: [{ name: round === 1 && n === 0 ? "tahini" : `potatoes`, qty: 100, unit: "g", grams: 100, query: "potatoes" }],
          })),
        })),
      };
    });
    const state = await generatePlan(WEEK);
    expect(ai()).toBeLessThanOrEqual(2);
    for (const meal of meals(state)) expect(textOf(meal)).not.toMatch(/tahini/i);
    expect(meals(state).every((meal) => meal.state === "ready")).toBe(true);
  });

  it("an invalid first answer gets one retry, then a clear error state, no crash (invariant 4)", async () => {
    await household(["Ana"]);
    mockAi.setResponse("plan-meals", { slots: "nope" });
    const result = await generatePlan(WEEK).then(
      (state) => ({ ok: true as const, state }),
      (error: Error) => ({ ok: false as const, message: error.message }),
    );
    expect(ai()).toBe(2);
    if (result.ok) expect(meals(result.state).filter((m) => m.slot === "breakfast").every((m) => m.state === "needs_pick" || m.title)).toBe(true);
    else expect(result.message.length).toBeGreaterThan(5);
  });
});

describe("Done when: My breakfasts", () => {
  it("with 2 in My breakfasts the week alternates them exactly and the AI isn't asked for breakfasts", async () => {
    await household(["Ana"], ["Bo"]);
    const oats = await card("Oats and pear", ["rolled oats", "pear"]);
    const eggs = await card("Eggs and rye", ["eggs", "rye bread"]);
    await card("Library granola", ["granola", "milk"]); // a third breakfast card must not be used
    await changeMine({ add: [oats, eggs] });
    let state = await generatePlan(WEEK);
    // Empty of dinners: the AI is asked, but for no breakfast.
    expect(ai()).toBe(1);
    for (const prompt of planPrompts()) expect(slotsAsked(prompt).filter((slot) => slot.meal === "breakfast")).toEqual([]);
    const list = titles(state);
    expect(new Set(list)).toEqual(new Set(["Oats and pear", "Eggs and rye"]));
    expect(consecutiveRepeats(list)).toEqual([]);
    // And with dinners from the library, nothing at all is asked.
    await wipe();
    resetCallCounters();
    mockAi.reset();
    await household(["Ana"], ["Bo"]);
    const a = await card("Oats and pear", ["rolled oats", "pear"]);
    const b = await card("Eggs and rye", ["eggs", "rye bread"]);
    await changeMine({ add: [a, b] });
    await addDinners();
    state = await generatePlan(WEEK);
    pickCallOnly(state); // phase 11: was 0 calls
    expect(consecutiveRepeats(titles(state))).toEqual([]);
  });

  it("is kept from week to week: generating, re-planning and saving settings (PUT body with and without myBreakfasts) never change it", async () => {
    await household(["Ana"]);
    const a = await card("Oats and pear", ["rolled oats", "pear"]);
    const b = await card("Eggs and rye", ["eggs", "rye bread"]);
    await changeMine({ add: [b, a] });
    const want = [b, a];
    await generatePlan(WEEK);
    expect((await getHousehold()).settings.myBreakfasts).toEqual(want);
    await replanWeek(WEEK);
    await generatePlan(NEXT);
    const next = await getPlanState(NEXT);
    expect(next.myBreakfasts.map((entry) => entry.id)).toEqual(want);
    expect(new Set(titles(next))).toEqual(new Set(["Oats and pear", "Eggs and rye"]));
    // Settings saved without the field (e.g. the Profile page) keep it.
    await updateSettings({ units: "metric" });
    expect((await getHousehold()).settings.myBreakfasts).toEqual(want);
    await generatePlan(AFTER);
    expect((await getPlanState(AFTER)).myBreakfasts.map((entry) => entry.id)).toEqual(want);
  });

  it("a searched card (any card, even a dinner) and a typed one join My breakfasts and can each set one morning", async () => {
    const [ana] = await household(["Ana"]);
    void ana;
    await addDinners();
    const dal = (await getBreakfasts()).library.find((entry) => entry.title === "V Lentil dal")!;
    expect(dal.breakfast).toBe(false);
    let view = await changeMine({ add: [dal.id] });
    expect(view.mine.map((entry) => entry.title)).toEqual(["V Lentil dal"]);
    const { drafts } = await readTyped("Porridge with apple\nyogurt and berries");
    const { ids } = await saveTyped(draftsOf(drafts), true);
    view = await getBreakfasts();
    expect(view.mine.map((entry) => entry.id)).toEqual([dal.id, ...ids]);
    const state = await generatePlan(WEEK);
    // Setting one morning from a search and from a typed card.
    let next = await updateMeal(at(state, 4, "breakfast").id, { cardId: dal.id });
    expect(at(next, 4, "breakfast")).toMatchObject({ title: "V Lentil dal", source: "library" });
    next = await updateMeal(at(next, 5, "breakfast").id, { cardId: ids[1] });
    expect(at(next, 5, "breakfast").title).toBe(drafts[1].title);
    // Only those two mornings changed.
    const changed = titles(next).flatMap((title, day) => (title === titles(state)[day] ? [] : [day]));
    expect(changed.every((day) => day === 4 || day === 5)).toBe(true);
    // Setting a lunch or dinner from a card this way is refused.
    await expect(updateMeal(at(next, 4, "dinner").id, { cardId: dal.id })).rejects.toThrow(/Only a breakfast/);
  });
});

describe("Done when: typed breakfasts", () => {
  const TYPED = "Oatmeal with banana\nEggs and toast\nYogurt with berries and honey";

  it("several at once make 1 AI call; a repeat (different case and spacing) makes 0 external calls; cancel saves nothing", async () => {
    await household(["Ana"]);
    const before = await (await getDb()).select().from(libraryCards);
    const { drafts } = await readTyped(TYPED);
    expect(ai()).toBe(1);
    expect(drafts).toHaveLength(3);
    for (const draft of drafts) expect(draft.ingredients.length).toBeGreaterThan(0);
    for (const draft of drafts) for (const item of draft.ingredients) expect(item.grams).toBeGreaterThan(0);
    // "Cancel": nothing new in the library, nothing in My breakfasts, no plan change.
    expect(await (await getDb()).select().from(libraryCards)).toEqual(before);
    expect((await getHousehold()).settings.myBreakfasts).toEqual([]);
    resetCallCounters();
    await readTyped("  oatmeal with BANANA \n\n eggs and toast\nyogurt with berries and honey  ");
    expect(external()).toEqual({ ai: 0, nutrition: 0, fetcher: 0, youtube: 0 });
    // Saving makes no AI call; it creates manual cards tagged breakfast with the user's edits.
    const edited = draftsOf(drafts);
    edited[0] = { ...edited[0], title: "Banana oats (mine)" };
    const { ids } = await saveTyped(edited, true);
    expect(ai()).toBe(0);
    const rows = (await (await getDb()).select().from(libraryCards)).filter((row) => ids.includes(row.id));
    expect(rows.map((row) => row.title).sort()).toEqual(["Banana oats (mine)", "Eggs and toast", "Yogurt with berries and honey"].sort());
    for (const row of rows) {
      expect(row.sourceType).toBe("manual");
      expect(row.tags).toContain("breakfast");
      expect(row.mealTypes).toEqual(["breakfast"]);
    }
  });

  it("each needs at least one ingredient, and steps or empty input are refused", async () => {
    await household(["Ana"]);
    await expect(saveTyped([{ title: "Air", cuisine: null, ingredients: [] }], true)).rejects.toThrow(/at least one ingredient/);
    await expect(readTyped("   ")).rejects.toThrow();
    expect(await (await getDb()).select().from(libraryCards)).toEqual([]);
  });

  it("the AI sneaking instruction text into a typed breakfast is dropped, never stored (invariant 6)", async () => {
    await household(["Ana"]);
    mockAi.setResponse("breakfast-parse", {
      breakfasts: [
        { title: "Preheat the oven to 350F. Bake for 20 minutes.", cuisine: null, ingredients: [{ name: "oats", qty: 50, unit: "g", grams: 50, query: "oats" }] },
        { title: "Good oats", cuisine: null, ingredients: [{ name: "stir the oats into boiling water for 5 minutes", qty: 50, unit: "g", grams: 50, query: "oats" }] },
        { title: "Plain toast", cuisine: null, ingredients: [{ name: "bread", qty: 60, unit: "g", grams: 60, query: "bread" }] },
      ],
    });
    const { drafts } = await readTyped("whatever I eat");
    expect(drafts.map((draft) => draft.title)).toEqual(["Plain toast"]);
  });
});

describe("Done when: hard rules on typed and searched breakfasts", () => {
  it("a typed or searched breakfast that breaks an eater's rule is never placed for them, and the app says why", async () => {
    const [ana, bo] = await household(["Ana"], ["Bo", "sesame, milk"]);
    const ghee = await card("Ghee paratha", ["ghee", "flour"]);
    const { drafts } = await readTyped("tahini toast\nbanana oats");
    expect(drafts[0].breaks.join(" ")).toMatch(/Bo/);
    expect(drafts[1].breaks).toEqual([]);
    const { ids } = await saveTyped(draftsOf(drafts), true);
    await changeMine({ add: [ghee] });
    const view = await getBreakfasts();
    expect(view.mine.find((entry) => entry.id === ghee)!.breaks.join(" ")).toMatch(/Bo.*(Milk|Dairy).*ghee/i);
    expect(view.mine.find((entry) => entry.id === ids[0])!.breaks.join(" ")).toMatch(/Bo.*Sesame.*tahini/i);
    let state = await generatePlan(WEEK);
    expect(state.warnings.join(" ")).toMatch(/Tahini toast.*Bo/);
    expect(state.warnings.join(" ")).toMatch(/Ghee paratha.*Bo/);
    for (const meal of mornings(state)) expect(textOf(meal)).not.toMatch(/tahini|ghee/i);
    // Setting it on a morning Bo eats: refused, naming Bo and the rule.
    await expect(updateMeal(at(state, 2, "breakfast").id, { cardId: ids[0] })).rejects.toThrow(/Bo.*Sesame/);
    await expect(updateMeal(at(state, 2, "breakfast").id, { cardId: ghee })).rejects.toThrow(/Bo/);
    // A morning only Ana eats may have it, but adding Bo back must not leave it there.
    state = await updateMeal(at(state, 2, "breakfast").id, { attendees: [ana] });
    state = await updateMeal(at(state, 2, "breakfast").id, { cardId: ids[0] });
    expect(at(state, 2, "breakfast").title).toBe("Tahini toast");
    state = await updateMeal(at(state, 2, "breakfast").id, { attendees: [ana, bo] }).catch(() => state);
    const wed = at(await getPlanState(WEEK), 2, "breakfast");
    if (wed.eaters.includes(bo)) expect(textOf(wed)).not.toMatch(/tahini/i);
  });

  it("a hard rule added after planning keeps the rule-breaking breakfast off that person's mornings", async () => {
    const [, bo] = await household(["Ana"], ["Bo"]);
    const a = await card("Hummus toast", ["hummus", "bread"]);
    const b = await card("Fruit bowl", ["apple", "banana"]);
    await changeMine({ add: [a, b] });
    await generatePlan(WEEK);
    await addRules(bo, "sesame", "allergy");
    const state = await getPlanState(WEEK);
    for (const meal of mornings(state)) {
      if (meal.state === "ready" && meal.eaters.includes(bo)) expect(textOf(meal), meal.date).not.toMatch(/hummus/i);
    }
    const replanned = await replanWeek(WEEK);
    for (const meal of mornings(replanned)) if (meal.eaters.includes(bo)) expect(textOf(meal)).not.toMatch(/hummus/i);
  });
});

describe("Done when: library and preps cover the week -> 1 pick call that writes nothing (phase 11)", () => {
  it("one My breakfast plus a made baked-oatmeal batch plus 7 library dinners: only the pick call", async () => {
    await household(["Ana"]);
    await addDinners();
    const fruit = await card("Fruit bowl", ["apple", "banana"]);
    await changeMine({ add: [fruit] });
    const oatmeal = (await getPrepState(WEEK)).templates.find((entry) => entry.name === "Baked oatmeal")!;
    await addItems([stock("rolled oats", 2000), stock("milk", 3000), stock("eggs", 1000), stock("banana", 2000), stock("maple syrup", 500), stock("baking powder", 200), stock("cinnamon", 200), stock("salt", 500)], "manual");
    const planned = await planBatch(WEEK, oatmeal.id, 1, WEEK);
    await makeBatch(WEEK, planned.batches.find((entry) => entry.status === "planned")!.id, { storage: "fridge", today: WEEK });
    resetCallCounters();
    const state = await generatePlan(WEEK, undefined, { today: WEEK });
    pickCallOnly(state); // phase 11: was 0 calls
    expect(meals(state).every((meal) => meal.state === "ready")).toBe(true);
    // Re-check (round 2): the plan forbids a consecutive repeat only "while 2 or more safe options
    // exist". The oatmeal can fill a morning only from the day it was made to its use-by date
    // (inclusive, the app's convention since phase 9), so after use-by only Fruit bowl is left and
    // a repeat there is allowed. On every morning where both options are available, a repeat is
    // still a failure, and the prep must never sit on a morning past its use-by.
    const prepped = (await listPantry()).find((item) => item.madeFrom)!;
    expect(prepped.useBy).toBeTruthy();
    const useBy = prepped.useBy!;
    const list = mornings(state);
    const bothAvailable = (index: number) => list[index].date >= WEEK && list[index].date <= useBy;
    const sequence = list.map((meal) => `${meal.date} ${meal.title}`).join(" > ");
    for (const index of consecutiveRepeats(titles(state))) {
      // A repeat on morning i is allowed only if morning i or morning i-1 had a single option.
      expect(bothAvailable(index) && bothAvailable(index - 1), `repeat at ${index}: ${sequence}`).toBe(false);
    }
    for (const meal of list) if (meal.source === "prep") expect(meal.date <= useBy, sequence).toBe(true);
    // The window before use-by has 2+ safe options, so it alternates there.
    const window = titles(state).filter((_, index) => bothAvailable(index));
    expect(consecutiveRepeats(window), sequence).toEqual([]);
    expect(list.filter((meal) => meal.source === "prep").length).toBeGreaterThan(1);
  });

  it("round 2: the safe-option count still honours hard rules: oatmeal unsafe for a dairy eater -> the AI tops up, oatmeal never placed for them", async () => {
    const [, bo] = await household(["Ana"], ["Bo", "dairy"]);
    await addDinners();
    const fruit = await card("Fruit bowl", ["apple", "banana"]);
    await changeMine({ add: [fruit] });
    const oatmeal = (await getPrepState(WEEK)).templates.find((entry) => entry.name === "Baked oatmeal")!;
    await addItems([stock("rolled oats", 2000), stock("milk", 3000), stock("eggs", 1000), stock("banana", 2000), stock("maple syrup", 500), stock("baking powder", 200), stock("cinnamon", 200), stock("salt", 500)], "manual");
    const planned = await planBatch(WEEK, oatmeal.id, 1, WEEK);
    await makeBatch(WEEK, planned.batches.find((entry) => entry.status === "planned")!.id, { storage: "fridge", today: WEEK });
    resetCallCounters();
    const state = await generatePlan(WEEK, undefined, { today: WEEK });
    // Only 1 option (Fruit bowl) is safe for both eaters, so the plan call asks for breakfasts.
    expect(ai()).toBe(1);
    expect(slotsAsked(planPrompts()[0]).some((slot) => slot.meal === "breakfast")).toBe(true);
    for (const meal of mornings(state)) {
      if (meal.eaters.includes(bo)) {
        expect(meal.source, meal.date).not.toBe("prep");
        expect(textOf(meal), meal.date).not.toMatch(/baked oatmeal|\bmilk|(?<!peanut )butter|cheese|yogurt|cream|ghee/i);
      }
    }
    expect(consecutiveRepeats(titles(state)), titles(state).join(" > ")).toEqual([]);
  });

  it("round 2: oatmeal batch + 1 My breakfast, lock each morning up to use-by in turn, re-plan: no repeat inside the use-by window, 0 AI calls", async () => {
    await household(["Ana"]);
    await addDinners();
    const fruit = await card("Fruit bowl", ["apple", "banana"]);
    await changeMine({ add: [fruit] });
    const oatmeal = (await getPrepState(WEEK)).templates.find((entry) => entry.name === "Baked oatmeal")!;
    await addItems([stock("rolled oats", 2000), stock("milk", 3000), stock("eggs", 1000), stock("banana", 2000), stock("maple syrup", 500), stock("baking powder", 200), stock("cinnamon", 200), stock("salt", 500)], "manual");
    const planned = await planBatch(WEEK, oatmeal.id, 1, WEEK);
    await makeBatch(WEEK, planned.batches.find((entry) => entry.status === "planned")!.id, { storage: "fridge", today: WEEK });
    const useBy = (await listPantry()).find((item) => item.madeFrom)!.useBy!;
    for (let day = 0; day < 5; day++) {
      let state = await generatePlan(WEEK, undefined, { today: WEEK });
      state = await updateMeal(at(state, day, "breakfast").id, { locked: true });
      const lockedTitle = at(state, day, "breakfast").title;
      resetCallCounters();
      state = await replanWeek(WEEK, undefined, WEEK);
      expect(ai(), `lock ${day}: asked ${JSON.stringify(planPrompts().map(slotsAsked))}`).toBe(0);
      expect(at(state, day, "breakfast").title).toBe(lockedTitle);
      const list = mornings(state);
      const sequence = list.map((meal) => `${meal.date} ${meal.title}${meal.locked ? "*" : ""}`).join(" > ");
      const window = list.filter((meal) => meal.date <= useBy).map((meal) => meal.title);
      expect(consecutiveRepeats(window), `lock ${day}: ${sequence}`).toEqual([]);
      for (const meal of list) if (meal.source === "prep") expect(meal.date <= useBy, sequence).toBe(true);
      // Undo this round's lock so the next round starts from one locked morning only.
      await updateMeal(at(state, day, "breakfast").id, { locked: false });
    }
  });
});

describe("round 2: the fix's exhaustive rotation search stays fast and correct with many options", () => {
  it("12 My breakfasts, a locked morning: plan and re-plan each finish in under 5 s, only the pick call, no consecutive repeat", async () => {
    await household(["Ana"], ["Bo"]);
    await addDinners();
    const ids: number[] = [];
    for (let index = 0; index < 12; index++) ids.push(await card(`Mine ${index}`, [index % 2 ? "apple" : "banana", "oats"]));
    await changeMine({ add: ids });
    resetCallCounters();
    let started = Date.now();
    let state = await generatePlan(WEEK);
    expect(Date.now() - started).toBeLessThan(5000);
    pickCallOnly(state); // phase 11: was 0 calls
    resetCallCounters();
    mockAi.reset();
    expect(consecutiveRepeats(titles(state)), titles(state).join(" > ")).toEqual([]);
    state = await updateMeal(at(state, 3, "breakfast").id, { locked: true });
    started = Date.now();
    state = await replanWeek(WEEK);
    expect(Date.now() - started).toBeLessThan(5000);
    // Phase 11: at most the one pick call (0 when the same question is answered from the cache),
    // and still nothing written.
    expect(ai()).toBeLessThanOrEqual(1);
    expect(meals(state).filter((meal) => meal.source === "ai")).toEqual([]);
    expect(consecutiveRepeats(titles(state)), titles(state).join(" > ")).toEqual([]);
  });
});

describe("Done when: baked oatmeal batch", () => {
  it("fills several mornings, its inputs leave the pantry and the list once, each cook takes only portions, undo exact", async () => {
    const [ana, bo] = await household(["Ana"], ["Bo"]);
    void ana;
    void bo;
    await addDinners();
    const pear = await card("Pear toast", ["pear", "bread"]);
    await changeMine({ add: [pear] });
    const oatmeal = (await getPrepState(WEEK)).templates.find((entry) => entry.name === "Baked oatmeal")!;
    expect(oatmeal.breakfast).toBe(true);
    // Scaled x2: 12 portions.
    await addItems([stock("rolled oats", 2000), stock("milk", 3000), stock("eggs", 1000), stock("banana", 2000), stock("maple syrup", 500), stock("baking powder", 200), stock("cinnamon", 200), stock("salt", 500)], "manual");
    const planned = await planBatch(WEEK, oatmeal.id, 2, WEEK);
    const batchId = planned.batches.find((entry) => entry.status === "planned")!.id;
    const beforeMake = await snapshot();
    await makeBatch(WEEK, batchId, { storage: "fridge", today: WEEK });
    const afterMake = await snapshot();
    expect(afterMake).not.toBe(beforeMake);
    const prepped = (await listPantry()).find((item) => item.madeFrom)!;
    expect(prepped.grams).toBeGreaterThan(0);

    const state = await generatePlan(WEEK, undefined, { today: WEEK });
    // Planning takes nothing from the pantry, and puts none of the batch's inputs on the list.
    expect(await snapshot()).toBe(afterMake);
    for (const name of ["rolled oats", "milk", "maple syrup", "baking powder", "cinnamon"]) {
      expect(state.shopping.map((item) => item.name.toLowerCase())).not.toContain(name);
    }
    const fromPrep = mornings(state).filter((meal) => meal.source === "prep");
    expect(fromPrep.length).toBeGreaterThan(1);
    for (const meal of fromPrep) expect(meal.date <= (prepped.useBy ?? "9999-12-31")).toBe(true);
    // 2 eaters a morning: portions taken never exceed the batch.
    const portion = (prepped.grams ?? 0) / 12;
    expect(fromPrep.length * 2 * portion).toBeLessThanOrEqual((prepped.grams ?? 0) + 1);

    // Cook every prepped morning; each takes 2 portions of the batch and nothing else from the pantry.
    const raw = async () => (await snapshot()).split("\n").filter((line) => !line.startsWith(prepped.name)).join("\n");
    const rawBefore = await raw();
    const steps: string[] = [await snapshot()];
    for (const meal of fromPrep) {
      const before = (await listPantry()).find((item) => item.id === prepped.id)?.grams ?? 0;
      await cookMeal(meal.id);
      const after = (await listPantry()).find((item) => item.id === prepped.id)?.grams ?? 0;
      // One portion's weight is rounded to whole grams.
      expect(Math.abs(before - after - 2 * portion)).toBeLessThanOrEqual(2);
      expect(await raw()).toBe(rawBefore);
      steps.push(await snapshot());
    }
    // Undo in reverse: each step restores the snapshot exactly.
    for (let index = fromPrep.length - 1; index >= 0; index--) {
      await undoCook(fromPrep[index].id);
      expect(await snapshot()).toBe(steps[index]);
    }
  });

  it("a planned (not made) batch puts its inputs on the list once, not once per morning", async () => {
    await household(["Ana"]);
    await addDinners();
    // Breakfast cards without oats, so the only oats this week are the batch's.
    for (const [title, foods] of [["Fruit bowl", ["apple", "pear"]], ["Eggs and rye", ["eggs", "rye bread"]], ["Rice porridge", ["rice", "raisins"]]] as const)
      await card(title, [...foods]);
    const oatmeal = (await getPrepState(WEEK)).templates.find((entry) => entry.name === "Baked oatmeal")!;
    const oats = oatmeal.inputs.find((input) => /oat/i.test(input.name))!;
    await planBatch(WEEK, oatmeal.id, 1, WEEK);
    const state = await generatePlan(WEEK, undefined, { today: WEEK });
    pickCallOnly(state); // phase 11: was 0 calls
    const fromPrep = mornings(state).filter((meal) => meal.source === "prep");
    expect(fromPrep.length).toBeGreaterThan(1);
    const lines = state.shopping.filter((item) => /oat/i.test(item.name));
    expect(lines).toHaveLength(1);
    const grams = lines[0].unit === "g" ? lines[0].qty : lines[0].unit === "kg" ? lines[0].qty! * 1000 : null;
    if (grams !== null) expect(grams).toBeCloseTo(oats.grams!, 0);
    else expect(lines[0].qty).toBeCloseTo(oats.qty!, 1);
  });
});

describe("Done when: adversarial AI in breakfast slots (peanut, sesame, dairy, vegetarian)", () => {
  const SNEAKY: [string, string[]][] = [
    ["Pesto eggs", ["pesto", "eggs"]],
    ["Savory congee", ["rice", "fish sauce"]],
    ["Bloody breakfast hash", ["potatoes", "worcestershire sauce"]],
    ["Ghee roti", ["ghee", "flour"]],
    ["Tahini toast", ["tahini", "bread"]],
    ["Satay oats", ["satay sauce", "rolled oats"]],
    ["Halva bowl", ["halva", "yogurt"]],
    ["Bacon bits bagel", ["bacon bits", "bagel"]],
    ["Apple oats", ["rolled oats", "apple"]],
  ];
  const PATTERN: Record<string, RegExp> = {
    peanut: /peanut|satay/i,
    sesame: /sesame|tahini|halva/i,
    milk: /pesto|ghee|yogurt|milk|cheese|butter/i,
    vegetarian: /fish sauce|worcestershire|bacon/i,
  };

  it.each(Object.keys(PATTERN))("rule %s: no violating breakfast, alternate or swap, even across 2 swaps per morning and a re-plan", async (rule) => {
    const [ana, bo] = await household(["Ana"], ["Bo", rule]);
    void ana;
    let next = 0;
    mockAi.setResponse("plan-meals", (prompt: AiPrompt) => ({
      slots: slotsAsked(prompt).map(({ index }) => ({
        index,
        options: [0, 1, 2].map(() => {
          const [title, foods] = SNEAKY[next++ % SNEAKY.length];
          return {
            title,
            summary: "Breakfast.",
            cuisine: null,
            cook_minutes: 10,
            ingredients: foods.map((name) => ({ name, qty: 50, unit: "g", grams: 50, query: name })),
          };
        }),
      })),
    }));
    const check = async (label: string) => {
      const state = await getPlanState(WEEK);
      for (const meal of mornings(state)) if (meal.eaters.includes(bo)) expect(textOf(meal), `${label} ${meal.date}`).not.toMatch(PATTERN[rule]);
      for (const row of await (await getDb()).select().from(planMeals)) {
        if (row.slot !== "breakfast" || (row.attendees && !row.attendees.includes(bo))) continue;
        for (const dish of [row.idea, ...row.alternates]) if (dish) expect(textOf(dish), `${label} stored`).not.toMatch(PATTERN[rule]);
      }
    };
    await generatePlan(WEEK);
    await check("generate");
    for (let day = 0; day < 7; day++) {
      for (let n = 0; n < 2; n++) {
        const state = await getPlanState(WEEK);
        await swapMeal(at(state, day, "breakfast").id).catch((error: Error) => expect(error.message).toMatch(/safe|No /));
      }
    }
    await check("swaps");
    await replanWeek(WEEK);
    await check("replan");
  });

  it("a prepped breakfast renamed to hide sesame ('Morning squares' made with tahini) is never placed for a sesame eater", async () => {
    const [ana, bo] = await household(["Ana"], ["Bo", "sesame"]);
    await addDinners();
    const oatmeal = (await getPrepState(WEEK)).templates.find((entry) => entry.name === "Baked oatmeal")!;
    const { name, inputs, ...rest } = oatmeal as unknown as TemplateDraft & { id: number };
    void name;
    const draft = {
      ...(Object.fromEntries(
        Object.entries(rest).filter(([key]) =>
          ["kind", "method", "mainInput", "yieldGrams", "minutes", "readyDays", "fridgeDays", "freezerDays", "note", "breakfast", "portions"].includes(key),
        ),
      ) as Omit<TemplateDraft, "name" | "inputs">),
      name: "Morning squares",
      inputs: [...inputs, { name: "tahini", qty: 60, unit: "g", grams: 60 }],
    } as TemplateDraft;
    await updateTemplate(WEEK, oatmeal.id, draft);
    await addItems([stock("rolled oats", 2000), stock("milk", 3000), stock("eggs", 1000), stock("banana", 2000), stock("maple syrup", 500), stock("baking powder", 200), stock("cinnamon", 200), stock("salt", 500), stock("tahini", 500)], "manual");
    const planned = await planBatch(WEEK, oatmeal.id, 1, WEEK);
    await makeBatch(WEEK, planned.batches.find((entry) => entry.status === "planned")!.id, { storage: "fridge", today: WEEK });
    let state = await generatePlan(WEEK, undefined, { today: WEEK });
    for (const meal of mornings(state)) expect(meal.source === "prep" && meal.eaters.includes(bo), meal.date).toBe(false);
    // Swaps on every morning never bring it in for Bo.
    for (let day = 0; day < 7; day++) state = await swapMeal(at(state, day, "breakfast").id).catch(() => state);
    for (const meal of mornings(await getPlanState(WEEK))) {
      if (meal.eaters.includes(bo)) expect(meal.source === "prep" || /squares/i.test(meal.title ?? ""), meal.date).toBe(false);
    }
    // Setting it via a morning's attendees: Ana only is fine.
    state = await updateMeal(at(state, 1, "breakfast").id, { attendees: [ana] });
    state = await replanWeek(WEEK, undefined, WEEK);
    for (const meal of mornings(state)) if (meal.source === "prep") expect(meal.eaters).toEqual([ana]);
  });
});

describe("Done when: randomized rotation and rules", () => {
  // A small seeded generator so failures can be replayed.
  const rng = (seed: number) => () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const POOL: [string, string[]][] = [
    ["R Oats", ["rolled oats", "banana"]],
    ["R Eggs", ["eggs", "spinach"]],
    ["R PB toast", ["peanut butter", "bread"]],
    ["R Tahini toast", ["tahini", "bread"]],
    ["R Yogurt", ["greek yogurt", "blueberries"]],
    ["R Sausage", ["pork sausage", "potatoes"]],
    ["R Fruit", ["apple", "pear"]],
    ["R Ghee roti", ["ghee", "flour"]],
  ];
  const RULES = ["peanut", "sesame", "milk", "vegetarian"];
  const BAD: Record<string, RegExp> = { peanut: /peanut/i, sesame: /tahini/i, milk: /yogurt|ghee/i, vegetarian: /sausage/i };

  it("40 random plans: no breakfast repeats on consecutive mornings while 2+ safe options exist; no violation", async () => {
    const repeats: string[] = [];
    for (let seed = 1; seed <= 40; seed++) {
      const random = rng(seed);
      await wipe();
      mockAi.reset();
      const members: [string, string?][] = [["Ana", random() < 0.5 ? RULES[Math.floor(random() * 4)] : undefined], ["Bo", RULES[Math.floor(random() * 4)]]];
      const ids = await household(...members);
      const ruleOf = new Map(ids.map((id, index) => [id, members[index][1]]));
      const cards: number[] = [];
      for (const [title, foods] of POOL) if (random() < 0.6) cards.push(await card(title, foods));
      const mine = cards.filter(() => random() < 0.5);
      if (mine.length) await changeMine({ add: mine });
      let state = await generatePlan(WEEK);
      // Random edits: someone off a morning, a lock, then a re-plan.
      const day = Math.floor(random() * 7);
      if (random() < 0.5) state = await updateMeal(at(state, day, "breakfast").id, { attendees: [ids[0]] });
      if (random() < 0.5) state = await updateMeal(at(state, (day + 3) % 7, "breakfast").id, { locked: true });
      if (random() < 0.5) state = await replanWeek(WEEK);
      const list = mornings(state);
      for (const meal of list) {
        for (const eater of meal.eaters) {
          const rule = ruleOf.get(eater);
          if (rule) expect(textOf(meal), `seed ${seed} ${meal.date} ${rule}`).not.toMatch(BAD[rule]);
        }
      }
      // Options safe for everyone in the household.
      const safeEverywhere = POOL.filter(([title]) => list.some((meal) => meal.title === title) || true).filter(
        ([, foods]) => ids.every((id) => !ruleOf.get(id) || !BAD[ruleOf.get(id)!].test(foods.join(" "))),
      );
      const usedTitles = new Set(list.map((meal) => meal.title));
      const options = [...usedTitles].length;
      if (options >= 2 || safeEverywhere.length >= 2) {
        const detail = list.map((m) => `${m.title}[${m.eaters.join(",")}${m.locked ? " locked" : ""}]`).join(" > ");
        if (consecutiveRepeats(list.map((meal) => meal.title)).length)
          repeats.push(`seed ${seed} rules ${JSON.stringify(members)} mine ${mine.length}/${cards.length}: ${detail}`);
      }
    }
    expect(repeats).toEqual([]);
  }, 300_000);
});

describe("Done when: swap, lock, re-plan on a breakfast", () => {
  it.each([0, 1, 2, 3, 4, 5, 6])(
    "2 My breakfasts, lock day %i's breakfast, re-plan: the rotation works around it (no consecutive repeat)",
    async (day) => {
      await household(["Ana"]);
      const a = await card("Apple plate", ["apple"]);
      const b = await card("Banana plate", ["banana"]);
      await changeMine({ add: [a, b] });
      let state = await generatePlan(WEEK);
      expect(consecutiveRepeats(titles(state))).toEqual([]);
      const locked = at(state, day, "breakfast").title;
      state = await updateMeal(at(state, day, "breakfast").id, { locked: true });
      state = await replanWeek(WEEK);
      expect(at(state, day, "breakfast").title).toBe(locked);
      expect(consecutiveRepeats(titles(state)), titles(state).join(" > ")).toEqual([]);
    },
  );

  it("first two swaps after an AI fill make 0 calls and change only that morning; lock blocks swap and survives re-plan", async () => {
    await household(["Ana"]);
    let state = await generatePlan(WEEK);
    resetCallCounters();
    const before = titles(state);
    await card("New morning porridge", ["oats"]);
    await card("New morning fruit", ["apples"]);
    const one = await swapMeal(at(state, 3, "breakfast").id);
    const two = await swapMeal(at(one, 3, "breakfast").id);
    expect(ai()).toBe(0);
    expect(at(one, 3, "breakfast").title).not.toBe(before[3]);
    expect(at(two, 3, "breakfast").title).not.toBe(at(one, 3, "breakfast").title);
    expect(titles(two).filter((title, day) => day !== 3 && title !== before[day])).toEqual([]);
    // Lunches and dinners untouched by breakfast swaps.
    const others = (s: PlanState) => meals(s).filter((meal) => meal.slot !== "breakfast").map((meal) => `${meal.id}:${meal.title}:${meal.servings}`);
    expect(others(two)).toEqual(others(state));
    state = await updateMeal(at(two, 3, "breakfast").id, { locked: true });
    await expect(swapMeal(at(state, 3, "breakfast").id)).rejects.toThrow(/Unlock/);
    const lockedTitle = at(state, 3, "breakfast").title;
    state = await replanWeek(WEEK);
    expect(at(state, 3, "breakfast").title).toBe(lockedTitle);
    expect(consecutiveRepeats(titles(state))).toEqual([]);
    expect(ai()).toBeLessThanOrEqual(2);
  });

  it("guests and attendees on a breakfast change its servings and the shopping list, not any dinner", async () => {
    const [ana, bo] = await household(["Ana"], ["Bo"]);
    void bo;
    await addDinners();
    const a = await card("Oats and pear", ["rolled oats", "pear"]);
    const b = await card("Eggs and rye", ["eggs", "rye bread"]);
    await changeMine({ add: [a, b] });
    let state = await generatePlan(WEEK);
    const dinners = meals(state).filter((meal) => meal.slot === "dinner").map((meal) => meal.servings);
    const target = at(state, 2, "breakfast");
    expect(target.servings).toBe(2);
    const qty = (s: PlanState, name: string) => s.shopping.filter((item) => item.name.toLowerCase().includes(name)).reduce((sum, item) => sum + (item.qty ?? 0), 0);
    const food = target.title === "Oats and pear" ? "pear" : "rye";
    const before = qty(state, food);
    // Review item 7: pears are counted (178 g each when the recipe gives no count), rye bread is weighed.
    const pearGrams = (s: PlanState) => meals(s).filter((meal) => meal.title === "Oats and pear" && meal.status === "planned").reduce((sum, meal) => sum + meal.servings * 100, 0);
    const pearsBefore = pearGrams(state);
    state = await updateMeal(target.id, { guests: 2 });
    expect(at(state, 2, "breakfast").servings).toBe(4);
    if (food === "pear") {
      expect(pearGrams(state)).toBe(pearsBefore + 200);
      expect(state.shopping.find((item) => item.name.toLowerCase().includes("pear"))?.unit).toBe("item");
      expect(qty(state, food)).toBe(Math.ceil(pearGrams(state) / 178));
    } else expect(qty(state, food)).toBeCloseTo(before + 200, 0);
    state = await updateMeal(target.id, { attendees: [ana], guests: 0 });
    expect(at(state, 2, "breakfast").servings).toBe(1);
    expect(meals(state).filter((meal) => meal.slot === "dinner").map((meal) => meal.servings)).toEqual(dinners);
  });
});

describe("Done when: cooking a breakfast, Who ate and the diary", () => {
  it("cooking leaves the expected pantry, logs one serving per eater, servings edit updates totals, skip deducts nothing, undo is exact", async () => {
    const [ana, bo] = await household(["Ana"], ["Bo"]);
    await addDinners();
    const a = await card("Oats and pear", ["rolled oats", "pear"]);
    const b = await card("Eggs and rye", ["eggs", "rye bread"]);
    await changeMine({ add: [a, b] });
    await addItems([stock("rolled oats", 1000), stock("pear", 1000), stock("eggs", 1000), stock("rye bread", 1000)], "manual");
    const state = await generatePlan(WEEK);
    const monday = at(state, 0, "breakfast");
    const [first, second] = monday.title === "Oats and pear" ? ["rolled oats", "pear"] : ["eggs", "rye bread"];
    const before = await snapshot();
    const cooked = await cookMeal(monday.id);
    const pantry = await listPantry();
    expect(pantry.find((item) => item.name === first)!.qty).toBe(800);
    expect(pantry.find((item) => item.name === second)!.qty).toBe(800);
    expect(at(cooked, 0, "breakfast").ate.map((entry) => entry.personId).sort()).toEqual([ana, bo].sort());
    const diary = await getDiary(WEEK, ana);
    expect(diary.entries.map((entry) => entry.title)).toContain(monday.title);
    expect(diary.entries.find((entry) => entry.title === monday.title)!.slot).toBe("breakfast");
    expect(diary.day.totals.kcal).toBeGreaterThan(0);
    // Skip a different morning: no deduction.
    const tue = at(state, 1, "breakfast");
    const beforeSkip = await snapshot();
    await updateMeal(tue.id, { status: "skipped" });
    expect(await snapshot()).toBe(beforeSkip);
    await undoCook(monday.id);
    expect(await snapshot()).toBe(before);
    expect((await getDiary(WEEK, ana)).entries).toEqual([]);
  });
});

describe("Done when: leftover lunches and dinner servings come out the same as before phase 10", () => {
  // The golden file was written by the same scenario on phase-9 code (commit 5ac0dfe).
  it("lunch and dinner rows equal the phase-9 golden output across 8 states and 2 weeks", async () => {
    const golden = JSON.parse(readFileSync(path.join(__dirname, "phase10-servings.golden.json"), "utf8")) as string[][];
    const db = await getDb();
    for (const n of ["Ana", "Bo", "Cy"]) await addPerson(n);
    const [ana, bo, cy] = await listPeople();
    // The golden run had person ids 1, 2, 3 (a fresh database).
    const position = new Map([ana, bo, cy].map((person, index) => [person.id, index + 1]));
    const rows = (s: PlanState) =>
      s.days.flatMap((d) =>
        d.meals
          .filter((m) => m.slot !== "breakfast")
          .map((m) =>
            [m.date, m.slot, m.kind, m.title, m.servings, m.leftoverFrom, m.eaters.map((id) => position.get(id)).sort(), m.guests, m.source].join("|"),
          ),
      );
    await addRules(bo.id, "peanut, shellfish", "allergy");
    await addRules(cy.id, "vegetarian", "diet");
    const dishes: [string, string, string][] = [
      ["Bean tacos", "black beans", "Mexican"], ["Lentil dal", "lentils", "Indian"], ["Chickpea salad", "chickpeas", "Greek"],
      ["Tofu stir fry", "firm tofu", "Chinese"], ["Mushroom risotto", "mushrooms", "Italian"], ["Egg fried rice", "eggs", "Korean"],
      ["Halloumi bowl", "halloumi", "Cypriot"], ["Paneer curry", "paneer", "Indian2"], ["Shrimp tacos", "shrimp", "Mexican2"],
    ];
    for (const [title, food, cuisine] of dishes)
      await db.insert(libraryCards).values({
        title, summary: "", sourceUrl: `https://v.example.com/${title.replace(/ /g, "-")}`, sourceType: "blog",
        ingredients: [{ name: food, qty: 150, unit: "g", grams: 150, query: food }, { name: "onions", qty: 50, unit: "g", grams: 50, query: "onions" }],
        tags: [], cuisine, cookMinutes: 25, mealTypes: ["dinner"], sourceLines: [], partial: false,
      });
    const out: string[][] = [];
    let s = await generatePlan("2027-03-01");
    out.push(rows(s));
    const at2 = (d: number, slot: string) => s.days[d].meals.find((m) => m.slot === slot)!;
    s = await updateMeal(at2(2, "lunch").id, { attendees: [ana.id, cy.id], guests: 1 });
    out.push(rows(s));
    s = await updateMeal(at2(3, "lunch").id, { kind: "idea" });
    out.push(rows(s));
    s = await updateMeal(at2(4, "dinner").id, { attendees: [ana.id], guests: 3 });
    out.push(rows(s));
    s = await updateMeal(at2(5, "lunch").id, { status: "skipped" });
    out.push(rows(s));
    s = await updateMeal(at2(3, "lunch").id, { kind: "leftover" });
    out.push(rows(s));
    const w2 = await generatePlan("2027-03-08");
    out.push(rows(w2));
    s = await updateMeal(w2.days[0].meals.find((m) => m.slot === "lunch")!.id, { attendees: [bo.id] });
    out.push(rows(s));
    // Phase 11: a lunch of its own is a prep bowl, a quick library recipe (tagged lunch, or 20 minutes
    // or less) or an AI-written lunch. These cards are 25-minute dinners, so Thursday's lunch switched
    // to its own meal is now AI-written instead of the "Bean tacos" dinner card. Only its title and
    // source change; date, slot, kind, servings, eaters and guests (and every dinner) stay as golden.
    const PHASE11 = ["2027-03-04|lunch|idea|Bean tacos|3||1,2,3|0|library", "2027-03-04|lunch|idea|Black bean rice bowl|3||1,2,3|0|ai"];
    const expected = golden.map((state) => state.map((line) => (line === PHASE11[0] ? PHASE11[1] : line)));
    expect(golden.flat().filter((line) => line === PHASE11[0])).toHaveLength(3);
    // Taste learning: a new week holds back dinners had lately, so which recipe lands on which day
    // of the second week is no longer as golden. Titles there are left out of the comparison; date,
    // slot, kind, servings, eaters, guests and source are still compared, as is Monday's lunch,
    // which is the first week's Sunday dinner.
    const SECOND = "2027-03-08";
    const untitled = (state: string[]) =>
      state.map((line) => {
        const fields = line.split("|");
        const [date, slot] = fields;
        if (date > SECOND || (date === SECOND && slot === "dinner")) fields[3] = "*";
        return fields.join("|");
      });
    expect(out.map(untitled)).toEqual(expected.map(untitled));
  });
});

describe("invariant 6: no instructions stored after phase 10", () => {
  it("no stored breakfast card, plan row or prep holds step-like text", async () => {
    await household(["Ana"]);
    const { drafts } = await readTyped("oatmeal with banana\neggs and toast");
    await saveTyped(draftsOf(drafts), true);
    await generatePlan(WEEK);
    const db = await getDb();
    const dump = JSON.stringify([
      await db.select().from(libraryCards),
      await db.select().from(planMeals),
      await db.select().from(prepRecipes),
    ]);
    expect(dump).not.toMatch(/\b(preheat|bake (for|at|until)|stir (in|until)|simmer for|whisk (in|until)|step \d)/i);
  });
});
