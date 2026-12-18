// Which library cards the planner may use, and the week's shortlist of them. Code narrows the
// library here (plan §4 phase 11) and the AI chooses from what is left, by card id. Nothing
// here makes a dish allowed: every card offered for a slot has passed `isSafe` for that slot.
import { DOESNT_KEEP, PACKS_WELL } from "@/lib/library/recipe";
import { isExtraCourse } from "@/lib/library/types";
import type { HardRule } from "@/lib/household/types";
import { addDays } from "@/lib/pantry/amounts";
import {
  awaitsNextWeek,
  dishOf,
  eatersOf,
  rulesFor,
  type Board,
  type CardRow,
  type Context,
  type MealRow,
} from "./board";
import { dishFromCard, isSafe } from "./dish";
import { sectionOf } from "./foods";
import { pantryUse, repeats, scoreDish, shapeOf, type Taste } from "./pick";
import { goalsFor, uncovered, usesPrep, type Goal } from "./preps";
import { tasteModel } from "./taste";
import type { Dish } from "./types";
import { dayName, weekday } from "./week";

/** How many cards of each kind the AI is shown for a week. */
export const DINNER_CARDS = 40;
export const LUNCH_CARDS = 15;
/** A card this quick can be a lunch of its own even if it is a dinner recipe. */
export const QUICK_MINUTES = 20;

/** A library card shown in this slot before, or just replaced by a re-plan. */
const RECENT_PENALTY = 30;
/** For using a prep no meal uses yet, which outweighs everything else, and for using one at all. */
export const PREP_WAITING = 1000;
export const PREP_USED = 20;

const tagged = (card: Pick<CardRow, "tags">, tag: string) =>
  card.tags.some((value) => value.trim().toLowerCase().replace(/’/g, "'") === tag);

export const doesntKeep = (card: Pick<CardRow, "tags"> | null | undefined) => !!card && tagged(card, DOESNT_KEEP);
export const packsWell = (card: Pick<CardRow, "tags"> | null | undefined) => !!card && tagged(card, PACKS_WELL);

/** A card the planner may choose by itself: read by the AI, a main, and not waiting to be sorted. */
export const plannable = (card: Pick<CardRow, "aiRead" | "ingredients" | "course" | "check">) =>
  card.aiRead && card.ingredients.length > 0 && !isExtraCourse(card.course) && !card.check;

export const forDinner = (card: CardRow) => plannable(card) && card.mealTypes.includes("dinner");

/** A quick library recipe for a lunch of its own: tagged lunch, or a dinner of 20 minutes or less. */
export const forLunch = (card: CardRow) =>
  plannable(card) &&
  (card.mealTypes.includes("lunch") ||
    (card.mealTypes.includes("dinner") && card.cookMinutes !== null && card.cookMinutes <= QUICK_MINUTES));

/**
 * What can be the lunch of a given row. A Monday lunch that is on its own only because there
 * was no Sunday before it takes any dinner recipe too, so a week the library covers needs
 * nothing written.
 */
export const forThisLunch = (card: CardRow, row: MealRow) => forLunch(card) || (row.fallback && forDinner(card));

/** True when the next day's lunch is, or is expected to be, this dinner's leftovers. */
export function beforeLeftovers(row: MealRow, board: Board, ctx: Context): boolean {
  if (row.slot !== "dinner") return false;
  const lunches = [...board.rows, ...(board.nextMonday ? [board.nextMonday] : [])];
  if (lunches.some((lunch) => lunch.kind === "leftover" && lunch.leftoverOf === row.id && lunch.status !== "skipped")) {
    return true;
  }
  return awaitsNextWeek(row, board, ctx);
}

/** True on the household's packed-lunch weekdays. */
export const packedOn = (date: string, ctx: Context) => (ctx.settings.packedLunchDays ?? []).includes(weekday(date));

/**
 * Whether cards are safe under a set of rules, worked out once per card and set: a library of
 * thousands is checked against a handful of different rule sets.
 */
function safetyCheck(ctx: Context) {
  const known = new Map<string, boolean>();
  const signatures = new Map<readonly HardRule[], string>();
  return (card: CardRow, rules: readonly HardRule[]) => {
    if (!rules.length) return true;
    let signature = signatures.get(rules);
    if (signature === undefined) {
      signature = JSON.stringify(rules.map((rule) => [rule.key, rule.terms]));
      signatures.set(rules, signature);
    }
    const key = `${card.id}|${signature}`;
    let safe = known.get(key);
    if (safe === undefined) {
      safe = isSafe(dishFromCard(card), rules, ctx.preps);
      known.set(key, safe);
    }
    return safe;
  };
}

