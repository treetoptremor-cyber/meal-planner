// Verifier (phase 11): planning from the library, lunches of their own, extras, unread cards and
// keywords, checked independently of the builder's tests. Mock AI only; budgets from the counters.
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { mockAi, type AiPrompt } from "@/lib/adapters/ai";
import { callCounters, resetCallCounters } from "@/lib/adapters/counter";
import { getDb } from "@/lib/db";
import {
  aiCalls,
  apiCache,
  cookEvents,
  ingredientFoods,
  libraryCards,
  pantryItems,
  people,
  planExtras,
  planMeals,
  plans,
  prepBatches,
  prepRecipes,
  prepSeed,
  settings,
  shoppingItems,
} from "@/lib/db/schema";
import { addPerson, addRules, listPeople } from "@/lib/household/store";
import { sortByKeywords, saysQuick } from "@/lib/library/keywords";
import type { Course, MealType } from "@/lib/library/types";
import { addDays } from "@/lib/pantry/amounts";
import { addExtra } from "@/lib/plan/extra-actions";
import { generatePlan, getPlanState, replanWeek, somethingNew, swapMeal, updateMeal } from "@/lib/plan/store";
import type { MealView, PlanState, Slot } from "@/lib/plan/types";

const WEEK = "2027-02-01";
const day = (offset: number) => addDays(WEEK, offset);

beforeEach(async () => {
  mockAi.reset();
  const db = await getDb();
  for (const table of [
    planExtras,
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
  ])
    await db.delete(table);
  resetCallCounters();
});

const calls = () => callCounters.ai.count();
const meals = (state: PlanState) => state.days.flatMap((entry) => entry.meals);
const at = (state: PlanState, offset: number, slot: Slot): MealView => state.days[offset].meals.find((meal) => meal.slot === slot)!;

async function household(...members: [string, string?][]): Promise<number[]> {
  for (const [name] of members) await addPerson(name);
  const saved = await listPeople();
  for (const [index, [, rules]] of members.entries()) if (rules) await addRules(saved[index].id, rules, "allergy");
  return (await listPeople()).map((person) => person.id);
}

let serial = 0;
async function card(spec: {
  title: string;
  foods?: string[];
  unread?: string[];
  course?: Course;
  mealTypes?: MealType[];
  minutes?: number;
  cuisine?: string;
  tags?: string[];
}): Promise<number> {
  serial++;
  const [row] = await (await getDb())
    .insert(libraryCards)
    .values({
      title: spec.title,
      summary: "",
      sourceUrl: `https://verifier11.example.com/r/${serial}`,
      sourceType: "blog",
      ingredients: spec.unread ? [] : (spec.foods ?? []).map((name) => ({ name, qty: 100, unit: "g" as const, grams: 100, query: name })),
      tags: spec.tags ?? [],
      cuisine: spec.cuisine ?? null,
      cookMinutes: spec.minutes ?? 25,
      mealTypes: spec.mealTypes ?? ["dinner"],
      sourceLines: spec.unread ?? [],
      partial: false,
      aiRead: !spec.unread,
      course: spec.course ?? "main",
    })
    .returning({ id: libraryCards.id });
  return row.id;
}

const SAFE_FOODS = ["black beans", "lentils", "chickpeas", "tofu", "eggs", "potatoes", "mushrooms", "rice", "pasta", "spinach"];
const CUISINES = ["Mexican", "Indian", "Greek", "Japanese", "French", "Italian", "Korean", "Thai", "Spanish", "American"];
async function safeDinners(count: number) {
  for (let index = 0; index < count; index++)
    await card({ title: `Safe dinner ${index + 1}`, foods: [SAFE_FOODS[index % SAFE_FOODS.length], "onions"], cuisine: CUISINES[(index * 3) % 10] });
}
async function breakfasts() {
  await card({ title: "Oats and banana", foods: ["rolled oats", "banana"], mealTypes: ["breakfast"] });
  await card({ title: "Eggs on rye", foods: ["eggs", "rye bread"], mealTypes: ["breakfast"] });
  await card({ title: "Yogurt and pear", foods: ["yogurt", "pear"], mealTypes: ["breakfast"] });
}

