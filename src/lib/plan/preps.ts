// "Plan around my preps": which prepped food a week is built to use up, which meals may take
// each one, and what the week view says about it. Pure functions. Nothing here ever makes a
// dish allowed: it only chooses among dishes that already pass the hard-rule check.
import { findViolations } from "@/lib/household/match";
import type { HardRule } from "@/lib/household/types";
import { addDays, formatDate } from "@/lib/pantry/amounts";
import { contentsOf, insideOf } from "@/lib/prep/book";
import type { PrepKind } from "@/lib/prep/types";
import { batchesOf, outputOf } from "@/lib/prep/week";
import { dishOf, rulesFor, type Board, type Context, type MealRow } from "./board";
import { keysOf } from "./cover";
import { matchKey } from "./foods";
import { allocate, isPrepped, type Need, type Stocked } from "./shopping";
import type { Dish, WeekPrepView } from "./types";

export interface WeekPrep {
  /** The batch it comes from. */
  id: number;
  name: string;
  status: "made" | "planned";
  /** The food keys it stands in for. */
  keys: string[];
  grams: number | null;
  /** The first and last day it can be eaten. Null: no limit. */
  from: string | null;
  until: string | null;
  /** Every word of what is in it. */
  texts: string[];
  /** In the freezer, where it keeps for months. */
  frozen: boolean;
  /** What the template was called. */
  recipeName: string;
  kind: PrepKind;
  /** Made for breakfast: its servings fill mornings. */
  breakfast: boolean;
  /** What one serving weighs, for a breakfast. */
  portionGrams: number | null;
}

/** What one serving of a breakfast batch weighs, or null when that isn't known. */
const portionOf = (breakfast: boolean | undefined, portions: number | null | undefined, grams: number | null) =>
  breakfast && portions && portions > 0 && grams ? grams / portions : null;

const weekEnd = (week: string) => addDays(week, 6);

/**
 * Prepped food this week could eat: what is in the pantry, made by then and not past its use-by
 * date, and what is planned to be made this week.
 */
export function weekPreps(week: string, ctx: Context): WeekPrep[] {
  const found = new Map<number, WeekPrep>();
  for (const item of ctx.pantry) {
    const made = item.madeFrom;
    if (!isPrepped(item) || !made || (item.useBy && item.useBy < week)) continue;
    if (made.madeOn && made.madeOn > weekEnd(week)) continue;
    const same = found.get(made.batchId);
    if (same) {
      same.grams = same.grams === null || item.grams === null ? null : same.grams + item.grams;
      continue;
    }
    found.set(made.batchId, {
      id: made.batchId,
      name: item.name,
      status: "made",
      keys: keysOf(item),
      grams: item.grams,
      from: made.readyOn ?? null,
      until: item.useBy,
      texts: [item.name, made.recipeName, ...made.contents],
      frozen: item.category === "frozen",
      recipeName: made.recipeName,
      kind: made.kind,
      breakfast: !!made.breakfast,
      portionGrams: portionOf(made.breakfast, made.portions, made.yieldGrams),
    });
  }
  for (const batch of ctx.planned) {
    if (batch.week !== week) continue;
    const entry = outputOf(batch.recipe, batch.id, batch.prepDate);
    found.set(batch.id, {
      id: batch.id,
      name: entry.name,
      status: "planned",
      keys: keysOf(entry),
      grams: entry.grams,
      from: entry.from ?? null,
      until: entry.useBy ?? null,
      texts: [entry.name, ...contentsOf(batch.recipe, ctx.preps)],
      frozen: false,
      recipeName: batch.recipe.name,
      kind: batch.recipe.kind,
      breakfast: !!batch.recipe.breakfast,
      portionGrams: portionOf(batch.recipe.breakfast, batch.recipe.portions, batch.recipe.yieldGrams),
    });
  }
  return [...found.values()].sort(
    (a, b) => (a.until ?? "9999").localeCompare(b.until ?? "9999") || a.id - b.id,
  );
}

/** Whether people with these rules may eat it. */
export const prepSafe = (prep: Pick<WeekPrep, "name" | "texts">, rules: readonly HardRule[], ctx: Context): boolean =>
  !rules.length || !findViolations([...prep.texts, ...insideOf(prep.texts, [prep.name], ctx.preps)], rules).length;

/** The names of those whose rules it breaks. */
export const cannotEat = (prep: Pick<WeekPrep, "name" | "texts">, ctx: Context): string[] =>
  ctx.people.filter((person) => !prepSafe(prep, person.hardRules, ctx)).map((person) => person.name);

export interface Goal extends WeekPrep {
  /** It can be eaten on the meal's day, by everyone the meal must be safe for. */
  fits: (row: MealRow) => boolean;
  /** As `fits`, and the day hasn't passed: a new meal may be chosen to use it. */
  open: (row: MealRow) => boolean;
}

/**
 * The preps lunches and dinners are planned around. Breakfast batches are not here: their
 * servings fill the mornings through the breakfast rotation (see `breakfast.ts`).
 */