/** Says whether a card may go in a slot, for everyone who would eat it. */
export function fitter(board: Board, ctx: Context) {
  const safe = safetyCheck(ctx);
  const rules = new Map<MealRow, HardRule[]>();
  const rulesOf = (row: MealRow) => {
    let found = rules.get(row);
    if (!found) {
      found = rulesFor(row, board, ctx);
      rules.set(row, found);
    }
    return found;
  };
  const learned = tasteModel(board, ctx);
  return (card: CardRow, row: MealRow): boolean => {
    if (learned.rejected(dishFromCard(card), card.id)) return false;
    if (row.slot === "dinner") {
      return forDinner(card) && !(doesntKeep(card) && beforeLeftovers(row, board, ctx)) && safe(card, rulesOf(row));
    }
    if (row.slot === "lunch") return forThisLunch(card, row) && safe(card, rulesOf(row));
    return plannable(card) && card.mealTypes.includes("breakfast") && safe(card, rulesOf(row));
  };
}

export type Fits = ReturnType<typeof fitter>;

export function tasteFor(row: MealRow, ctx: Context): Taste {
  const eating = new Set(eatersOf(row, ctx.people));
  const weekend = weekday(row.date) >= 5;
  return {
    preferences: ctx.people.filter((person) => eating.has(person.id)).map((person) => person.preferences),
    maxMinutes: weekend ? ctx.settings.maxCookMinutesWeekend : ctx.settings.maxCookMinutesWeekday,
  };
}

/**
 * What learned taste adds to a dish's score in a slot. The dinner set aside for something
 * different ranks dishes by being new instead. Breakfasts repeat by design, so only lunches
 * and dinners rest after being had.
 */
export function learnedScore(dish: Dish, cardId: number | null, row: MealRow, board: Board, ctx: Context): number {
  const learned = tasteModel(board, ctx);
  if (row.slot === "breakfast") return learned.liking(dish, cardId);
  const liking = row.id === board.explore ? learned.novelty(dish, cardId) : learned.liking(dish, cardId);
  return liking - learned.restPenalty(dish, cardId, row.date);
}

/** Lunches and dinners of this week that have their own dish, apart from the ones given. */
export const decided = (board: Board, ctx: Context, except: ReadonlySet<MealRow>) =>
  board.rows.flatMap((row) => {
    const dish = row.kind === "idea" && row.slot !== "breakfast" && !except.has(row) ? dishOf(row, ctx) : null;
    return dish ? [{ row, dish }] : [];
  });

const dinnerDish = (board: Board, ctx: Context, date: string): Dish | null => {
  const row = [board.previousSunday, ...board.rows].find((item) => item?.slot === "dinner" && item.date === date);
  return row ? dishOf(row, ctx) : null;
};

/**
 * How good a card is for one slot: the pantry and use-by dates, preferences and the time limit,
 * preps it would use, recent weeks, and what is on either side of it.
 */
export function scorer(row: MealRow, board: Board, ctx: Context, recent: ReadonlySet<number> = new Set()) {
  const taste = tasteFor(row, ctx);
  const pantry = pantryUse(ctx.pantry, board.week);
  const goals = goalsFor(board, ctx);
  const waiting = new Set(uncovered(goals, board, ctx, new Set([row])));
  const open = goals.filter((goal: Goal) => goal.open(row));
  const neighbors =
    row.slot === "dinner"
      ? [addDays(row.date, -1), addDays(row.date, 1)].map((date) => dinnerDish(board, ctx, date))
      : [dinnerDish(board, ctx, row.date)];
  return (card: CardRow): number => {
    const dish = dishFromCard(card);
    const preps = open
      .filter((goal) => usesPrep(dish, goal))
      .reduce((sum, goal) => sum + (waiting.has(goal) ? PREP_WAITING : PREP_USED), 0);
    const repeated = neighbors.reduce((sum, near) => sum + repeats(near ? shapeOf(near) : null, shapeOf(dish)), 0);
    const lunchBonus = row.slot === "lunch" && card.mealTypes.includes("lunch") ? 10 : 0;
    return (
      scoreDish(dish, taste, pantry) +
      learnedScore(dish, card.id, row, board, ctx) +
      preps +
      lunchBonus -
      repeated * 15 -
      (recent.has(card.id) ? RECENT_PENALTY : 0)
    );
  };
}

/** The cards that may go in a slot, best first, leaving out `taken`. */
export function rankFor(
  row: MealRow,
  cards: readonly CardRow[],
  board: Board,
  ctx: Context,
  fits: Fits,
  options: { taken?: ReadonlySet<number>; recent?: ReadonlySet<number> } = {},
): { card: CardRow; score: number }[] {
  const score = scorer(row, board, ctx, options.recent);
  return cards
    .filter((card) => !options.taken?.has(card.id) && fits(card, row))
    .map((card) => ({ card, score: score(card) }))
    .sort((a, b) => b.score - a.score || a.card.id - b.card.id);
}