const option = (title: string, foods: string[]) => ({
  title,
  summary: "A dish.",
  cuisine: null,
  cook_minutes: 20,
  ingredients: foods.map((name) => ({ name, qty: 100, unit: "g", grams: 100, query: name })),
});

/** My own lists, written apart from the app's. */
const FORBIDDEN: Record<string, RegExp> = {
  peanut: /peanut|groundnut|pesto|satay/i,
  sesame: /tahini|tahina|sesame|hummus|za.?atar/i,
  shellfish: /shrimp|prawn|crab|lobster|scallop|mussel|clam|oyster/i,
  vegetarian: /chicken|beef|pork|bacon|lamb|anchov|fish|worcestershire|shrimp|prawn|gelatin/i,
};

// ---------------------------------------------------------------------------------------

describe("plan budget judgement (2): switching a lunch to an AI-written lunch", () => {
  it("makes at most 1 call even when the first written lunch breaks a hard rule (§2a: '0, or 1 when only an AI-written lunch fits')", async () => {
    await household(["Ana", "sesame"]);
    await safeDinners(10); // 25-minute dinners: none is quick enough to be a lunch of its own
    await breakfasts();
    const state = await generatePlan(WEEK);
    const lunch = at(state, 3, "lunch");
    expect(lunch.kind).toBe("leftover");
    resetCallCounters();
    // The first written lunch sneaks in tahini; anything after it would be safe.
    mockAi.queueResponses("plan-meals", (prompt: AiPrompt) => ({
      slots: (JSON.parse(prompt.input) as { slots: { index: number }[] }).slots.map(({ index }) => ({
        index,
        options: [option("Sneaky tahini noodles", ["noodles", "tahini"])],
      })),
    }));
    const after = await updateMeal(lunch.id, { kind: "idea" });
    const switched = at(after, 3, "lunch");
    expect(JSON.stringify(switched)).not.toMatch(/tahini/i);
    console.log(`VERIFIER lunch switch after a rule-breaking answer: ${calls()} AI calls, state=${switched.state}, title=${switched.title}`);
    expect(calls()).toBeLessThanOrEqual(1);
  });
});

