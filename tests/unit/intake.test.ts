// Phase 7 "Done when": logging meals, the quick log, estimates, totals and targets.
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AiError, mockAi } from "@/lib/adapters/ai";
import { callCounters, resetCallCounters } from "@/lib/adapters/counter";
import { mockNutritionTransport } from "@/lib/adapters/nutrition/mock";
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
  settings,
  shoppingItems,
} from "@/lib/db/schema";
import { addPerson, addRules, listPeople, removePerson, updatePerson } from "@/lib/household/store";
import { MACRO_KEYS } from "@/lib/household/types";
import { askQuickLog, readsLikeSteps } from "@/lib/intake/quick";
import { getDiary, lookUpDiary, quickLog, removeEntry, setServings } from "@/lib/intake/store";
import type { DiaryState } from "@/lib/intake/types";
import { ateBody, diaryQuery, entryPatchBody, quickLogBody } from "@/lib/intake/validation";
import { matchFoods } from "@/lib/nutrition/engine";
import { cookMeal, undoCook } from "@/lib/plan/cook";
import { eatLeftovers, setAte, undoEaten } from "@/lib/plan/eat";
import { generatePlan, getPlanState, replanWeek, swapMeal, updateMeal } from "@/lib/plan/store";
import type { PlanState } from "@/lib/plan/types";

const WEEK = "2026-12-14";
const MONDAY = WEEK;
const TUESDAY = "2026-12-15";
const WEDNESDAY = "2026-12-16";

beforeEach(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  mockAi.reset();
  const db = await getDb();
  for (const table of [intakeLogs, cookEvents, shoppingItems, planMeals, plans, apiCache, aiCalls, ingredientFoods, libraryCards, pantryItems, people, settings]) {
    await db.delete(table);
  }
  resetCallCounters();
});

async function household(...names: string[]) {
  for (const name of names) await addPerson(name);
  return (await listPeople()).map((person) => person.id);
}

const calls = () => ({ ai: callCounters.ai.count(), nutrition: callCounters.nutrition.count() });

/** Per serving: 200 g chicken breast (106 kcal, 22.5 g protein per 100 g) and 100 g rice (365 kcal). */
const CHICKEN_RICE: [string, number, string][] = [
  ["chicken breast", 200, "chicken breast raw"],
  ["rice", 100, "rice white uncooked"],
];
const SERVING = { kcal: 577, protein: 52.1, carbs: 80, fat: 4.5, fiber: 1.3 };

async function setDish(mealId: number, lines: [string, number, string][], title: string) {
  await (await getDb())
    .update(planMeals)
    .set({
      cardId: null,
      source: "ai",
      alternates: [],
      idea: {
        title,
        summary: "",
        cuisine: null,
        cookMinutes: 20,
        ingredients: lines.map(([name, grams, query]) => ({ name, qty: grams, unit: "g" as const, grams, query })),
        extra: [],
        partial: false,
        sourceUrl: null,
        sourceType: null,
      },
    })
    .where(eq(planMeals.id, mealId));
  await matchFoods(lines.map(([name, , query]) => ({ name, query })));
}

const at = (state: PlanState, day: number, slot: "lunch" | "dinner") => state.days[day].meals.find((meal) => meal.slot === slot)!;

/** A planned week with a known Tuesday dinner, whose leftovers are Wednesday's lunch. */
async function week() {
  const planned = await generatePlan(WEEK);
  await setDish(at(planned, 1, "dinner").id, CHICKEN_RICE, "Chicken and rice");
  const state = await getPlanState(WEEK);
  resetCallCounters();
  return { state, dinner: at(state, 1, "dinner").id, lunch: at(state, 2, "lunch").id };
}

/** Every day total is the sum of what is listed. */
function expectSums(diary: DiaryState) {
  for (const key of MACRO_KEYS) {
    const sum = diary.entries.reduce((total, entry) => total + (entry.totals[key] ?? 0), 0);
    expect(diary.day.totals[key] ?? 0, key).toBeCloseTo(sum, 6);
  }
}

