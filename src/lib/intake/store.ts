import { mine } from "@/lib/auth/current-user";
// The diary: what each person ate, day by day.
import { and, asc, between, eq, inArray } from "drizzle-orm";
import { isDeepStrictEqual } from "node:util";
import { getAi } from "@/lib/adapters/ai";
import { getNutrition } from "@/lib/adapters/nutrition";
import { paintingPair } from "@/lib/art";
import { normalizeIngredientName } from "@/lib/cache/normalize";
import { getDb } from "@/lib/db";
import { intakeLogs, planMeals } from "@/lib/db/schema";
import { UserError } from "@/lib/errors";
import { listPeople } from "@/lib/household/store";
import type { Person } from "@/lib/household/types";
import { matchFoods, storedFoods, type FoodRow } from "@/lib/nutrition/engine";
import { computeMacros, lineFor, portionMacros } from "@/lib/nutrition/macros";
import { microTotals, type MicroLine } from "@/lib/nutrition/micros";
import { addDays } from "@/lib/pantry/amounts";
import { peopleAllowing } from "@/lib/plan/board";
import { isSafe } from "@/lib/plan/dish";
import { settled, type PrepBook } from "@/lib/prep/book";
import { loadPrepBook } from "@/lib/prep/load";
import { askQuickLog, readsLikeSteps } from "./quick";
import { averageTotals, quickMacros, scaled, sumTotals } from "./totals";
import type { DaySummary, DiaryState, EntryView } from "./types";

type Row = typeof intakeLogs.$inferSelect;

/** The ingredients an entry is made of. */
const itemsOf = (row: Row): { name: string; query: string }[] =>
  row.dish?.counted ?? row.dish?.ingredients ?? row.parts?.flatMap((part) => part.items) ?? [];

const weekOf = async (personId: number, date: string) =>
  (await getDb())
    .select()
    .from(intakeLogs)
    .where(mine(intakeLogs, and(eq(intakeLogs.personId, personId), between(intakeLogs.date, addDays(date, -6), date))))
    .orderBy(asc(intakeLogs.date), asc(intakeLogs.id));

async function foodsFor(rows: Row[]): Promise<Map<string, FoodRow>> {
  const keys = rows.flatMap((row) => itemsOf(row).map((item) => normalizeIngredientName(item.name)));
  return storedFoods([...new Set(keys)], getNutrition().mode, await getDb());
}

/** Works an entry out from the food matches as they are now, so a corrected match counts. */
function resolve(row: Row, foods: Map<string, FoodRow>, person: Person, preps: PrepBook) {
  const per100g = (name: string) => foods.get(normalizeIngredientName(name))?.nutrients ?? null;
  if (row.parts) {
    const { macros, estimated } = quickMacros(row.parts, per100g);
    return {
      macros,
      isEstimate: estimated.some(Boolean),
      view: {
        source: row.parts.some((part) => part.barcode) ? ("scan" as const) : ("quick" as const),
        title: row.text,
        parts: row.parts.map((part, index) => ({
          name: part.name,
          estimate: estimated[index],
          foods: part.items.map(({ name, grams }) => ({ name, grams })),
        })),
        note: null,
      },
    };
  }
  const dish = row.dish!;
  const items = dish.counted ?? dish.ingredients;
  const macros = portionMacros(computeMacros(items.map((item) => lineFor(item, foods.get(normalizeIngredientName(item.name))))), dish.portionFactor);
  // A dish that breaks this person's rules is not named, even in their own history (plan §3.2).
  const hidden = !isSafe(dish, person.hardRules, preps);
  return {
    macros,
    isEstimate: false,
    view: {
      source: "meal" as const,
      title: hidden ? "A planned meal" : row.text,
      parts: [],
      note: hidden
        ? `Its name is hidden because it doesn't fit ${person.name}'s rules.`
        : dish.partial
          ? "Its ingredient list may be incomplete, so the totals may be low."
          : null,
    },
    hidden,
  };
}

/** What an entry adds to the day's micronutrients. */
function microLines(row: Row, foods: Map<string, FoodRow>, estimated: readonly boolean[]) {
  const items = row.parts
    ? row.parts.flatMap((part, index) => (estimated[index] ? [] : part.items))
    : (row.dish!.counted ?? row.dish!.ingredients);
  return items.map((item): MicroLine => {
    const food = foods.get(normalizeIngredientName(item.name));
    const { grams } = lineFor(item, food);
    return { grams: grams === null ? null : grams * (row.dish?.portionFactor ?? 1) * row.servings, nutrients: food?.allNutrients ?? null };
  });
}

function summarize(date: string, entries: EntryView[]): DaySummary {
  return {
    date,
    entries: entries.length,
    totals: sumTotals(entries.map((entry) => entry.totals)),
    isEstimate: entries.some((entry) => entry.isEstimate),
    partial: entries.some((entry) => entry.uncounted.length > 0 || entry.incomplete.length > 0),
  };
}