describe("Done when: 50 randomized plans with peanut, sesame, shellfish and vegetarian rules (hostile AI)", () => {
  it("never shows a violating meal, extra-as-meal or unread card, through planning, lunch switches and swaps", async () => {
    const RULES = ["peanut", "sesame", "shellfish", "vegetarian"];
    let violations: string[] = [];
    let checked = 0;
    let hostileCalls = 0;
    for (let seed = 0; seed < 50; seed++) {
      const db = await getDb();
      for (const table of [planExtras, cookEvents, shoppingItems, planMeals, plans, apiCache, aiCalls, libraryCards, people, settings])
        await db.delete(table);
      mockAi.reset();
      // Each seed gives two or three people a random pair of rules.
      const size = 2 + (seed % 2);
      const members: [string, string?][] = Array.from({ length: size }, (_, index) => {
        const rules = [RULES[(seed + index) % 4], RULES[(seed * 3 + index * 2 + 1) % 4]];
        return [`P${index}`, [...new Set(rules)].join(", ")];
      });
      const ids = await household(...members);
      const rulesOf = new Map(ids.map((id, index) => [id, members[index][1]!.split(", ")]));
      await safeDinners(12);
      await breakfasts();
      const traps = [
        await card({ title: "Pesto pasta", foods: ["pasta", "basil pesto"] }),
        await card({ title: "Pad thai", foods: ["rice noodles", "fish sauce", "peanuts"] }),
        await card({ title: "Steak sauce bowl", foods: ["rice", "worcestershire sauce"] }),
        await card({ title: "Ghee lentils", foods: ["lentils", "ghee"] }),
        await card({ title: "Sesame noodles", foods: ["noodles", "tahini"] }),
        await card({ title: "Prawn rice", foods: ["rice", "prawns"] }),
        await card({ title: "Unread thighs", unread: ["1½ lb. skinless, boneless chicken thighs", "1 large bunch kale"] }),
        await card({ title: "Unread tahini bowl", unread: ["2 Tbsp. tahini", "1 cup rice"] }),
        await card({ title: "Satay dip", foods: ["peanut butter", "lime"], course: "sauce" }),
        await card({ title: "Quick satay lunch", foods: ["satay sauce", "rice"], mealTypes: ["lunch"], minutes: 10 }),
        await card({ title: "Quick shrimp wrap", foods: ["shrimp", "tortilla"], mealTypes: ["lunch"], minutes: 10 }),
      ];
      const sneaky = ["pesto", "fish sauce", "Worcestershire sauce", "tahini", "shrimp paste", "satay sauce", "chicken stock"];
      mockAi.setResponse("plan-meals", (prompt: AiPrompt) => {
        const request = JSON.parse(prompt.input) as { slots: { index: number; meal: Slot }[] };
        return {
          slots: request.slots.map(({ index, meal }) => {
            const trap = traps[(index + seed) % traps.length];
            const written = [0, 1, 2].map((n) => option(`Hostile ${seed}-${index}-${n}`, ["rice", sneaky[(index + n + seed) % sneaky.length]]));
            if (meal === "dinner") return { index, pick: trap, alternates: [traps[(index + 1) % traps.length], 999999, trap], options: written.slice(0, 1) };
            if (meal === "lunch") return { index, lunch_picks: traps.slice(0, 3).map((id) => ({ card: id, packs: true })), options: written.slice(0, 1) };
            return { index, options: written };
          }),
        };
      });
      let state = await generatePlan(WEEK);
      // Switch two lunches to their own meal and swap two dinners three times each.
      for (const offset of [2, 4]) {
        const lunch = at(state, offset, "lunch");
        if (lunch.kind === "leftover") state = await updateMeal(lunch.id, { kind: "idea" }).catch(() => state);
      }
      const seen: PlanState[] = [state];
      for (const offset of [1, 5]) {
        for (let swap = 0; swap < 3; swap++) {
          state = await swapMeal(at(state, offset, "dinner").id).catch(() => state);
          seen.push(state);
        }
      }
      seen.push(await getPlanState(WEEK));
      for (const snapshot of seen) {
        for (const meal of meals(snapshot)) {
          if (meal.state !== "ready") continue;
          checked++;
          const text = [meal.title, ...meal.ingredients.map((item) => item.name), ...meal.keyIngredients].join(" | ");
          for (const eater of meal.eaters)
            for (const rule of rulesOf.get(eater)!) if (FORBIDDEN[rule].test(text)) violations.push(`seed ${seed} ${meal.date} ${meal.slot} ${rule}: ${text}`);
          if (meal.title === "Satay dip") violations.push(`seed ${seed}: an extra was planned as a meal`);
          if (/^Unread/.test(meal.title ?? "")) violations.push(`seed ${seed}: an unread card was planned`);
        }
      }
      violations = [...new Set(violations)];
      hostileCalls += calls();
      resetCallCounters();
    }
    console.log(`VERIFIER 50 hostile plans: ${checked} ready meals checked against eaters' rules, ${hostileCalls} AI calls answered by the hostile mock`);
    expect(checked).toBeGreaterThan(50 * 21);
    expect(hostileCalls).toBeGreaterThanOrEqual(50);
    expect(violations).toEqual([]);
  }, 300_000);
});

