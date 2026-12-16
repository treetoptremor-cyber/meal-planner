// Prep bowls: a lunch put together in code from this week's prepped food (plan §4 phase 11).
// A bowl is a base (a grain, or roasted vegetables) and a protein (a legume or a cooked
// protein), with a vegetable or pickle and a dressing or sauce when there is one. It only uses
// food that is ready and in date on the day, that there is enough of, and that everyone eating
// it may have, going by what went into each prep.
import { normalizeText } from "@/lib/cache/normalize";
import { LIBRARY_LIMITS } from "@/lib/library/types";
import { BOWL_GRAMS } from "@/lib/prep/table";
import { addDays } from "@/lib/pantry/amounts";
import { dishOf, findRow, portions, rulesFor, servingsOf, type Board, type Context, type MealRow } from "./board";
import { isSafe } from "./dish";
import { matchKey } from "./foods";
import { prepSafe, weekPreps, type WeekPrep } from "./preps";
import type { Dish } from "./types";

/** What one person gets of this prep in a bowl: the template's own figure, else a rough one. */
export const bowlPortion = (prep: Pick<WeekPrep, "kind" | "recipeName">, ctx: Context): number =>
  ctx.bowlGrams?.get(normalizeText(prep.recipeName)) ?? BOWL_GRAMS[prep.kind];

/** A lunch made of prepped food. */
export const isBowlRow = (row: Pick<MealRow, "slot" | "source" | "cardId">) =>
  row.slot === "lunch" && row.source === "prep" && row.cardId === null;

/** What two bowls have to differ in to be different bowls. */
export const bowlKey = (dish: Dish): string =>
  dish.ingredients
    .map((item) => matchKey(item.name))
    .sort()
    .join("|");

/** How much of each prep the week's other meals already take, in grams. */
function taken(prep: WeekPrep, row: MealRow, board: Board, ctx: Context): number {
  let grams = 0;
  for (const other of board.rows) {
    if (other.id === row.id || other.kind !== "idea" || other.status !== "planned") continue;
    const dish = dishOf(other, ctx);
    for (const item of dish?.ingredients ?? []) {
      if (item.grams !== null && prep.keys.includes(matchKey(item.name))) grams += item.grams * servingsOf(other, board, ctx);
    }
  }
  return grams;
}

const inTime = (prep: WeekPrep, date: string) => (!prep.from || prep.from <= date) && (!prep.until || prep.until >= date);

/** The week's preps a lunch on this day could put in a bowl, soonest to go off first. */
function available(row: MealRow, board: Board, ctx: Context): WeekPrep[] {
  if (row.slot !== "lunch" || (board.today && row.date < board.today)) return [];
  const skipped = new Set(board.leftOut ?? []);
  const rules = rulesFor(row, board, ctx);
  const eating = Math.max(1, portions(row, ctx));
  return weekPreps(board.week, ctx).filter((prep) => {
    if (skipped.has(prep.id) || prep.breakfast || prep.kind === "stock" || prep.kind === "other") return false;
    if (!inTime(prep, row.date) || !prepSafe(prep, rules, ctx)) return false;
    // Enough left for this lunch, where the weight is known.
    return prep.grams === null || prep.grams - taken(prep, row, board, ctx) + 0.5 >= bowlPortion(prep, ctx) * eating;
  });
}

/** "cooked brown rice" reads as "brown rice" in a title. */
const plain = (name: string) => name.replace(/^cooked\s+/i, "").trim();

function dishFor(parts: readonly WeekPrep[], ctx: Context): Dish {
  const names = parts.map((part) => plain(part.name));
  const list = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0];
  return {
    title: `Prep bowl: ${list}`.slice(0, LIBRARY_LIMITS.title),
    summary: "A bowl put together from what you've prepped. The amounts are rough.",
    cuisine: null,
    cookMinutes: 10,
    ingredients: parts.map((part) => {
      const grams = bowlPortion(part, ctx);
      return { name: part.name, qty: grams, unit: "g", grams, query: part.name };
    }),
    // What went into each prep stays with the bowl, so every later rule check sees it.
    extra: [...new Set(parts.flatMap((part) => part.texts))],
    partial: false,
    sourceUrl: null,
    sourceType: null,
  };
}

const MOST = 24;

/**
 * Every bowl that could be this lunch, best first: the food to use soonest first, and never
 * the same bowl as the lunch the day before or after.
 */
export function bowlsFor(row: MealRow, board: Board, ctx: Context): Dish[] {
  const preps = available(row, board, ctx);
  const of = (...kinds: WeekPrep["kind"][]) => preps.filter((prep) => kinds.includes(prep.kind));
  const bases = [...of("grain"), ...of("roasted_veg")];
  const proteins = of("legume", "protein");
  if (!bases.length || !proteins.length) return [];

  const around = new Set(
    [addDays(row.date, -1), addDays(row.date, 1)].flatMap((date) => {
      const other = [...board.rows, ...(board.nextMonday ? [board.nextMonday] : [])].find(
        (item) => item.slot === "lunch" && item.date === date && item.kind === "idea" && item.status !== "skipped",
      );
      const dish = other && isBowlRow(other) ? dishOf(other, ctx) : null;
      return dish ? [bowlKey(dish)] : [];
    }),
  );
  const rules = rulesFor(row, board, ctx);
  const bowls: Dish[] = [];
  const seen = new Set<string>();
  for (const protein of proteins) {
    for (const base of bases) {
      const vegetables = of("roasted_veg", "pickle", "ferment").filter((prep) => prep.id !== base.id);
      const dressings = of("dressing", "sauce");
      for (const vegetable of vegetables.length ? vegetables : [null]) {
        for (const dressing of dressings.length ? dressings : [null]) {
          if (bowls.length >= MOST) return bowls;
          const dish = dishFor([base, protein, ...(vegetable ? [vegetable] : []), ...(dressing ? [dressing] : [])], ctx);
          const key = bowlKey(dish);
          if (seen.has(key) || around.has(key) || !isSafe(dish, rules, ctx.preps)) continue;
          seen.add(key);
          bowls.push(dish);
        }
      }
    }
  }
  return bowls;
}

/** Whether a bowl already on a lunch can still be that lunch. */
export function bowlStillFits(row: MealRow, board: Board, ctx: Context): boolean {
  const dish = dishOf(row, ctx);
  if (!dish || !isBowlRow(row)) return false;
  const current = findRow(board, row.id) ?? row;
  return bowlsFor(current, board, ctx).some((bowl) => bowlKey(bowl) === bowlKey(dish));
}