export function goalsFor(board: Board, ctx: Context): Goal[] {
  const skipped = new Set(board.leftOut ?? []);
  return weekPreps(board.week, ctx)
    .filter((prep) => !skipped.has(prep.id) && !prep.breakfast)
    .map((prep) => {
      const fits = (row: MealRow) =>
        row.slot !== "breakfast" &&
        (!prep.from || prep.from <= row.date) &&
        (!prep.until || prep.until >= row.date) &&
        prepSafe(prep, rulesFor(row, board, ctx), ctx);
      return { ...prep, fits, open: (row) => (!board.today || row.date >= board.today) && fits(row) };
    });
}

export const usesPrep = (dish: Dish, prep: Pick<WeekPrep, "keys">): boolean =>
  dish.ingredients.some((item) => prep.keys.includes(matchKey(item.name)));

/** The goals no meal uses in time, leaving out the meals about to be chosen. */
export function uncovered(goals: readonly Goal[], board: Board, ctx: Context, choosing: ReadonlySet<MealRow>): Goal[] {
  const meals = board.rows.flatMap((row) => {
    const dish = row.kind === "idea" && row.status !== "skipped" && !choosing.has(row) ? dishOf(row, ctx) : null;
    return dish ? [{ row, dish }] : [];
  });
  return goals.filter((goal) => !meals.some(({ row, dish }) => usesPrep(dish, goal) && goal.fits(row)));
}

export interface PrepUse {
  prepId: number;
  name: string;
  mealId: number;
}

/**
 * What the week view says: each prep, the meals that use it, and why any of it would go
 * unused. `needs` are the meals still to be cooked, `cooked` what cooked meals took.
 */
export function prepReport(
  board: Board,
  ctx: Context,
  needs: readonly Need[],
  cooked: readonly PrepUse[],
): { preps: WeekPrepView[]; byMeal: Map<number, string[]> } {
  const batches = batchesOf(board.week, ctx.planned);
  // A meal before the day something was made didn't have it.
  const made = ctx.pantry
    .filter(isPrepped)
    .map((item) => ({ ...item, from: item.madeFrom!.readyOn ?? item.madeFrom!.madeOn ?? null }));
  const { uses, left } = allocate(needs, batches.needs, made, batches.coming);
  const batchOf = (lot: Stocked) => lot.madeFrom!.batchId!;
  const taken: PrepUse[] = [
    ...cooked,
    ...uses.flatMap(({ lot, need }) =>
      need.ref === undefined ? [] : [{ prepId: batchOf(lot), name: lot.name, mealId: need.ref }],
    ),
  ];
  const byMeal = new Map<number, string[]>();
  for (const { mealId, name } of taken) byMeal.set(mealId, [...new Set([...(byMeal.get(mealId) ?? []), name])]);

  // A lunch of leftovers eats what its dinner took.
  for (const row of board.rows) {
    if (row.kind !== "leftover" || row.leftoverOf === null) continue;
    const from = byMeal.get(row.leftoverOf);
    if (from) byMeal.set(row.id, from);
  }

  const remaining = new Map<number, number>();
  for (const [lot, grams] of left) remaining.set(batchOf(lot), (remaining.get(batchOf(lot)) ?? 0) + grams);

  const skipped = new Set(board.leftOut ?? []);
  const preps = weekPreps(board.week, ctx).map((prep): WeekPrepView => {
    const mealIds = [...new Set(taken.filter((use) => use.prepId === prep.id).map((use) => use.mealId))];
    const meals = board.rows
      .filter((row) => mealIds.includes(row.id))
      .map((row) => ({ id: row.id, date: row.date, slot: row.slot }));
    const leftOut = skipped.has(prep.id);
    const spare = remaining.get(prep.id) ?? 0;
    // A few spoonfuls aren't worth mentioning.
    const leftGrams =
      meals.length && Number.isFinite(spare) && spare > Math.max(25, (prep.grams ?? 0) / 10) ? Math.round(spare) : null;
    return {
      id: prep.id,
      name: prep.name,
      status: prep.status,
      from: prep.from,
      until: prep.until,
      meals,
      leftOut,
      problem: meals.length || leftOut ? null : whyUnused(prep, board, ctx),
      leftGrams,
      expires: !!prep.until && prep.until <= weekEnd(board.week),
    };
  });
  return { preps, byMeal };
}

function whyUnused(prep: WeekPrep, board: Board, ctx: Context): string {
  if (prep.from && prep.from > weekEnd(board.week)) {
    return `Not ready until ${formatDate(prep.from)}, so no meal this week can use it.`;
  }
  const inTime = board.rows.filter(
    (row) => (!prep.from || prep.from <= row.date) && (!prep.until || prep.until >= row.date),
  );
  if (!inTime.length) return "No meal this week falls while it can be eaten.";
  if (inTime.every((row) => !prepSafe(prep, rulesFor(row, board, ctx), ctx))) {
    const who = cannotEat(prep, ctx).join(" and ") || "someone eating";
    return `No meal can safely use it: it isn't safe for ${who}.`;
  }
  return "No meal uses it yet. Swap a meal or re-plan to use it.";
}