/** One person's day and the week up to it. An unknown or missing person gives the primary one. */
export async function getDiary(date: string, personId?: number): Promise<DiaryState> {
  const people = await listPeople();
  const person = people.find((item) => item.id === personId) ?? people.find((item) => item.isPrimary) ?? people[0];
  const dates = [-6, -5, -4, -3, -2, -1, 0].map((days) => addDays(date, days));

  const db = await getDb();
  const rows = person ? await weekOf(person.id, date) : [];
  const foods = await foodsFor(rows);
  const preps = settled(await loadPrepBook(db));
  const mealIds = rows.flatMap((row) => (row.planMealId === null ? [] : [row.planMealId]));
  const columns = { id: planMeals.id, slot: planMeals.slot, allowed: planMeals.allowed, dinner: planMeals.leftoverOf };
  const mealsOf = async (ids: number[]) =>
    new Map(ids.length ? (await db.select(columns).from(planMeals).where(mine(planMeals, inArray(planMeals.id, ids)))).map((meal) => [meal.id, meal]) : []);
  const meals = await mealsOf(mealIds);
  // Leftovers were agreed to with the dinner they come from.
  const dinners = await mealsOf([...meals.values()].flatMap((meal) => meal.dinner ?? []));

  const views: { date: string; entry: EntryView }[] = [];
  for (const row of rows) {
    const meal = row.planMealId === null ? undefined : meals.get(row.planMealId);
    const allowed = (meal?.dinner ? dinners.get(meal.dinner) : meal)?.allowed ?? [];
    const { macros, isEstimate, view, hidden } = resolve(row, foods, peopleAllowing([person!], allowed)[0], preps);
    if (row.isEstimate !== isEstimate || !isDeepStrictEqual(row.macros, macros)) {
      await db.update(intakeLogs).set({ macros, isEstimate }).where(mine(intakeLogs, eq(intakeLogs.id, row.id)));
    }
    const uncounted = [...macros.unmatched, ...macros.unknownGrams];
    const entry: EntryView = {
      ...view,
      id: row.id,
      slot: meal?.slot ?? null,
      // Nor does its painting.
      painting: paintingPair({ slot: meal?.slot ?? "breakfast", ...(!hidden && { title: row.text, ingredients: row.dish?.ingredients }) }),
      ...(row.planExtraId !== null && { extra: true as const }),
      servings: row.servings,
      totals: scaled(macros.totals, row.servings),
      isEstimate,
      // A hidden meal doesn't give away its ingredients either.
      uncounted: hidden && uncounted.length ? ["some ingredients"] : uncounted,
      incomplete: macros.incomplete,
    };
    views.push({ date: row.date, entry });
  }

  const onDate = rows.filter((row) => row.date === date);
  const estimatedParts = (row: Row) =>
    row.parts ? quickMacros(row.parts, (name) => foods.get(normalizeIngredientName(name))?.nutrients ?? null).estimated : [];
  const micros = microTotals(
    onDate.flatMap((row) => microLines(row, foods, estimatedParts(row))),
    onDate.some((row) => estimatedParts(row).some(Boolean)),
  );

  const on = (day: string) => views.filter((view) => view.date === day).map((view) => view.entry);
  const week = dates.map((day) => summarize(day, on(day)));
  return {
    date,
    person: person?.id ?? null,
    people: people.map(({ id, name, isPrimary }) => ({ id, name, isPrimary })),
    targets: person?.macroTargets && Object.keys(person.macroTargets).length ? person.macroTargets : null,
    entries: on(date),
    day: week[6],
    micros,
    week,
    average: averageTotals(week.filter((day) => day.entries > 0).map((day) => day.totals)),
    needsLookup: rows.some((row) => itemsOf(row).some((item) => !foods.has(normalizeIngredientName(item.name)))),
    aiMock: getAi().mode === "mock",
    nutritionMock: getNutrition().mode === "mock",
  };
}

async function requirePerson(id: number): Promise<Person> {
  const person = (await listPeople()).find((item) => item.id === id);
  if (!person) throw new UserError("That person is no longer in the household.", 404);
  return person;
}

/** One AI call at most; FoodData Central only for ingredients not looked up before. */
export async function quickLog({ person, date, text }: { person: number; date: string; text: string }): Promise<DiaryState> {
  const eater = await requirePerson(person);
  if (readsLikeSteps(text)) throw new UserError("That reads like cooking steps. Just name what you ate.");
  const words = text.replace(/[\p{Cc}\p{Cs}\s]+/gu, " ").trim();
  const parts = await askQuickLog(words);
  if (!parts.length) throw new UserError("Couldn't find any food in that. Try naming what you ate.");
  // A lookup that fails leaves the estimate standing; it never costs a second AI call.
  const { foods } = await matchFoods(parts.flatMap((part) => part.items));
  const { macros, estimated } = quickMacros(parts, (name) => foods.get(normalizeIngredientName(name))?.nutrients ?? null);
  await (await getDb()).insert(intakeLogs).values({
    personId: eater.id,
    date,
    text: words,
    servings: 1,
    macros,
    isEstimate: estimated.some(Boolean),
    parts,
  });
  return getDiary(date, eater.id);
}

const gone = () => new UserError("That entry is no longer in your notes.", 404);

export async function setServings(id: number, servings: number): Promise<DiaryState> {
  const [row] = await (await getDb()).update(intakeLogs).set({ servings }).where(mine(intakeLogs, eq(intakeLogs.id, id))).returning();
  if (!row) throw gone();
  return getDiary(row.date, row.personId);
}

export async function removeEntry(id: number): Promise<DiaryState> {
  const [row] = await (await getDb()).delete(intakeLogs).where(mine(intakeLogs, eq(intakeLogs.id, id))).returning();
  if (!row) throw gone();
  return getDiary(row.date, row.personId);
}

/** Looks up the foods in this week of the diary that have no match recorded. No AI call. */
export async function lookUpDiary(date: string, personId: number): Promise<DiaryState> {
  const person = await requirePerson(personId);
  const rows = await weekOf(person.id, date);
  const known = await foodsFor(rows);
  const missing = rows.flatMap(itemsOf).filter((item) => !known.has(normalizeIngredientName(item.name)));
  const { failed } = await matchFoods(missing);
  if (failed.size) throw new UserError("Couldn't reach FoodData Central. Please try again.", 502);
  return getDiary(date, person.id);
}
