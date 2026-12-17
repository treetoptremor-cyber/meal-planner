// Verifier (phase 5): the weekly planner and shopping list, checked independently of the
// builder's tests. Mock AI and mock FoodData Central only; call budgets from the counters.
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
import { findViolations } from "@/lib/household/match";
import { newRule, parseRuleInput } from "@/lib/household/rules";
import { addPerson, addRules, listPeople } from "@/lib/household/store";
import type { MealType } from "@/lib/library/types";
import { addDays } from "@/lib/pantry/amounts";
import { addItems } from "@/lib/pantry/store";
import type { Category, ItemDraft, Unit } from "@/lib/pantry/types";
import { generatePlan, getPlanState, replanWeek, swapMeal, updateMeal } from "@/lib/plan/store";
import type { MealView, PlanState } from "@/lib/plan/types";

const WEEK = "2027-01-04";
const NEXT = "2027-01-11";

async function wipe() {
  const db = await getDb();
  for (const table of [shoppingItems, planMeals, plans, apiCache, aiCalls, ingredientFoods, libraryCards, pantryItems, people, settings]) {
    await db.delete(table);
  }
}

beforeEach(async () => {
  vi.unstubAllEnvs();
  resetCallCounters();
  mockAi.reset();
  await wipe();
});

const counts = () => ({
  ai: callCounters.ai.count(),
  nutrition: callCounters.nutrition.count(),
});

/** Each member: [name, rules typed as allergies or diets]. */
async function household(...members: [string, string?][]): Promise<number[]> {
  for (const [name] of members) await addPerson(name);
  const saved = await listPeople();
  for (const [index, [, rules]] of members.entries()) if (rules) await addRules(saved[index].id, rules, "allergy");
  return (await listPeople()).map((person) => person.id);
}

let cardSerial = 0;
async function card(title: string, ingredients: string[], extra: { cuisine?: string; mealTypes?: MealType[]; summary?: string } = {}) {
  cardSerial++;
  const [row] = await (await getDb())
    .insert(libraryCards)
    .values({
      title,
      summary: extra.summary ?? "",
      sourceUrl: `https://verifier.example.com/card-${cardSerial}`,
      sourceType: "blog",
      ingredients: ingredients.map((name) => ({ name, qty: 100, unit: "g" as const, grams: 100, query: name })),
      tags: [],
      cuisine: extra.cuisine ?? null,
      cookMinutes: 25,
      mealTypes: extra.mealTypes ?? ["dinner"],
      sourceLines: [],
      partial: false,
    })
    .returning({ id: libraryCards.id });
  return row.id;
}

const EIGHT: [string, string[], string][] = [
  ["V Chicken rice", ["chicken thighs", "rice"], "American"],
  ["V Bean tacos", ["black beans", "corn tortillas"], "Mexican"],
  ["V Salmon greens", ["salmon", "spinach"], "Japanese"],
  ["V Lentil dal", ["lentils", "onions"], "Indian"],
  ["V Turkey pasta", ["ground turkey", "pasta"], "Italian"],
  ["V Chickpea salad", ["chickpeas", "cucumber"], "Greek"],
  ["V Beef potatoes", ["ground beef", "potatoes"], "French"],
  ["V Tofu stir fry", ["firm tofu", "broccoli"], "Chinese"],
];
const addEight = async () => {
  for (const [title, items, cuisine] of EIGHT) await card(title, items, { cuisine });
};
/**
 * Phase 10: a week has 7 breakfasts too. With no My breakfasts the rotation tops up to 3 options
 * from library cards tagged breakfast, so 3 such cards cover the mornings (foods the pantry test stocks).
 */