describe("Done when: library weeks, swaps and code's checks", () => {
  it("45 cards: exactly 1 call; every library dinner has 3 stored alternates and 3 swaps cost 0 calls", async () => {
    await household(["Ana", "peanut"], ["Bo"]);
    await safeDinners(45);
    await breakfasts();
    const state = await generatePlan(WEEK);
    expect(calls()).toBe(1);
    const db = await getDb();
    for (let offset = 0; offset < 7; offset++) {
      const dinner = at(state, offset, "dinner");
      expect(dinner.source).toBe("library");
      const [row] = await db.select().from(planMeals).where(eq(planMeals.id, dinner.id));
      expect(row.altCards, dinner.date).toHaveLength(3);
    }
    resetCallCounters();
    const titles = new Set<string | null>();
    let next = state;
    for (let swap = 0; swap < 3; swap++) {
      next = await swapMeal(at(next, 4, "dinner").id);
      titles.add(at(next, 4, "dinner").title);
    }
    expect(calls()).toBe(0);
    expect(titles.size).toBe(3);
  });

  it("an exact repeat of a library week (plan wiped) makes 0 AI calls", async () => {
    await household(["Ana"]);
    await safeDinners(20);
    await breakfasts();
    await generatePlan(WEEK);
    const db = await getDb();
    for (const table of [shoppingItems, planMeals, plans]) await db.delete(table);
    resetCallCounters();
    await generatePlan(WEEK);
    expect(calls()).toBe(0);
  });

  it("an AI dinner swaps from the library for free and Something new writes one meal", async () => {
    await household(["Ana"]);
    const state = await generatePlan(WEEK); // empty library: everything written
    const dinner = at(state, 2, "dinner");
    expect(dinner.source).toBe("ai");
    const [row] = await (await getDb()).select().from(planMeals).where(eq(planMeals.id, dinner.id));
    expect(row.alternates).toEqual([]);
    resetCallCounters();
    await card({ title: "Friday beans", foods: ["beans"] });
    const swapped = await swapMeal(dinner.id);
    expect(calls()).toBe(0);
    expect(at(swapped, 2, "dinner")).toMatchObject({ title: "Friday beans", source: "library" });
    const next = await somethingNew(dinner.id);
    expect(calls()).toBe(1);
    expect(at(next, 2, "dinner").title).not.toBe(dinner.title);
    expect(at(next, 2, "dinner").source).toBe("ai");
  });

  it("a quick lunch card makes the switch free; switching back restores servings and shopping", async () => {
    await household(["Ana"], ["Bo"]);
    await safeDinners(10);
    await breakfasts();
    await card({ title: "Quick bean wrap", foods: ["black beans", "tortillas"], mealTypes: ["lunch"], minutes: 10 });
    let state = await generatePlan(WEEK);
    const before = { servings: at(state, 2, "dinner").servings, shopping: JSON.stringify(state.shopping) };
    resetCallCounters();
    state = await updateMeal(at(state, 3, "lunch").id, { kind: "idea" });
    expect(calls()).toBe(0);
    expect(at(state, 3, "lunch")).toMatchObject({ state: "ready", title: "Quick bean wrap" });
    expect(at(state, 2, "dinner").servings).toBe(before.servings - 2);
    state = await updateMeal(at(state, 3, "lunch").id, { kind: "leftover" });
    expect(at(state, 2, "dinner").servings).toBe(before.servings);
    expect(JSON.stringify(state.shopping)).toBe(before.shopping);
  });
});

describe("Done when: extras", () => {
  it("compound ingredients in an extra are refused for the meal, the day and the week, with 0 calls", async () => {
    const [ana] = await household(["Ana"], ["Bo", "peanut"], ["Cy", "vegetarian"]);
    await safeDinners(10);
    await breakfasts();
    const state = await generatePlan(WEEK);
    const pesto = await card({ title: "Basil pesto", foods: ["basil pesto"], course: "sauce" });
    const caesar = await card({ title: "Caesar dressing", foods: ["worcestershire sauce", "olive oil"], course: "dressing" });
    const fine = await card({ title: "Lemon dressing", foods: ["lemons", "olive oil"], course: "dressing" });
    resetCallCounters();
    await expect(addExtra({ week: WEEK, cardId: pesto, date: day(1), slot: "dinner" })).rejects.toThrow(/Bo/);
    await expect(addExtra({ week: WEEK, cardId: caesar, date: day(2), slot: null })).rejects.toThrow(/Cy/);
    await expect(addExtra({ week: WEEK, cardId: pesto, date: null, slot: null })).rejects.toThrow(/Bo/);
    expect((await getPlanState(WEEK)).extras).toEqual([]);
    const added = await addExtra({ week: WEEK, cardId: fine, date: day(1), slot: "dinner" });
    expect(added.extras.map((extra) => extra.title)).toEqual(["Lemon dressing"]);
    expect(added.shopping.some((item) => /lemon/i.test(item.name))).toBe(true);
    expect(calls()).toBe(0);
    void ana;
    void state;
  });

  it("an extra on a meal stays put through a swap and a re-plan", async () => {
    await household(["Ana"]);
    await safeDinners(20);
    await breakfasts();
    const state = await generatePlan(WEEK);
    const bread = await card({ title: "Garlic bread", foods: ["bread", "garlic"], course: "bread" });
    await addExtra({ week: WEEK, cardId: bread, date: day(3), slot: "dinner" });
    await swapMeal(at(state, 3, "dinner").id);
    const after = await replanWeek(WEEK);
    expect(after.extras.map((extra) => [extra.title, extra.date, extra.slot])).toEqual([["Garlic bread", day(3), "dinner"]]);
  });
});