describe("logging planned meals", () => {
  it("logs one serving for each person eating a cooked meal, without any call", async () => {
    const [ana, bo, cy] = await household("Ana", "Bo", "Cy");
    const { dinner } = await week();
    await updateMeal(dinner, { attendees: [ana, bo], guests: 2 });
    resetCallCounters();
    const state = await cookMeal(dinner);
    expect(calls()).toEqual({ ai: 0, nutrition: 0 });
    expect(at(state, 1, "dinner").ate).toEqual([
      { personId: ana, servings: 1 },
      { personId: bo, servings: 1 },
    ]);
    for (const person of [ana, bo]) {
      const diary = await getDiary(TUESDAY, person);
      expect(diary.entries).toMatchObject([
        { source: "meal", slot: "dinner", title: "Chicken and rice", servings: 1, totals: SERVING, isEstimate: false },
      ]);
      expect(diary.day.totals).toEqual(SERVING);
    }
    expect((await getDiary(TUESDAY, cy)).entries).toEqual([]);
  });

  it("logs a leftover lunch on 'Ate it', and takes it back", async () => {
    const [ana, bo] = await household("Ana", "Bo");
    const { dinner, lunch } = await week();
    await cookMeal(dinner);
    await updateMeal(lunch, { attendees: [bo] });
    const pantry = await (await getDb()).select().from(pantryItems);
    resetCallCounters();

    const state = await eatLeftovers(lunch);
    expect(at(state, 2, "lunch")).toMatchObject({ status: "eaten", ate: [{ personId: bo, servings: 1 }] });
    expect(calls()).toEqual({ ai: 0, nutrition: 0 });
    expect(await (await getDb()).select().from(pantryItems)).toEqual(pantry);
    expect((await getDiary(WEDNESDAY, bo)).day.totals).toEqual(SERVING);
    expect((await getDiary(WEDNESDAY, ana)).entries).toEqual([]);
    await expect(eatLeftovers(lunch)).rejects.toThrow(/already done/);

    const undone = await undoEaten(lunch);
    expect(at(undone, 2, "lunch")).toMatchObject({ status: "planned", ate: [] });
    expect((await getDiary(WEDNESDAY, bo)).entries).toEqual([]);
    await expect(undoEaten(lunch)).rejects.toThrow(/isn't marked eaten/);
  });

  it("two taps at once log it once", async () => {
    const [ana] = await household("Ana");
    const { lunch } = await week();
    const results = await Promise.allSettled([eatLeftovers(lunch), eatLeftovers(lunch)]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect((await getDiary(WEDNESDAY, ana)).entries).toHaveLength(1);
  });

  it("keeps a dinner whose leftovers have been eaten", async () => {
    await household("Ana");
    const { dinner, lunch } = await week();
    const eaten = await eatLeftovers(lunch);
    expect(at(eaten, 1, "dinner").leftoversEaten).toBe(true);
    await expect(swapMeal(dinner)).rejects.toThrow(/leftovers have been eaten/);
    await expect(updateMeal(dinner, { status: "skipped" })).rejects.toThrow(/leftovers have been eaten/);
    const replanned = await replanWeek(WEEK);
    expect(at(replanned, 1, "dinner").title).toBe("Chicken and rice");
    expect(at(replanned, 2, "lunch")).toMatchObject({ status: "eaten", title: "Chicken and rice" });
  });

  it("only eats leftovers, and not skipped ones", async () => {
    await household("Ana");
    const { dinner, lunch } = await week();
    await expect(eatLeftovers(dinner)).rejects.toThrow(/cooked instead/);
    await updateMeal(lunch, { status: "skipped" });
    await expect(eatLeftovers(lunch)).rejects.toThrow(/skipped/);
  });

  it("undoing cooking removes the entries, and cooking again logs them once", async () => {
    const [ana] = await household("Ana");
    const { dinner } = await week();
    await cookMeal(dinner);
    await undoCook(dinner);
    expect((await getDiary(TUESDAY, ana)).entries).toEqual([]);
    await cookMeal(dinner);
    expect((await getDiary(TUESDAY, ana)).entries).toHaveLength(1);
  });

  it("lets who ate and how much be changed", async () => {
    const [ana, bo, cy] = await household("Ana", "Bo", "Cy");
    const { dinner } = await week();
    await expect(setAte(dinner, [{ personId: ana, servings: 1 }])).rejects.toThrow(/cooked or eaten first/);
    await updateMeal(dinner, { attendees: [ana, bo] });
    await cookMeal(dinner);
    const state = await setAte(dinner, [
      { personId: ana, servings: 2 },
      { personId: cy, servings: 0.5 },
    ]);
    expect(at(state, 1, "dinner").ate).toEqual([
      { personId: ana, servings: 2 },
      { personId: cy, servings: 0.5 },
    ]);
    expect((await getDiary(TUESDAY, ana)).day.totals).toEqual({ kcal: 1154, protein: 104.2, carbs: 160, fat: 9, fiber: 2.6 });
    expect((await getDiary(TUESDAY, bo)).entries).toEqual([]);
    expect((await getDiary(TUESDAY, cy)).day.totals.kcal).toBe(289);
    await expect(setAte(dinner, [{ personId: 999999, servings: 1 }])).rejects.toThrow(/no longer in the household/);
    expect((await getDiary(TUESDAY, ana)).entries).toHaveLength(1);
  });

  it("won't log a meal for someone whose rules it breaks, and hides its name if rules change", async () => {
    const [ana, bo] = await household("Ana", "Bo");
    const { dinner } = await week();
    await updateMeal(dinner, { attendees: [ana] });
    await updateMeal(at(await getPlanState(WEEK), 2, "lunch").id, { attendees: [ana] });
    await cookMeal(dinner);
    await addRules(bo, "vegetarian", "diet");
    await expect(
      setAte(dinner, [
        { personId: ana, servings: 1 },
        { personId: bo, servings: 1 },
      ]),
    ).rejects.toThrow(/doesn't fit Bo's rules/);
    expect((await getDiary(TUESDAY, bo)).entries).toEqual([]);

    await addRules(ana, "vegetarian", "diet");
    const diary = await getDiary(TUESDAY, ana);
    expect(diary.entries).toMatchObject([{ title: "A planned meal", totals: SERVING }]);
    expect(JSON.stringify(diary).toLowerCase()).not.toContain("chicken");
  });

  it("flags what can't be counted instead of counting it as zero, until it is looked up", async () => {
    const [ana] = await household("Ana");
    const { dinner } = await week();
    await cookMeal(dinner);
    await (await getDb()).delete(ingredientFoods).where(eq(ingredientFoods.normalizedName, "rice"));
    let diary = await getDiary(TUESDAY, ana);
    expect(diary.needsLookup).toBe(true);
    expect(diary.entries[0]).toMatchObject({ uncounted: ["rice"], totals: { kcal: 212 } });
    expect(diary.day.partial).toBe(true);

    resetCallCounters();
    diary = await lookUpDiary(TUESDAY, ana);
    expect(calls().ai).toBe(0);
    expect(diary.needsLookup).toBe(false);
    expect(diary.day).toMatchObject({ totals: SERVING, partial: false });
  });

  it("removes a person's diary with them", async () => {
    const [, bo] = await household("Ana", "Bo");
    const { dinner } = await week();
    await cookMeal(dinner);
    await removePerson(bo);
    const rows = await (await getDb()).select().from(intakeLogs);
    expect(rows.every((row) => row.personId !== bo)).toBe(true);
    expect(rows).toHaveLength(1);
  });
});

describe("the quick log", () => {
  it("uses FoodData Central values for what it can match", async () => {
    const [ana] = await household("Ana");
    const diary = await quickLog({ person: ana, date: TUESDAY, text: "2 eggs and toast" });
    expect(callCounters.ai.count()).toBe(1);
    // 100 g egg (143 kcal) and 30 g whole wheat bread (252 kcal per 100 g).
    expect(diary.entries).toMatchObject([
      { source: "quick", title: "2 eggs and toast", isEstimate: false, totals: { kcal: 219, protein: 16.3 } },
    ]);
    expect(diary.entries[0].parts.map((part) => part.estimate)).toEqual([false, false]);
    expectSums(diary);
  });

  it("makes 1 AI call when the match fails, labels the estimate, and 0 calls the next time", async () => {
    const [ana, bo] = await household("Ana", "Bo");
    const text = "burrito bowl from a restaurant";
    let diary = await quickLog({ person: ana, date: TUESDAY, text });
    expect(callCounters.ai.count()).toBe(1);
    expect(diary.entries[0]).toMatchObject({ isEstimate: true, totals: { kcal: 600, protein: 25 } });
    expect(diary.entries[0].parts).toMatchObject([{ estimate: true }]);
    expect(diary.day.isEstimate).toBe(true);
    expect(diary.week[6].isEstimate).toBe(true);

    resetCallCounters();
    diary = await quickLog({ person: ana, date: TUESDAY, text: "  Burrito Bowl from a restaurant " });
    await quickLog({ person: bo, date: TUESDAY, text });
    expect(calls()).toEqual({ ai: 0, nutrition: 0 });
    expect(diary.entries).toHaveLength(2);
    expectSums(diary);
  });

  it("keeps the estimate when FoodData Central can't be reached, with no second AI call", async () => {
    const [ana] = await household("Ana");
    vi.spyOn(console, "error").mockImplementation(() => {});
    const search = vi.spyOn(mockNutritionTransport, "search").mockRejectedValue(new Error("down"));
    let diary = await quickLog({ person: ana, date: TUESDAY, text: "3 eggs" });
    expect(callCounters.ai.count()).toBe(1);
    expect(diary.entries[0]).toMatchObject({ isEstimate: true, totals: { kcal: 218 } });
    expect(diary.needsLookup).toBe(true);
    await expect(lookUpDiary(TUESDAY, ana)).rejects.toThrow(/FoodData Central/);

    search.mockRestore();
    diary = await lookUpDiary(TUESDAY, ana);
    expect(callCounters.ai.count()).toBe(1);
    expect(diary.entries[0]).toMatchObject({ isEstimate: false, totals: { kcal: 215 } });
  });

  it("marks only the parts that are estimates", async () => {
    const [ana] = await household("Ana");
    const diary = await quickLog({ person: ana, date: TUESDAY, text: "a banana and pad see ew" });
    expect(diary.entries[0].isEstimate).toBe(true);
    expect(diary.entries[0].parts.map((part) => part.estimate)).toEqual([false, true]);
    // 120 g banana from the fixtures plus the mock's 600 kcal estimate.
    expect(diary.entries[0].totals.kcal).toBe(707);
  });

  it("updates the totals when servings change or an entry goes", async () => {
    const [ana] = await household("Ana");
    await quickLog({ person: ana, date: TUESDAY, text: "2 eggs" });
    let diary = await quickLog({ person: ana, date: TUESDAY, text: "a banana" });
    expect(diary.day.totals.kcal).toBe(143 + 107);
    const [eggs, banana] = diary.entries;
    diary = await setServings(eggs.id, 2.5);
    expect(diary.entries[0].totals.kcal).toBe(358);
    expect(diary.day.totals.kcal).toBe(358 + 107);
    expectSums(diary);
    diary = await removeEntry(banana.id);
    expect(diary.day.totals.kcal).toBe(358);
    await expect(setServings(banana.id, 1)).rejects.toThrow(/no longer/);
    await expect(removeEntry(banana.id)).rejects.toThrow(/no longer/);
  });

  it("shows targets only to people who have them, and sums seven days", async () => {
    const [ana, bo] = await household("Ana", "Bo");
    await updatePerson(ana, { macroTargets: { kcal: 2000, protein: 120 } });
    await quickLog({ person: ana, date: "2026-12-08", text: "a banana" });
    await quickLog({ person: ana, date: "2026-12-09", text: "a banana" });
    await quickLog({ person: ana, date: TUESDAY, text: "2 eggs" });
    const diary = await getDiary(TUESDAY, ana);
    expect(diary.targets).toEqual({ kcal: 2000, protein: 120 });
    expect(diary.week.map((day) => day.date)).toEqual(
      ["09", "10", "11", "12", "13", "14", "15"].map((day) => `2026-12-${day}`),
    );
    expect(diary.week.map((day) => day.totals.kcal)).toEqual([107, 0, 0, 0, 0, 0, 143]);
    expect(diary.average?.kcal).toBe(125);
    const other = await getDiary(TUESDAY, bo);
    expect(other.targets).toBeNull();
    expect(other.day.totals.kcal).toBe(0);
    expect(other.average).toBeNull();
  });

  it("defaults to the primary person", async () => {
    const [, bo] = await household("Ana", "Bo");
    await updatePerson(bo, { isPrimary: true });
    expect((await getDiary(TUESDAY)).person).toBe(bo);
    expect((await getDiary(TUESDAY, 999999)).person).toBe(bo);
  });

  it("saves nothing when the AI fails or finds no food", async () => {
    const [ana] = await household("Ana");
    mockAi.queueResponses("quick-log", { nonsense: true }, { dishes: "no" });
    await expect(quickLog({ person: ana, date: MONDAY, text: "soup" })).rejects.toThrow(AiError);
    expect(callCounters.ai.count()).toBe(2);
    mockAi.queueResponses("quick-log", { dishes: [] });
    await expect(quickLog({ person: ana, date: MONDAY, text: "my keys" })).rejects.toThrow(/Couldn't find any food/);
    expect((await getDiary(MONDAY, ana)).entries).toEqual([]);
  });

  it("keeps cooking steps out of what is stored", async () => {
    const [ana] = await household("Ana");
    const steps = "Heat the oil until it shimmers. Add the onions and stir for 5 minutes.";
    expect(readsLikeSteps(steps)).toBe(true);
    await expect(quickLog({ person: ana, date: MONDAY, text: steps })).rejects.toThrow(/cooking steps/);
    expect(calls().ai).toBe(0);
    const lines = "Heat the oil until it shimmers\nStir the onions for 5 minutes";
    await expect(quickLog({ person: ana, date: MONDAY, text: lines })).rejects.toThrow(/cooking steps/);
    for (const food of ["2 eggs and toast", "toast, top sirloin and a mixed salad", "Roast beef sandwich. Mashed potatoes."]) {
      expect(readsLikeSteps(food), food).toBe(false);
    }

    mockAi.setResponse("quick-log", {
      dishes: [
        {
          name: "Simmer the sauce for 20 minutes.",
          ingredients: [{ name: "Bake the dough until golden.", grams: 100, query: "bread" }],
          estimate: { kcal: 250, protein: 8, carbs: 40, fat: 5, fiber: 2 },
        },
      ],
    });
    const [part] = await askQuickLog("a roll");
    expect(part).toMatchObject({ name: "Food", items: [] });
    const stored = JSON.stringify(await (await getDb()).select().from(apiCache));
    expect(stored).not.toMatch(/simmer|golden/i);
  });

  it("does not let a cooked food share the raw food's match", async () => {
    mockAi.setResponse("quick-log", {
      dishes: [
        {
          name: "rice",
          ingredients: [{ name: "rice", grams: 200, query: "rice white cooked" }],
          estimate: { kcal: 260, protein: 5, carbs: 57, fat: 0.5, fiber: 0.6 },
        },
      ],
    });
    const [part] = await askQuickLog("a bowl of rice");
    expect(part.items[0].name).toBe("cooked rice");
  });

  it("refuses bad input", () => {
    const ok = { date: TUESDAY, person: 1, text: "toast" };
    expect(quickLogBody.safeParse(ok).success).toBe(true);
    for (const bad of [{ text: "" }, { text: "   " }, { text: "123" }, { text: "a".repeat(201) }, { date: "today" }, { person: -1 }, { extra: 1 }]) {
      expect(quickLogBody.safeParse({ ...ok, ...bad }).success, JSON.stringify(bad)).toBe(false);
    }
    for (const servings of [0, -1, 21, Number.NaN, "2"]) {
      expect(entryPatchBody.safeParse({ servings }).success, String(servings)).toBe(false);
    }
    expect(ateBody.safeParse({ ate: [] }).success).toBe(true);
    expect(ateBody.safeParse({ ate: [{ personId: 1, servings: 1 }, { personId: 1, servings: 2 }] }).success).toBe(false);
    expect(diaryQuery.safeParse({ date: TUESDAY, person: "2" }).success).toBe(true);
    expect(diaryQuery.safeParse({ person: "2" }).success).toBe(false);
  });
});