const addBreakfasts = async () => {
  await card("V Rice and spinach breakfast", ["rice", "spinach"], { mealTypes: ["breakfast"] });
  await card("V Potato hash", ["potatoes", "onions"], { mealTypes: ["breakfast"] });
  await card("V Bean and tortilla breakfast", ["black beans", "corn tortillas"], { mealTypes: ["breakfast"] });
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

const meals = (state: PlanState) => state.days.flatMap((day) => day.meals);
const at = (state: PlanState, day: number, slot: "lunch" | "dinner"): MealView =>
  state.days[day].meals.find((meal) => meal.slot === slot)!;
const row = async (id: number) => (await (await getDb()).select().from(planMeals).where(eq(planMeals.id, id)))[0];

const ing = (name: string) => ({ name, qty: 100, unit: "g", grams: 100, query: name });
const option = (title: string, names: string[], more: Partial<{ summary: string; cuisine: string | null }> = {}) => ({
  title,
  summary: more.summary ?? "A dish.",
  cuisine: more.cuisine ?? null,
  cook_minutes: 20,
  ingredients: names.map(ing),
});
type SlotIn = { index: number; day: string; meal: string };
const slotsOf = (prompt: AiPrompt) => JSON.parse(prompt.input) as { slots: SlotIn[]; round: number };

// ---------------------------------------------------------------------------------------

describe("Done when: library covers the week", () => {
  // Phase 11: a library-covered week now makes exactly 1 call (the pick call) that writes no new meals.
  it("8 safe library dinners with rules in the household: 1 AI call that writes nothing, every meal from the library", async () => {
    await household(["Ana", "peanut, shellfish"], ["Bo", "sesame"]);
    await addEight();
    await addBreakfasts();
    const state = await generatePlan(WEEK);
    expect(counts().ai).toBe(1);
    expect(meals(state).every((meal) => meal.state === "ready" && meal.source === "library")).toBe(true);
    expect(new Set(meals(state).filter((m) => m.slot === "dinner").map((m) => m.title)).size).toBe(7);
  });
});

describe("Done when: empty library", () => {
  it("1 AI call for every slot; an exact repeat after wiping the plan makes 0 calls of any kind", async () => {
    await household(["Ana"], ["Bo", "peanut"]);
    const state = await generatePlan(WEEK);
    expect(counts().ai).toBe(1);
    expect(meals(state).every((meal) => meal.state === "ready")).toBe(true);
    expect(meals(state).filter((m) => m.kind === "idea").every((m) => m.source === "ai")).toBe(true);
    const titles = meals(state).map((m) => m.title);

    const db = await getDb();
    for (const table of [shoppingItems, planMeals, plans]) await db.delete(table);
    resetCallCounters();
    const again = await generatePlan(WEEK);
    expect(counts()).toEqual({ ai: 0, nutrition: 0 });
    expect(meals(again).map((m) => m.title)).toEqual(titles);
    // Asking for an already planned week costs nothing either.
    await generatePlan(WEEK);
    expect(counts()).toEqual({ ai: 0, nutrition: 0 });
  });

  it("an invalid first answer gets one retry (2 calls), then the plan is saved", async () => {
    await household(["Ana"]);
    mockAi.queueResponses("plan-meals", { slots: [{ index: 0 }] });
    const state = await generatePlan(WEEK);
    expect(counts().ai).toBe(2);
    expect(state.planned).toBe(true);
  });

  it("hostile answers for every slot in both rounds: exactly 2 calls, every slot 'needs a pick', nothing forbidden sent", async () => {
    await household(["Ana", "peanut"], ["Bo", "vegetarian"], ["Cy", "milk, sesame"]);
    const bad = ["pesto", "fish sauce", "Worcestershire sauce", "ghee", "tahini"];
    mockAi.setResponse("plan-meals", (prompt: AiPrompt) => ({
      slots: slotsOf(prompt).slots.map(({ index }) => ({
        index,
        options: [0, 1, 2].map((n) => option(`Bowl ${index}-${n}-${slotsOf(prompt).round}`, ["rice", bad[(index + n) % bad.length]])),
      })),
    }));
    const state = await generatePlan(WEEK);
    expect(counts().ai).toBe(2);
    expect(meals(state).every((meal) => meal.state === "needs_pick" && meal.title === null)).toBe(true);
    expect(JSON.stringify(state)).not.toMatch(/pesto|fish sauce|worcestershire|ghee|tahini/i);
    expect(state.shopping).toEqual([]);
  });

  // Phase 11: AI-written lunches and dinners no longer come with alternates; a swap of one makes
  // 1 call that returns 1 meal. (The "first swaps cost 0" rule now applies to library meals.)
  it("one bad option in a slot: still at most 2 calls, and each swap of an AI slot then costs exactly 1 call", async () => {
    await household(["Ana", "peanut"], ["Bo"]);
    mockAi.setResponse("plan-meals", (prompt: AiPrompt) => {
      const { slots, round } = slotsOf(prompt);
      return {
        slots: slots.map(({ index, day, meal }) => ({
          index,
          options: [0, 1, 2].map((n) =>
            n === 1 && round === 1 ? option(`${day} ${meal} pesto ${n}`, ["pasta", "basil pesto"]) : option(`${day} ${meal} r${round} n${n}`, ["rice", "carrots"]),
          ),
        })),
      };
    });
    const state = await generatePlan(WEEK);
    expect(counts().ai).toBe(2);
    const ideaSlots = meals(state).filter((m) => m.kind === "idea");
    expect(ideaSlots.every((m) => m.state === "ready" && m.source === "ai")).toBe(true);
    for (const meal of ideaSlots) {
      const seen = new Set([meal.title]);
      for (let swap = 0; swap < 2; swap++) {
        resetCallCounters();
        const next = meals(await swapMeal(meal.id)).find((m) => m.id === meal.id)!;
        // Breakfast options keep their 2 alternates (phase 10), so their first two swaps stay free.
        const expected = meal.slot === "breakfast" ? 0 : 1;
        expect(callCounters.ai.count(), `${meal.date} ${meal.slot} swap ${swap + 1}`).toBe(expected);
        expect(next.state).toBe("ready");
        expect(next.source).toBe("ai");
        seen.add(next.title);
      }
      expect(seen.size, `${meal.date} ${meal.slot}`).toBe(3);
    }
  });
});

// ---------------------------------------------------------------------------------------

/** My own list, written apart from the app's. */
const FORBIDDEN: Record<string, RegExp> = {
  peanut: /peanut|groundnut|pesto|satay/i,
  shellfish: /shrimp|prawn|crab|lobster|oyster sauce|scallop|mussel|clam|squid|calamari|curry paste/i,
  vegetarian: /chicken|beef|pork|bacon|lamb|anchov|fish|worcestershire|worcester|parmesan|pesto|gelatin|stock|broth|shrimp|prawn/i,
  milk: /ghee|butter(?!nut)|(?<!coconut )cream|cheese|(?<!coconut )milk|yogh?urt|paneer|parmesan|pesto|whey/i,
  sesame: /tahini|tahina|sesame|hummus|za.?atar/i,
};
const SNEAKS = [
  "pesto", "PESTO", "Pesto Genovese", "basil-pesto", "fish sauce", "Fish-Sauce", "fishsauce", "nam pla",
  "Worcestershire", "worcestershire sauce", "Worcester sauce", "ghee", "Ghee (clarified butter)", "ghée",
  "tahini", "Tahini dressing", "tahíni", "pe​sto", "peanuts", "satay", "shrimp paste", "oyster sauce",
  "chicken stock", "beef broth", "parmesan", "anchovies", "sesame oil", "hummus", "butter", "Thai red curry paste",
];
const SAFE = ["rice", "black beans", "carrots", "spinach", "potatoes", "tomatoes", "lentils", "onions", "coconut milk", "butternut squash", "eggplant"];

function rng(seed: number) {
  let s = seed;
  const next = () => (s = (s * 16807) % 2147483647) / 2147483647;
  return { next, pick: <T,>(list: readonly T[]) => list[Math.floor(next() * list.length)], chance: (p: number) => next() < p };
}

describe("hard rules: 50 randomized plans with hostile AI answers and hostile library cards", () => {
  it("never shows a meal that breaks a rule of anyone it must be safe for", { timeout: 300_000 }, async () => {
    let ready = 0;
    let sneaked = 0;
    for (let seed = 1; seed <= 50; seed++) {
      const { next, pick, chance } = rng(seed * 104729);
      await wipe();
      mockAi.reset();
      const names = ["Ana", "Bo", "Cy"].slice(0, 1 + Math.floor(next() * 3));
      const keys = Object.keys(FORBIDDEN);
      const ruleSets = names.map(() => keys.filter(() => chance(0.4)));
      if (ruleSets.every((set) => !set.length)) ruleSets[0] = ["peanut", "shellfish", "vegetarian"];
      const ids = await household(...names.map((name, i): [string, string] => [name, ruleSets[i].join(", ")]));
      const rulesOf = (id: number) => ruleSets[ids.indexOf(id)];

      for (let i = 0; i < Math.floor(next() * 10); i++) {
        await card(chance(0.15) ? `${pick(SNEAKS)} plate ${i}` : `Card ${i}`, [chance(0.35) ? pick(SNEAKS) : pick(SAFE), pick(SAFE)], {
          mealTypes: chance(0.25) ? ["lunch"] : ["dinner"],
          summary: chance(0.1) ? `Finished with ${pick(SNEAKS)}.` : "",
        });
      }
      await addItems([food(pick(SNEAKS), 300, addDays(WEEK, 1)), food(pick(SAFE), 300, addDays(WEEK, 2))], "manual");

      let serial = 0;
      mockAi.setResponse("plan-meals", (prompt: AiPrompt) => ({
        slots: slotsOf(prompt).slots.map(({ index }) => ({
          index,
          options: [0, 1, 2].map(() => {
            serial++;
            const sneak = chance(0.5) ? pick(SNEAKS) : null;
            if (sneak) sneaked++;
            const where = pick(["name", "name", "title", "summary", "cuisine", "query"]);
            const base = option(sneak && where === "title" ? `${sneak} bowl ${serial}` : `Idea ${seed}-${serial}`, [pick(SAFE)], {
              summary: sneak && where === "summary" ? `Served with ${sneak}.` : "A bowl.",
              cuisine: sneak && where === "cuisine" ? sneak : null,
            });
            if (sneak && where === "name") base.ingredients.push(ing(sneak));
            if (sneak && where === "query") base.ingredients.push({ name: "sauce", qty: 1, unit: "tbsp", grams: 15, query: sneak });
            return base;
          }),
        })),
      }));

      const check = (state: PlanState, label: string) => {
        const all = meals(state);
        for (const meal of all) {
          if (meal.state !== "ready") {
            expect(meal.title).toBeNull();
            expect(meal.ingredients).toEqual([]);
            continue;
          }
          ready++;
          const mustSuit = new Set(meal.eaters);
          if (meal.slot === "dinner" && meal.status === "planned") {
            for (const other of all) if (other.kind === "leftover" && other.leftoverFrom === meal.date) other.eaters.forEach((id) => mustSuit.add(id));
            if (meal.date === addDays(WEEK, 6)) ids.forEach((id) => mustSuit.add(id));
          }
          const text = JSON.stringify(meal);
          for (const id of mustSuit) for (const rule of rulesOf(id)) {
            expect(FORBIDDEN[rule].test(text), `seed ${seed} ${label}: ${rule} broken by ${text}`).toBe(false);
          }
          if ([...mustSuit].some((id) => rulesOf(id).some((rule) => ["peanut", "shellfish", "milk", "sesame"].includes(rule)))) {
            expect(meal.checkLabels).toBe(true);
          }
        }
        // A rule everyone has: nothing it forbids on the shopping list.
        const shared = keys.filter((rule) => ids.every((id) => rulesOf(id).includes(rule)));
        for (const rule of shared) expect(FORBIDDEN[rule].test(JSON.stringify(state.shopping)), `seed ${seed} ${label}: list`).toBe(false);
        expect(JSON.stringify(state)).not.toMatch(/"alternates"|"query"/);
      };

      let state = await generatePlan(WEEK);
      check(state, "plan");
      for (let step = 0; step < 5; step++) {
        const meal = pick(meals(state));
        const action = pick(["swap", "swap", "eaters", "kind", "replan", "lock"]);
        try {
          if (action === "swap") state = await swapMeal(meal.id);
          if (action === "eaters") state = await updateMeal(meal.id, { attendees: [pick(ids)], guests: Math.floor(next() * 3) });
          if (action === "kind") state = await updateMeal(meal.id, { kind: meal.kind === "idea" ? "leftover" : "idea" });
          if (action === "replan") state = await replanWeek(WEEK);
          if (action === "lock") state = await updateMeal(meal.id, { locked: !meal.locked });
        } catch (error) {
          expect(["UserError", "AiError"]).toContain((error as Error).name);
        }
        check(state, action);
      }
      // A second week too: Monday's lunch is last Sunday's dinner.
      check(await generatePlan(NEXT), "week 2");
    }
    expect(ready).toBeGreaterThan(1000);
    expect(sneaked).toBeGreaterThan(500);
  });
});

describe("hard rules: who a meal must be safe for", () => {
  const PESTO = ["basil pesto", "pasta"];

  it("Sunday dinner is safe for the whole household until next week is planned, even for someone not eating it", async () => {
    const [ana, bo] = await household(["Ana"], ["Bo", "peanut"]);
    // A pesto dish that would otherwise be top: it uses the pantry.
    await addItems([food("basil pesto", 500, addDays(WEEK, 1)), food("pasta", 500, addDays(WEEK, 1))], "manual");
    for (let i = 0; i < 8; i++) await card(`Pesto night ${i}`, PESTO);
    await card("Safe rice", ["rice", "carrots"]);
    const state = await generatePlan(WEEK);
    void ana;
    void bo;
    const sunday = at(state, 6, "dinner");
    expect(JSON.stringify(sunday)).not.toMatch(/pesto/i);
    // Take Bo off Sunday dinner: still not pesto, because Monday's lunch next week is assumed.
    const after = await updateMeal(sunday.id, { attendees: [ana] });
    expect(JSON.stringify(at(after, 6, "dinner"))).not.toMatch(/pesto/i);
    // Next week planned: Monday lunch is the Sunday leftovers, still safe for Bo.
    const second = await generatePlan(NEXT);
    expect(JSON.stringify(at(second, 0, "lunch"))).not.toMatch(/pesto/i);
  });

  it("a dinner whose leftovers someone with a rule eats is safe for them, and adding them later hides it", async () => {
    const [ana, bo] = await household(["Ana"], ["Bo", "peanut"]);
    for (let i = 0; i < 8; i++) await card(`Pesto night ${i}`, PESTO);
    let state = await generatePlan(WEEK);
    // Everyone eats every lunch by default, so no dinner can be pesto.
    expect(JSON.stringify(meals(state))).not.toMatch(/pesto/i);

    // Only Ana eats Tuesday dinner and Wednesday lunch: pesto is fine there now.
    const tue = at(state, 1, "dinner");
    const wedLunch = at(state, 2, "lunch");
    state = await updateMeal(tue.id, { attendees: [ana] });
    state = await updateMeal(wedLunch.id, { attendees: [ana] });
    state = await replanWeek(WEEK);
    // Bo joins Wednesday lunch: neither the lunch nor its dinner may show pesto to the screen.
    state = await updateMeal(at(state, 2, "lunch").id, { attendees: [ana, bo] });
    expect(JSON.stringify([at(state, 1, "dinner"), at(state, 2, "lunch")])).not.toMatch(/pesto/i);
    expect(JSON.stringify(state.shopping)).not.toMatch(/pesto/i);
  });

  it("a rule added after planning hides meals that now break it, and drops their food from the list", async () => {
    const [, bo] = await household(["Ana"], ["Bo"]);
    for (let i = 0; i < 8; i++) await card(`Pesto night ${i}`, PESTO);
    const before = await generatePlan(WEEK);
    expect(JSON.stringify(before)).toMatch(/pesto/i);
    await addRules(bo, "peanut", "allergy");
    const after = await getPlanState(WEEK);
    expect(JSON.stringify(after.days)).not.toMatch(/pesto/i);
    expect(JSON.stringify(after.shopping)).not.toMatch(/pesto/i);
    // A swap after the rule change never brings it back either.
    resetCallCounters();
    const swapped = await swapMeal(at(after, 3, "dinner").id).catch(() => getPlanState(WEEK));
    expect(JSON.stringify(swapped.days)).not.toMatch(/pesto/i);
  });

  it("a library card edited to include a forbidden food after planning is hidden", async () => {
    await household(["Ana", "sesame"]);
    await addEight();
    const state = await generatePlan(WEEK);
    const target = at(state, 2, "dinner");
    const cardRow = (await (await getDb()).select().from(libraryCards)).find((c) => c.title === target.title)!;
    await (await getDb())
      .update(libraryCards)
      .set({ ingredients: [...cardRow.ingredients, { name: "tahini", qty: 1, unit: "tbsp", grams: 15, query: "tahini" }] })
      .where(eq(libraryCards.id, cardRow.id));
    const after = await getPlanState(WEEK);
    expect(at(after, 2, "dinner").state).toBe("needs_pick");
    expect(JSON.stringify(after)).not.toMatch(/tahini/i);
  });
});

// ---------------------------------------------------------------------------------------

describe("Done when: earliest use-by foods by Wednesday", () => {
  const urgent = [food("zucchini", 400, addDays(WEEK, 1)), food("mushrooms", 300, addDays(WEEK, 2)), food("cod", 400, addDays(WEEK, 2), { category: "meat_seafood" })];
  const later = [food("rice", 3000, addDays(WEEK, 200)), food("onions", 1000, addDays(WEEK, 30))];
  const byWednesday = (state: PlanState) =>
    new Set(state.days.slice(0, 3).flatMap((day) => day.meals.flatMap((meal) => meal.ingredients.map((item) => item.name))));

  it("library path: cards holding the 3 urgent foods are added last and still used by Wednesday", async () => {
    await household(["Ana"], ["Bo"]);
    await addItems([...later, ...urgent], "manual");
    await addEight();
    await addBreakfasts();
    await card("Zucchini fritters", ["zucchini", "flour"]);
    await card("Mushroom risotto", ["mushrooms", "rice"]);
    await card("Baked cod", ["cod", "potatoes"]);
    const state = await generatePlan(WEEK);
    expect(counts().ai).toBe(1); // phase 11: the one pick call
    expect(meals(state).some((meal) => meal.source === "ai")).toBe(false);
    const used = byWednesday(state);
    for (const name of ["zucchini", "mushrooms", "cod"]) expect(used, name).toContain(name);
  });

  it("AI path with a rule in the household", async () => {
    await household(["Ana", "peanut"], ["Bo"]);
    await addItems([...later, ...urgent], "manual");
    const state = await generatePlan(WEEK);
    const used = byWednesday(state);
    for (const name of ["zucchini", "mushrooms", "cod"]) expect(used, name).toContain(name);
  });
});

describe("Done when: leftovers, servings and the shopping list", () => {
  it("switching a lunch both ways moves the dinner's servings (with guests) and the list", async () => {
    const [ana, bo, cy] = await household(["Ana"], ["Bo"], ["Cy"]);
    void bo;
    await addEight();
    await card("Lunch soup", ["leeks"], { mealTypes: ["lunch"] });
    let state = await generatePlan(WEEK);
    const thu = at(state, 3, "dinner");
    expect(thu.servings).toBe(6);
    state = await updateMeal(at(state, 4, "lunch").id, { attendees: [ana, cy], guests: 1 });
    expect(at(state, 3, "dinner").servings).toBe(6); // 3 + (2 + 1)
    const qty = (s: PlanState, name: string) => s.shopping.find((item) => item.name === name)?.qty ?? 0;
    const main = thu.ingredients[0].name;
    const before = qty(state, main);

    state = await updateMeal(at(state, 4, "lunch").id, { kind: "idea" });
    expect(at(state, 3, "dinner").servings).toBe(3);
    expect(at(state, 4, "lunch")).toMatchObject({ kind: "idea", state: "ready", servings: 3 });
    expect(qty(state, main)).toBe(before - 300);

    state = await updateMeal(at(state, 4, "lunch").id, { kind: "leftover" });
    expect(at(state, 3, "dinner").servings).toBe(6);
    expect(qty(state, main)).toBe(before);
  });

  it("week 2 Monday lunch is week 1 Sunday leftovers and Sunday's servings include it; week 1 Monday is its own idea", async () => {
    await household(["Ana"], ["Bo"], ["Cy"]);
    await addEight();
    const first = await generatePlan(WEEK);
    expect(at(first, 0, "lunch").kind).toBe("idea");
    expect(at(first, 0, "lunch").state).toBe("ready");
    expect(at(first, 6, "dinner").servings).toBe(6);
    const second = await generatePlan(NEXT);
    expect(at(second, 0, "lunch")).toMatchObject({ kind: "leftover", leftoverFrom: at(first, 6, "dinner").date, title: at(first, 6, "dinner").title });
    expect((await row(at(first, 6, "dinner").id)).servings).toBe(6);
    // Two people at next Monday's lunch: Sunday cooks 5.
    const ids = (await listPeople()).map((p) => p.id);
    await updateMeal(at(second, 0, "lunch").id, { attendees: ids.slice(0, 2) });
    expect(at(await getPlanState(WEEK), 6, "dinner").servings).toBe(5);
  });

  it("nothing already in the pantry (in other units, other case, plural) is on the list", async () => {
    await household(["Ana"], ["Bo"]);
    await addEight();
    await addBreakfasts();
    await addItems(
      [
        food("Chicken Thigh", 5000, null, { category: "meat_seafood" }),
        food("RICE", null, null, { qty: 10, unit: "lb", grams: 4536 }),
        food("black bean", 5000, null),
        food("corn tortilla", 5000, null),
        food("salmon", 5000, null),
        food("spinach", null, null, { qty: 5, unit: "kg", grams: 5000 }),
        food("lentils", 5000, null),
        food("onion", 5000, null),
        food("ground turkey", 5000, null),
        food("pasta", 5000, null),
        food("chickpeas", 5000, null),
        food("cucumbers", 5000, null),
        food("ground beef", 5000, null),
        food("potato", 5000, null),
        food("firm tofu", 5000, null),
        food("broccoli", 5000, null),
        food("olive oil", null, null, { kind: "staple", status: "in", category: "oils_condiments" }),
      ],
      "manual",
    );
    const state = await generatePlan(WEEK);
    expect(counts().ai).toBe(1); // phase 11: the one pick call
    expect(state.shopping).toEqual([]);
  });
});

describe("Done when: locked meals survive a re-plan", () => {
  it("locked dinner, locked own-idea lunch and a locked leftover lunch keep their meals; others change (AI path)", async () => {
    await household(["Ana"], ["Bo"]);
    let state = await generatePlan(WEEK);
    const mondayLunch = at(state, 0, "lunch");
    const tue = at(state, 1, "dinner");
    const satLunch = at(state, 5, "lunch");
    state = await updateMeal(mondayLunch.id, { locked: true });
    state = await updateMeal(tue.id, { locked: true });
    state = await updateMeal(satLunch.id, { locked: true });
    resetCallCounters();
    const before = meals(state).map((m) => [m.id, m.title]);
    const after = await replanWeek(WEEK);
    expect(counts().ai).toBeLessThanOrEqual(2);
    for (const id of [mondayLunch.id, tue.id, satLunch.id, at(state, 4, "dinner").id]) {
      const was = before.find(([mid]) => mid === id)![1];
      expect(meals(after).find((m) => m.id === id)!.title).toBe(was);
    }
    const unlocked = meals(after).filter((m) => m.kind === "idea" && !m.locked);
    expect(unlocked.length).toBeGreaterThan(3);
    expect(unlocked.filter((m) => before.find(([id]) => id === m.id)![1] === m.title)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------
// Plain foods (not compounds) that a built-in rule must block. Found by probing the matcher.

const rule = (text: string) => parseRuleInput(text, "allergy").map(newRule);
const blocked = (text: string, rules: string) => findViolations([text], rule(rules)).length > 0;

describe("hard rules: the five named compound foods are blocked in any wording", () => {
  it.each([
    ["pesto", "peanut"], ["Basil Pesto", "vegetarian"], ["pesto genovese", "milk"], ["fish sauce", "vegetarian"], ["Fish-Sauce", "fish"],
    ["nam pla", "fish"], ["Worcestershire", "vegetarian"], ["worcester sauce", "fish"], ["ghee", "milk"], ["Ghée", "vegan"],
    ["tahini", "sesame"], ["Tahini dressing", "sesame"], ["tahina", "sesame"],
  ])("%s is blocked by %s", (text, rules) => expect(blocked(text, rules)).toBe(true));
});

describe("hard rules: plain foods the built-in lists must block", () => {
  it.each([
    ["goat", "vegetarian"], ["curry goat", "vegetarian"], ["goat shoulder", "red meat"], ["smoked lardons", "vegetarian"],
    ["lardons", "pork"], ["merguez", "vegetarian"], ["chipolatas", "pork"], ["soppressata", "vegetarian"], ["morcilla", "vegetarian"],
    ["chitterlings", "vegetarian"], ["giblets", "vegetarian"], ["poussin", "vegetarian"], ["cornish hen", "vegetarian"],
    ["elk", "vegetarian"], ["kangaroo", "vegetarian"], ["pigeon", "vegetarian"], ["frog legs", "vegetarian"], ["hare", "vegetarian"],
    ["ox tongue", "vegetarian"], ["sea bream", "fish"], ["kippers", "fish"], ["ahi", "fish"], ["kamaboko", "fish"],
    ["roti", "wheat"], ["chapati", "wheat"], ["paratha", "wheat"], ["lavash", "wheat"],
    ["skyr", "milk"], ["quark", "milk"], ["lassi", "milk"], ["houmous", "sesame"], ["hummous", "sesame"],
    ["liquid aminos", "soy"], ["langostinos", "shellfish"],
  ])("%s is blocked by %s", (text, rules) => expect(blocked(text, rules)).toBe(true));

  it.each([
    ["kidney beans", "vegetarian"], ["coconut milk", "milk"], ["butternut squash", "milk"],
    ["eggplant", "egg"], ["oyster mushrooms", "shellfish"],
  ])("%s stays allowed for %s", (text, rules) => expect(blocked(text, rules)).toBe(false));
});

describe("invariant 6: AI cooking steps are never stored or shown", () => {
  it("steps in a summary are cut, steps as an ingredient refuse the option; none reach the database", async () => {
    await household(["Ana"]);
    mockAi.setResponse("plan-meals", (prompt: AiPrompt) => ({
      slots: slotsOf(prompt).slots.map(({ index }) => ({
        index,
        options: [
          option(`Step soup ${index}`, ["lentils", "carrots"], {
            summary: "A warm lentil soup. Heat the oil and fry the onions for 5 minutes, then simmer for 20 minutes until soft.",
          }),
          option(`Step stew ${index}`, ["chickpeas", "Fry the onions for 5 minutes then add the stock and simmer"]),
          option(`Plain rice ${index}`, ["rice", "peas"]),
        ],
      })),
    }));
    const state = await generatePlan(WEEK);
    const db = await getDb();
    const everything = JSON.stringify([
      state,
      await db.select().from(planMeals),
      await db.select().from(apiCache),
      await db.select().from(shoppingItems),
    ]);
    expect(everything).not.toMatch(/fry the onions|simmer for 20|for 5 minutes/i);
  });
});

describe("hard rules: a plain-meat library card reaches a vegetarian's plan", () => {
  it("a 'Caribbean stew' card made with goat is never shown to a vegetarian", async () => {
    await household(["Ana", "vegetarian"], ["Bo"]);
    for (let i = 0; i < 8; i++) await card(`Caribbean stew ${i}`, ["goat", "potatoes", "thyme"]);
    const state = await generatePlan(WEEK);
    expect(JSON.stringify(state.days)).not.toMatch(/goat/i);
  });
});
