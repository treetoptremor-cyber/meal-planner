// Verifier (phase 7): nutrition tracking, checked independently of the builder's tests.
// Mock AI and mock FoodData Central only; call budgets come from the mock call counters.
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
import { addPerson, addRules, listPeople, updatePerson } from "@/lib/household/store";
import { MACRO_KEYS } from "@/lib/household/types";
import { getDiary, quickLog, removeEntry, setServings } from "@/lib/intake/store";
import type { DiaryState } from "@/lib/intake/types";
import { matchFoods } from "@/lib/nutrition/engine";
import { cookMeal, undoCook } from "@/lib/plan/cook";
import { eatLeftovers, setAte } from "@/lib/plan/eat";
import { generatePlan, getPlanState, updateMeal } from "@/lib/plan/store";
import type { PlanState } from "@/lib/plan/types";

const WEEK = "2027-03-01";
const MON = "2027-03-01";
const TUE = "2027-03-02";
const WED = "2027-03-03";
const THU = "2027-03-04";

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

const counts = () => ({ ai: callCounters.ai.count(), nutrition: callCounters.nutrition.count() });
const at = (s: PlanState, day: number, slot: "lunch" | "dinner") => s.days[day].meals.find((m) => m.slot === slot)!;

async function household(...names: string[]) {
  for (const name of names) await addPerson(name);
  const list = await listPeople();
  return names.map((name) => list.find((p) => p.name === name)!.id);
}