/** Each slot keeps its best few, so a day with strict eaters isn't left with nothing to offer. */
const KEPT_PER_SLOT = 4;
/** How many dinners beyond the open days must be left before recent ones are held back. */
const SPARE_DINNERS = 3;

/**
 * The dinner cards without those had in the last two weeks, as long as enough are left to fill
 * the open days with some to spare. A recipe that uses up a prep is never held back.
 */
function withoutResting(
  rows: readonly MealRow[],
  cards: readonly CardRow[],
  board: Board,
  ctx: Context,
  fits: Fits,
): readonly CardRow[] {
  const learned = tasteModel(board, ctx);
  const goals = goalsFor(board, ctx);
  const rested = cards.filter((card) => {
    const dish = dishFromCard(card);
    return goals.some((goal) => usesPrep(dish, goal)) || !rows.some((row) => learned.resting(dish, card.id, row.date));
  });
  if (rested.length === cards.length) return cards;
  const enough = rows.every(
    (row) => rested.filter((card) => fits(card, row)).length >= rows.length + SPARE_DINNERS,
  );
  return enough ? rested : cards;
}

function narrow(
  rows: readonly MealRow[],
  cards: readonly CardRow[],
  limit: number,
  board: Board,
  ctx: Context,
  fits: Fits,
  recent: ReadonlySet<number>,
): CardRow[] {
  const best = new Map<number, { card: CardRow; score: number }>();
  const perRow = rows.map((row) => {
    const ranked = rankFor(row, cards, board, ctx, fits, { recent });
    for (const entry of ranked) {
      const found = best.get(entry.card.id);
      if (!found || found.score < entry.score) best.set(entry.card.id, entry);
    }
    return ranked;
  });
  const kept = new Map<number, CardRow>();
  for (let place = 0; place < KEPT_PER_SLOT; place++) {
    for (const ranked of perRow) {
      const entry = ranked[place];
      if (entry && kept.size < limit) kept.set(entry.card.id, entry.card);
    }
  }
  const all = [...best.values()].sort((a, b) => b.score - a.score || a.card.id - b.card.id);
  for (const { card } of all) {
    if (kept.size >= limit) break;
    kept.set(card.id, card);
  }
  return all.filter(({ card }) => kept.has(card.id)).map(({ card }) => card);
}

export interface Shortlist {
  /** Best first. */
  dinner: CardRow[];
  lunch: CardRow[];
}

/**
 * The week's shortlist: up to 40 dinner cards and 15 lunch cards, each safe for at least one
 * of the slots it could fill. `taken` are cards already on the week in meals that stay.
 */
export function shortlistFor(
  dinners: readonly MealRow[],
  lunches: readonly MealRow[],
  board: Board,
  ctx: Context,
  fits: Fits,
  options: { recent?: ReadonlySet<number>; taken?: ReadonlySet<number> } = {},
): Shortlist {
  const cards = [...ctx.cards.values()].sort((a, b) => a.id - b.id);
  const recent = options.recent ?? new Set<number>();
  const free = cards.filter((card) => !options.taken?.has(card.id));
  return {
    dinner: dinners.length
      ? narrow(dinners, withoutResting(dinners, free.filter(forDinner), board, ctx, fits), DINNER_CARDS, board, ctx, fits, recent)
      : [],
    lunch: lunches.length ? narrow(lunches, cards.filter(forLunch), LUNCH_CARDS, board, ctx, fits, recent) : [],
  };
}

/** A card as the AI sees it: short enough that forty of them make a small question. */
export interface CardLine {
  id: number;
  title: string;
  main: string[];
  cuisine: string | null;
  minutes: number | null;
  tags: string[];
  /** The preps it uses, by name. */
  preps?: string[];
  /** Days it can't go on, because of who is eating. */
  not_on?: string[];
  /** How it has gone before, such as "loved" or "had within a week". */
  history?: string;
}

export function cardLine(card: CardRow, rows: readonly MealRow[], board: Board, ctx: Context, fits: Fits): CardLine {
  const dish = dishFromCard(card);
  const main = dish.ingredients.filter((item) => !["spices", "oils_condiments"].includes(sectionOf(item.name)));
  const preps = goalsFor(board, ctx)
    .filter((goal) => usesPrep(dish, goal))
    .map((goal) => goal.name);
  const not = [...new Set(rows.filter((row) => !fits(card, row)).map((row) => dayName(row.date)))];
  const history = tasteModel(board, ctx).note(dish, card.id, board.week);
  return {
    id: card.id,
    title: card.title,
    main: (main.length ? main : dish.ingredients).slice(0, 5).map((item) => item.name),
    cuisine: card.cuisine,
    minutes: card.cookMinutes,
    tags: card.tags.slice(0, 6),
    ...(preps.length > 0 && { preps }),
    ...(not.length > 0 && { not_on: not }),
    ...(history && { history }),
  };
}