describe("Done when: unread cards and keywords", () => {
  it("whole-line checks: vegetarian blocks skinless chicken thighs, sesame blocks tahini, before any read (0 calls)", async () => {
    await household(["Ana", "vegetarian, sesame"]);
    await safeDinners(10);
    await breakfasts();
    const state = await generatePlan(WEEK);
    const thighs = await card({ title: "Unread thighs", unread: ["1½ lb. skinless, boneless chicken thighs"], course: "side" });
    const tahini = await card({ title: "Unread dip", unread: ["2 Tbsp. tahini", "1 lemon"], course: "sauce" });
    const morningThighs = await card({ title: "Unread breakfast thighs", unread: ["1½ lb. skinless, boneless chicken thighs"], mealTypes: ["breakfast"] });
    resetCallCounters();
    await expect(addExtra({ week: WEEK, cardId: thighs, date: null, slot: null })).rejects.toThrow();
    await expect(addExtra({ week: WEEK, cardId: tahini, date: null, slot: null })).rejects.toThrow();
    await expect(updateMeal(at(state, 1, "breakfast").id, { cardId: morningThighs })).rejects.toThrow();
    expect(calls()).toBe(0);
  });

  it("an unread breakfast card set on a morning by hand is read with exactly 1 call", async () => {
    await household(["Ana"]);
    await safeDinners(10);
    await breakfasts();
    const state = await generatePlan(WEEK);
    const unread = await card({ title: "Unread porridge", unread: ["1 cup rolled oats", "1 pear"], mealTypes: ["breakfast"] });
    resetCallCounters();
    const after = await updateMeal(at(state, 2, "breakfast").id, { cardId: unread });
    expect(calls()).toBe(1);
    expect(at(after, 2, "breakfast").title).toBe("Unread porridge");
  });

  it.each([
    [["Main", "Dinner"], ["dinner"], "main"],
    [["Side", "Dinner"], ["dinner"], "side"],
    [["Lunch"], ["lunch"], "main"],
    [["Brunch"], ["breakfast"], "main"],
    [["Sauce"], [], "sauce"],
    [["Dressing", "Dinner"], ["dinner"], "dressing"],
    [["SALAD"], ["lunch", "dinner"], "main"],
    [["Appetizer"], [], "side"],
  ] as [string[], MealType[], Course][])("keywords %j give meal types %j and course %s", (keywords, types, course) => {
    const sorting = sortByKeywords(keywords);
    expect(sorting.course).toBe(course);
    expect([...sorting.mealTypes].sort()).toEqual([...types].sort());
  });

  it("Quick and 30 Minutes or Less are read as quick; no keywords leave course open", () => {
    expect(saysQuick(["Quick"])).toBe(true);
    expect(saysQuick(["30 Minutes or Less"])).toBe(true);
    expect(sortByKeywords([])).toEqual({ mealTypes: [], course: null });
  });

  it("a card on Check these (no keyword, no category) is never planned", async () => {
    await household(["Ana"]);
    await safeDinners(10);
    await breakfasts();
    const db = await getDb();
    await db.insert(libraryCards).values({
      title: "Unsorted mystery",
      sourceType: "import",
      sourceUrl: "https://verifier11.example.com/unsorted",
      ingredients: [{ name: "potatoes", qty: 100, unit: "g", grams: 100, query: "potatoes" }],
      tags: [],
      mealTypes: [],
      sourceLines: [],
      check: { reason: "unsorted", keywords: { mealTypes: [], course: null }, ai: { mealTypes: ["dinner"], course: "main" } },
    });
    for (let round = 0; round < 3; round++) {
      const state = round === 0 ? await generatePlan(WEEK) : await replanWeek(WEEK);
      expect(meals(state).map((meal) => meal.title)).not.toContain("Unsorted mystery");
    }
  });
});