type Line = [name: string, grams: number, query: string];
async function setDish(mealId: number, lines: Line[], title: string) {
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

/** Per 100 g values as stored for a name, straight from the database. */
async function per100(name: string) {
  const [row] = await (await getDb()).select().from(ingredientFoods).where(eq(ingredientFoods.normalizedName, name));
  return row!.nutrients as Record<string, number | null>;
}

function expectDaySums(diary: DiaryState) {
  for (const key of MACRO_KEYS) {
    const sum = diary.entries.reduce((total, e) => total + (e.totals[key] ?? 0), 0);
    expect(diary.day.totals[key] ?? 0, `${diary.date} ${key}`).toBeCloseTo(sum, 6);
  }
}

const SALMON_POTATO: Line[] = [
  ["salmon", 150, "salmon atlantic raw"],
  ["potatoes", 200, "potatoes raw"],
];

/** A planned week where Tuesday dinner is known, Wednesday lunch its leftovers. */
async function week() {
  await generatePlan(WEEK);
  const s0 = await getPlanState(WEEK);
  await setDish(at(s0, 1, "dinner").id, SALMON_POTATO, "Salmon and potatoes");
  const s = await getPlanState(WEEK);
  resetCallCounters();
  return { dinner: at(s, 1, "dinner").id, lunch: at(s, 2, "lunch").id };
}

describe("phase 7: meals logged when cooked or eaten", () => {
  it("cooked dinner logs 1 serving per eater (no guests), computed from FDC values per 100 g", async () => {
    const [ana, bo, cy] = await household("Ana", "Bo", "Cy");
    const { dinner } = await week();
    await updateMeal(dinner, { attendees: [ana, cy], guests: 3 });
    resetCallCounters();
    const state = await cookMeal(dinner);
    expect(counts()).toEqual({ ai: 0, nutrition: 0 });
    expect(at(state, 1, "dinner").ate).toEqual([
      { personId: ana, servings: 1 },
      { personId: cy, servings: 1 },
    ]);
    const rows = await (await getDb()).select().from(intakeLogs);
    expect(rows.map((r) => r.personId).sort()).toEqual([ana, cy].sort());
    expect(rows.every((r) => r.servings === 1 && r.date === TUE)).toBe(true);

    const salmon = await per100("salmon");
    const potato = await per100("potato");
    const expectedKcal = Math.round((salmon.kcal! * 150) / 100 + (potato.kcal! * 200) / 100);
    const diary = await getDiary(TUE, ana);
    expect(diary.entries).toHaveLength(1);
    expect(diary.entries[0].totals.kcal).toBe(expectedKcal);
    expect((await getDiary(TUE, bo)).entries).toEqual([]);
  });

  it("'Ate it' on a leftover lunch logs its own eaters, and makes no calls", async () => {
    const [ana, bo] = await household("Ana", "Bo");
    const { dinner, lunch } = await week();
    await updateMeal(dinner, { attendees: [ana] });
    await updateMeal(lunch, { attendees: [ana, bo] });
    await cookMeal(dinner);
    resetCallCounters();
    await eatLeftovers(lunch);
    expect(counts()).toEqual({ ai: 0, nutrition: 0 });
    const tue = await getDiary(TUE, ana);
    const wedAna = await getDiary(WED, ana);
    const wedBo = await getDiary(WED, bo);
    expect(wedAna.entries).toHaveLength(1);
    expect(wedBo.entries).toHaveLength(1);
    expect(wedBo.entries[0]).toMatchObject({ source: "meal", slot: "lunch", servings: 1 });
    // A leftover serving is the same food as a dinner serving.
    expect(wedBo.entries[0].totals).toEqual(tue.entries[0].totals);
  });

  it("an own-idea lunch, when cooked, logs its own eaters", async () => {
    const [ana, bo] = await household("Ana", "Bo");
    await week();
    const s = await getPlanState(WEEK);
    const thuLunch = at(s, 3, "lunch").id;
    await updateMeal(thuLunch, { kind: "idea", attendees: [bo] });
    await setDish(thuLunch, [["egg", 100, "egg whole raw"]], "Egg plate");
    await cookMeal(thuLunch);
    expect((await getDiary(THU, bo)).entries).toMatchObject([{ title: "Egg plate", slot: "lunch", servings: 1 }]);
    expect((await getDiary(THU, ana)).entries).toEqual([]);
  });

  it("who ate and servings can be edited, and totals follow exactly", async () => {
    const [ana, bo] = await household("Ana", "Bo");
    const { dinner } = await week();
    await updateMeal(dinner, { attendees: [ana] });
    await cookMeal(dinner);
    const one = (await getDiary(TUE, ana)).entries[0].totals;
    await setAte(dinner, [
      { personId: ana, servings: 1.5 },
      { personId: bo, servings: 0.5 },
    ]);
    const a = await getDiary(TUE, ana);
    const b = await getDiary(TUE, bo);
    expect(a.entries[0].servings).toBe(1.5);
    expect(b.entries[0].servings).toBe(0.5);
    // Allow rounding of the per-serving figure.
    expect(Math.abs(a.day.totals.kcal! - one.kcal! * 1.5)).toBeLessThanOrEqual(1);
    expect(Math.abs(b.day.totals.kcal! - one.kcal! * 0.5)).toBeLessThanOrEqual(1);
    expectDaySums(a);
    // Edit via the diary entry too.
    await setServings(a.entries[0].id, 3);
    const a3 = await getDiary(TUE, ana);
    expect(Math.abs(a3.day.totals.kcal! - one.kcal! * 3)).toBeLessThanOrEqual(1);
    // Take Bo off: his entry goes.
    await setAte(dinner, [{ personId: ana, servings: 3 }]);
    expect((await getDiary(TUE, bo)).entries).toEqual([]);
    // Undo cooking removes everyone's entries.
    await undoCook(dinner);
    expect(await (await getDb()).select().from(intakeLogs)).toEqual([]);
  });
});

describe("phase 7: daily totals, 7-day summary, targets", () => {
  it("totals equal the sum of entries across meals and quick logs, every day of the week", async () => {
    const [ana] = await household("Ana");
    await updatePerson(ana, { macroTargets: { kcal: 2200, protein: 130, fiber: 30 } });
    const { dinner, lunch } = await week();
    await updateMeal(dinner, { attendees: [ana] });
    await cookMeal(dinner);
    await eatLeftovers(lunch);
    await setAte(dinner, [{ personId: ana, servings: 1.5 }]);
    await quickLog({ person: ana, date: TUE, text: "2 eggs and toast" });
    await quickLog({ person: ana, date: TUE, text: "a banana and pad see ew" });
    await quickLog({ person: ana, date: WED, text: "an apple, 3 carrots and milk" });
    await quickLog({ person: ana, date: MON, text: "greek yogurt" });
    const wed = await getDiary(WED, ana);
    for (const date of [MON, TUE, WED]) {
      const d = await getDiary(date, ana);
      expect(d.entries.length).toBeGreaterThan(0);
      expectDaySums(d);
      // The 7-day row for that date equals that day's own totals.
      expect(wed.week.find((w) => w.date === date)!.totals).toEqual(d.day.totals);
    }
    expect(wed.week).toHaveLength(7);
    expect(wed.week[6].date).toBe(WED);
    const logged = wed.week.filter((w) => w.entries > 0);
    expect(logged).toHaveLength(3);
    const meanKcal = logged.reduce((s, w) => s + w.totals.kcal!, 0) / logged.length;
    expect(Math.abs(wed.average!.kcal! - meanKcal)).toBeLessThanOrEqual(0.5);
    expect(wed.targets).toEqual({ kcal: 2200, protein: 130, fiber: 30 });
  });

  it("2 eggs and toast: macros match the FDC fixtures within 1%", async () => {
    const [ana] = await household("Ana");
    const diary = await quickLog({ person: ana, date: TUE, text: "2 eggs and toast" });
    const [eggs, toast] = diary.entries[0].parts;
    expect(eggs.estimate || toast.estimate).toBe(false);
    let kcal = 0;
    let protein = 0;
    for (const part of [eggs, toast]) {
      for (const food of part.foods) {
        const n = await per100(food.name);
        kcal += (n.kcal! * food.grams) / 100;
        protein += (n.protein! * food.grams) / 100;
      }
    }
    expect(Math.abs(diary.entries[0].totals.kcal! - kcal) / kcal).toBeLessThan(0.01);
    expect(Math.abs(diary.entries[0].totals.protein! - protein) / protein).toBeLessThan(0.01);
  });

  it("a person without targets gets null targets; one with partial targets gets only those", async () => {
    const [ana, bo] = await household("Ana", "Bo");
    await updatePerson(ana, { macroTargets: { protein: 100 } });
    await quickLog({ person: bo, date: TUE, text: "a banana" });
    const b = await getDiary(TUE, bo);
    expect(b.targets).toBeNull();
    expect(b.day.totals.kcal).toBeGreaterThan(0);
    expect((await getDiary(TUE, ana)).targets).toEqual({ protein: 100 });
    // Clearing targets makes them null again.
    await updatePerson(ana, { macroTargets: null });
    expect((await getDiary(TUE, ana)).targets).toBeNull();
  });

  it("the diary defaults to the primary person", async () => {
    const [, bo] = await household("Ana", "Bo");
    await updatePerson(bo, { isPrimary: true });
    expect((await getDiary(TUE)).person).toBe(bo);
  });
});

describe("phase 7: estimates and the quick log call budget", () => {
  it("1 AI call when FDC finds no match; labeled estimate; never counted as zero; repeat makes 0/0", async () => {
    const [ana, bo] = await household("Ana", "Bo");
    const text = "zzqx mystery stew from the food truck";
    const d = await quickLog({ person: ana, date: TUE, text });
    expect(callCounters.ai.count()).toBe(1);
    expect(d.entries[0].isEstimate).toBe(true);
    expect(d.entries[0].parts.every((p) => p.estimate)).toBe(true);
    expect(d.entries[0].totals.kcal).toBeGreaterThan(0);
    expect(d.day.isEstimate).toBe(true);
    expect(d.week[6].isEstimate).toBe(true);
    resetCallCounters();
    await quickLog({ person: ana, date: TUE, text });
    await quickLog({ person: bo, date: WED, text: "ZZQX Mystery stew from the food truck  " });
    expect(counts()).toEqual({ ai: 0, nutrition: 0 });
    expect((await getDiary(TUE, ana)).entries).toHaveLength(2);
  });

  it("one unmatched ingredient makes that whole dish an estimate; the other dish keeps USDA values", async () => {
    const [ana] = await household("Ana");
    mockAi.setResponse("quick-log", {
      dishes: [
        {
          name: "egg sandwich",
          ingredients: [
            { name: "egg", grams: 50, query: "egg whole raw" },
            { name: "zzqx sauce", grams: 20, query: "zzqx sauce" },
          ],
          estimate: { kcal: 321, protein: 11, carbs: 30, fat: 15, fiber: 1 },
        },
        { name: "banana", ingredients: [{ name: "banana", grams: 120, query: "banana raw" }], estimate: { kcal: 999, protein: 9, carbs: 9, fat: 9, fiber: 9 } },
      ],
    });
    const d = await quickLog({ person: ana, date: TUE, text: "egg sandwich and a banana" });
    expect(d.entries[0].parts.map((p) => p.estimate)).toEqual([true, false]);
    const banana = await per100("banana");
    expect(d.entries[0].totals.kcal).toBe(Math.round(321 + (banana.kcal! * 120) / 100));
    expect(d.entries[0].isEstimate).toBe(true);
  });

  it("FDC down: still exactly 1 AI call, estimate kept", async () => {
    const [ana] = await household("Ana");
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(mockNutritionTransport, "search").mockRejectedValue(new Error("down"));
    vi.spyOn(mockNutritionTransport, "foods").mockRejectedValue(new Error("down"));
    const d = await quickLog({ person: ana, date: TUE, text: "2 eggs and a banana" });
    expect(callCounters.ai.count()).toBe(1);
    expect(d.entries[0].isEstimate).toBe(true);
  });

  it("FDC only for uncached ingredients: a new text naming known foods makes 1 AI and 0 FDC calls", async () => {
    const [ana] = await household("Ana");
    await quickLog({ person: ana, date: TUE, text: "2 eggs" });
    const first = counts();
    expect(first.ai).toBe(1);
    expect(first.nutrition).toBeGreaterThan(0);
    resetCallCounters();
    await quickLog({ person: ana, date: TUE, text: "3 eggs" });
    expect(counts()).toEqual({ ai: 1, nutrition: 0 });
  });

  it("5 identical quick logs at the same time make 1 AI call", async () => {
    const [ana] = await household("Ana");
    await Promise.all(Array.from({ length: 5 }, () => quickLog({ person: ana, date: TUE, text: "an apple and milk" })));
    expect(callCounters.ai.count()).toBe(1);
    expect((await getDiary(TUE, ana)).entries).toHaveLength(5);
  });

  it("invalid AI answers: one retry, then a clear error and nothing saved; a later good answer works", async () => {
    const [ana] = await household("Ana");
    mockAi.queueResponses("quick-log", { dishes: [{ name: 5 }] }, { wrong: true });
    await expect(quickLog({ person: ana, date: TUE, text: "soup" })).rejects.toThrow(AiError);
    expect(callCounters.ai.count()).toBe(2);
    expect(await (await getDb()).select().from(intakeLogs)).toEqual([]);
    // Negative or absurd estimates are refused by the schema.
    mockAi.queueResponses(
      "quick-log",
      { dishes: [{ name: "x", ingredients: [], estimate: { kcal: -5, protein: 0, carbs: 0, fat: 0, fiber: 0 } }] },
      { dishes: [{ name: "x", ingredients: [], estimate: { kcal: 1e9, protein: 0, carbs: 0, fat: 0, fiber: 0 } }] },
    );
    await expect(quickLog({ person: ana, date: TUE, text: "more soup" })).rejects.toThrow(AiError);
    const ok = await quickLog({ person: ana, date: TUE, text: "soup" });
    expect(ok.entries).toHaveLength(1);
  });

  it("removing an entry and editing servings keeps the day equal to the sum", async () => {
    const [ana] = await household("Ana");
    await quickLog({ person: ana, date: TUE, text: "2 eggs" });
    await quickLog({ person: ana, date: TUE, text: "a banana" });
    let d = await quickLog({ person: ana, date: TUE, text: "zzqx mystery stew" });
    const [eggs, , stew] = d.entries;
    d = await setServings(stew.id, 0.5);
    expectDaySums(d);
    expect(d.entries[2].totals.kcal).toBe(Math.round(stew.totals.kcal! * 0.5));
    d = await setServings(eggs.id, 2);
    expectDaySums(d);
    d = await removeEntry(eggs.id);
    expectDaySums(d);
    expect(d.entries).toHaveLength(2);
  });
});

describe("phase 7: hard rules and no instructions", () => {
  const SNEAKY = ["pesto", "fish sauce", "worcestershire", "ghee", "tahini", "shrimp", "peanut"];

  it("a meal breaking someone's rules can't be added to their diary, and is hidden if rules change", async () => {
    const [ana, bo] = await household("Ana", "Bo");
    const { dinner, lunch } = await week();
    await updateMeal(dinner, { attendees: [ana] });
    await updateMeal(lunch, { attendees: [ana] });
    await setDish(dinner, [["shrimp", 150, "shrimp raw"], ["fish sauce", 10, "fish sauce"], ["pesto", 30, "pesto"]], "Shrimp with pesto");
    await cookMeal(dinner);
    await addRules(bo, "shellfish", "allergy");
    await expect(setAte(dinner, [{ personId: ana, servings: 1 }, { personId: bo, servings: 1 }])).rejects.toThrow(/rules/);
    expect((await getDiary(TUE, bo)).entries).toEqual([]);

    await addRules(ana, "vegetarian", "diet");
    await addRules(ana, "tree nut", "allergy");
    const d = await getDiary(TUE, ana);
    expect(d.entries[0].title).toBe("A planned meal");
    const text = JSON.stringify(d).toLowerCase();
    for (const word of SNEAKY) expect(text, word).not.toContain(word);
  });

  it("'Ate it' does not log leftovers for a lunch eater whose rules the dinner breaks", async () => {
    const [ana, bo] = await household("Ana", "Bo");
    const { dinner, lunch } = await week();
    await updateMeal(dinner, { attendees: [ana] });
    await updateMeal(lunch, { attendees: [ana] });
    await cookMeal(dinner);
    await addRules(bo, "vegetarian", "diet");
    // Try to put Bo on the salmon leftovers after the dinner is cooked.
    await updateMeal(lunch, { attendees: [ana, bo] });
    const shown = at(await getPlanState(WEEK), 2, "lunch");
    expect(shown).toMatchObject({ state: "needs_pick", title: null });
    expect(JSON.stringify(shown).toLowerCase()).not.toContain("salmon");
    await expect(eatLeftovers(lunch)).rejects.toThrow(/no leftovers/);
    expect(JSON.stringify(await getDiary(WED, bo)).toLowerCase()).not.toContain("salmon");
    expect((await getDiary(WED, ana)).entries).toEqual([]);
  });

  it("nothing step-like or extra from the AI is stored; recipe-like text is refused before any call", async () => {
    const [ana] = await household("Ana");
    mockAi.setResponse("quick-log", {
      dishes: [
        {
          name: "Preheat the oven to 220C and roast for 25 minutes.",
          instructions: "Whisk the eggs, then fold in the cheese and bake until set.",
          ingredients: [{ name: "egg", grams: 100, query: "egg whole raw", method: "Beat well and fry in butter." }],
          estimate: { kcal: 150, protein: 12, carbs: 1, fat: 10, fiber: 0 },
        },
      ],
      steps: ["Chop the onion finely.", "Simmer for ten minutes."],
    });
    await quickLog({ person: ana, date: TUE, text: "an omelette" });
    const db = await getDb();
    const stored = JSON.stringify([
      await db.select().from(intakeLogs),
      await db.select().from(apiCache),
      await db.select().from(aiCalls),
    ]).toLowerCase();
    for (const word of ["preheat", "whisk", "fold in", "beat well", "chop the onion", "simmer"]) {
      expect(stored, word).not.toContain(word);
    }
    resetCallCounters();
    const recipe = "Chop the onion and fry it for 5 minutes. Add the rice and stir. Simmer for 20 minutes.";
    await expect(quickLog({ person: ana, date: TUE, text: recipe })).rejects.toThrow(/steps/);
    expect(callCounters.ai.count()).toBe(0);
  });
});
