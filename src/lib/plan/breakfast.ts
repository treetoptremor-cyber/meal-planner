// Breakfast: a few options that rotate through the week's mornings. The user's own breakfasts
// and this week's prepped breakfasts come first; library cards tagged breakfast top them up to
// three, and the AI is asked (in the same call as the rest of the week) for any still missing.
// The AI is asked for options, not for seven mornings. Pure functions over rows in memory:
// nothing here makes a dish allowed, it only chooses among dishes that pass `isSafe`.
import { normalizeText } from "@/lib/cache/normalize";
import { findViolations } from "@/lib/household/match";
import type { HardRule } from "@/lib/household/types";
import { dishOf, eatersOf, portions, rulesFor, type Board, type Context, type MealRow } from "./board";
import { checkedTexts, dishFromCard, dishKey, insideDish, isSafe } from "./dish";
import { pantryUse, scoreDish, type Taste } from "./pick";
import { prepSafe, usesPrep, weekPreps, type WeekPrep } from "./preps";
import { putCard, putIdea, putPrep } from "./put";
import { plannable } from "./shortlist";
import { tasteModel } from "./taste";
import type { Dish, MealSource } from "./types";

/** How many options the rotation aims for. */
export const BREAKFAST_OPTIONS = 3;
/** Rows standing for an option the AI is asked to think of, not for a morning. */
const PSEUDO_BASE = -1000;
export const isPseudo = (row: Pick<MealRow, "id">) => row.id <= PSEUDO_BASE;

export interface Option {
  key: string;
  dish: Dish;
  cardId: number | null;
  source: MealSource;
  /** Stored spare ideas, for an option the AI thought of. */
  alternates: Dish[];
  /** The batch it is made from, if it is a prepped breakfast. */
  prep: WeekPrep | null;
  /** One the user chose, or a prepped one. */
  mine: boolean;
  order: number;
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** A batch's servings as a dish: the prepped food itself, one serving's weight of it. */
export function prepDish(prep: WeekPrep): Dish {
  const grams = Math.round(prep.portionGrams ?? 0) || null;
  return {
    title: capital(prep.recipeName.trim() || prep.name),
    summary: "Made ahead in a batch.",
    cuisine: null,
    cookMinutes: 5,
    ingredients: [{ name: prep.name, qty: grams, unit: grams ? "g" : null, grams, query: prep.name }],
    extra: [],
    partial: false,
    sourceUrl: null,
    sourceType: null,
  };
}

/** The breakfast batches this week is planned around. */
export function breakfastPreps(board: Board, ctx: Context): WeekPrep[] {
  const skipped = new Set(board.leftOut ?? []);
  return weekPreps(board.week, ctx).filter((prep) => prep.breakfast && !skipped.has(prep.id) && prep.portionGrams);
}

const cardOption = (id: number, ctx: Context, order: number, mine: boolean): Option | null => {
  const card = ctx.cards.get(id);
  if (!card || !card.ingredients.length) return null;
  const dish = dishFromCard(card);
  return { key: dishKey(dish, id), dish, cardId: id, source: "library", alternates: [], prep: null, mine, order };
};

/** The user's own breakfasts, in the order they were added, then this week's prepped ones. */
export function userOptions(board: Board, ctx: Context): Option[] {
  const own = ctx.settings.myBreakfasts.flatMap((id, index) => cardOption(id, ctx, index, true) ?? []);
  const preps = breakfastPreps(board, ctx).map((prep, index): Option => {
    const dish = prepDish(prep);
    return { key: dishKey(dish, null), dish, cardId: null, source: "prep", alternates: [], prep, mine: true, order: 1000 + index };
  });
  return [...own, ...preps];
}

/** Library cards tagged breakfast that aren't already among `skip`. */
export function libraryOptions(ctx: Context, skip: readonly Option[]): Option[] {
  const taken = new Set(skip.map((option) => option.key));
  return [...ctx.cards.values()]
    .filter((card) => card.mealTypes.includes("breakfast") && plannable(card))
    .sort((a, b) => a.id - b.id)
    .flatMap((card, index) => cardOption(card.id, ctx, 2000 + index, false) ?? [])
    .filter((option) => !taken.has(option.key));
}

/** Who a dish isn't safe for, and why: "Ana: Sesame (tahini)". Empty when it is safe for all. */
export function whyNot(dish: Dish, ctx: Context): string[] {
  return ctx.people.flatMap((person) => {
    if (!person.hardRules.length) return [];
    if (dish.partial || !dish.ingredients.length) {
      return [`${person.name}: its ingredients can't be checked against ${person.name}'s rules`];
    }
    return findViolations([...checkedTexts(dish), ...insideDish(dish, ctx.preps)], person.hardRules).map(
      ({ rule, term }) => `${person.name}: ${rule.label} (${term})`,
    );
  });
}

/** The same, for the people eating one morning. */
export function whyNotFor(dish: Dish, row: MealRow, ctx: Context): string[] {
  const eating = new Set(eatersOf(row, ctx.people));
  return whyNot(dish, { ...ctx, people: ctx.people.filter((person) => eating.has(person.id)) });
}

const tasteFor = (row: MealRow, ctx: Context): Taste => ({
  preferences: ctx.people.filter((person) => eatersOf(row, ctx.people).includes(person.id)).map((person) => person.preferences),
  // Mornings are short: the weekday limit, whatever the day.
  maxMinutes: ctx.settings.maxCookMinutesWeekday,
});

const afterToday = (row: MealRow, board: Board) => !board.today || row.date >= board.today;

/** Whether the option can go on this morning: safe for who eats, ready, in date and in time. */
function suits(option: Option, row: MealRow, board: Board, ctx: Context, rules: readonly HardRule[]): boolean {
  if (!isSafe(option.dish, rules, ctx.preps)) return false;
  const { prep } = option;
  if (!prep) return true;
  return (
    afterToday(row, board) &&
    (!prep.from || prep.from <= row.date) &&
    (!prep.until || prep.until >= row.date) &&
    prepSafe(prep, rules, ctx)
  );
}

/** The grams of each batch still free once the mornings that already use it are counted. */
export function freeGrams(board: Board, ctx: Context, skip: ReadonlySet<MealRow>): Map<number, number> {
  const free = new Map<number, number>();
  for (const prep of breakfastPreps(board, ctx)) {
    let left = prep.grams ?? Number.POSITIVE_INFINITY;
    for (const row of board.rows) {
      if (row.slot !== "breakfast" || skip.has(row) || row.status !== "planned") continue;
      const dish = dishOf(row, ctx);
      if (dish && usesPrep(dish, prep)) left -= (prep.portionGrams ?? 0) * portions(row, ctx);
    }
    free.set(prep.id, left);
  }
  return free;
}

const fits = (option: Option, row: MealRow, ctx: Context, free: ReadonlyMap<number, number>) =>
  !option.prep || (free.get(option.prep.id) ?? 0) + 1e-6 >= (option.prep.portionGrams ?? 0) * portions(row, ctx);

/** Morning rows as they stand, in date order. */
const mornings = (board: Board) =>
  board.rows.filter((row) => row.slot === "breakfast").sort((a, b) => a.date.localeCompare(b.date));

/** The key of the breakfast a row has, if it has one that counts. */
const keyOfRow = (row: MealRow | undefined, ctx: Context): string | null => {
  if (!row || row.status === "skipped") return null;
  const dish = dishOf(row, ctx);
  return dish ? dishKey(dish, row.cardId) : null;
};

export interface BreakfastWork {
  /** Rows the AI is asked about: each stands for one option, not for a morning. */
  pseudo: MealRow[];
  /** The titles of the options already chosen, for the AI not to repeat. */
  titles: string[];
  /** Puts the options on the mornings. Call once the AI has answered for `pseudo`. */
  assign: () => void;
}

const sameOption = (a: Option, b: Option) => a.key === b.key || normalizeText(a.dish.title) === normalizeText(b.dish.title);

/**
 * Decides which options the rotation uses for the open mornings. Options the user chose and
 * prepped ones go first. With fewer than two that are safe for every morning, the library tops
 * up to three; any still missing become `pseudo` rows for the AI.
 */
export function planBreakfasts(
  rows: MealRow[],
  board: Board,
  ctx: Context,
  draft: (id: number, date: string) => MealRow,
  recent: ReadonlySet<number> = new Set(),
): BreakfastWork {
  const open = rows.filter((row) => row.slot === "breakfast").sort((a, b) => a.date.localeCompare(b.date));
  if (!open.length) return { pseudo: [], titles: [], assign: () => {} };
  const rulesOf = new Map(open.map((row) => [row, rulesFor(row, board, ctx)]));
  // Whether an option is safe decides how many options there are; a prep's dates only limit
  // which mornings it can fill, so they don't count here.
  const everyone = (option: Option) =>
    open.every((row) => {
      const rules = rulesOf.get(row)!;
      return isSafe(option.dish, rules, ctx.preps) && (!option.prep || prepSafe(option.prep, rules, ctx));
    });
  const usable = (option: Option) => open.some((row) => suits(option, row, board, ctx, rulesOf.get(row)!));

  const own = userOptions(board, ctx);
  let pool = own.filter(usable);
  let safe = pool.filter(everyone).length;
  let missing = 0;
  if (safe < 2) {
    const pantry = pantryUse(ctx.pantry, board.week);
    const taste = tasteFor(open[0], ctx);
    const learned = tasteModel(board, ctx);
    const topUp = libraryOptions(ctx, own)
      .filter((option) => everyone(option) && !learned.rejected(option.dish, option.cardId))
      .map((option) => ({
        option,
        score:
          scoreDish(option.dish, taste, pantry) +
          learned.liking(option.dish, option.cardId) -
          (option.cardId !== null && recent.has(option.cardId) ? 30 : 0),
      }))
      .sort((a, b) => b.score - a.score || a.option.order - b.option.order);
    for (const { option } of topUp) {
      if (safe >= BREAKFAST_OPTIONS) break;
      pool = [...pool, option];
      safe += 1;
    }
    missing = Math.max(0, BREAKFAST_OPTIONS - safe);
  }

  const union = [...new Set(open.flatMap((row) => eatersOf(row, ctx.people)))];
  const attendees = union.length === ctx.people.length ? null : union;
  const pseudo = Array.from({ length: missing }, (_, index) => ({
    ...draft(PSEUDO_BASE - index, board.week),
    attendees,
  }));

  return { pseudo, titles: pool.map((option) => option.dish.title), assign: () => rotate(open, board, ctx, pool, pseudo) };
}

/** The AI's answer for a pseudo row, as an option. */
const aiOption = (row: MealRow, order: number): Option | null =>
  row.idea
    ? {
        key: dishKey(row.idea, null),
        dish: row.idea,
        cardId: null,
        source: "ai",
        alternates: row.alternates,
        prep: null,
        mine: false,
        order,
      }
    : null;

/** Places options on the open mornings so that no two in a row match while another is safe. */
function rotate(open: MealRow[], board: Board, ctx: Context, pool: Option[], pseudo: MealRow[]): void {
  const options = [...pool];
  pseudo.forEach((row, index) => {
    const option = aiOption(row, 3000 + index);
    if (option && !options.some((other) => sameOption(other, option))) options.push(option);
  });
  const opening = new Set(open);
  const all = mornings(board);
  const free = freeGrams(board, ctx, opening);
  const used = new Map<string, number>();
  for (const row of all) {
    const key = opening.has(row) ? null : keyOfRow(row, ctx);
    if (key) used.set(key, (used.get(key) ?? 0) + 1);
  }
  const rules = new Map(open.map((row) => [row, rulesFor(row, board, ctx)]));
  const suiting = (row: MealRow) => options.filter((option) => suits(option, row, board, ctx, rules.get(row)!));

  const candidates = new Map(open.map((row) => [row, suiting(row)]));
  const fixed = (row: MealRow | undefined) => (row && !opening.has(row) ? keyOfRow(row, ctx) : null);
  // Searching every way to fill the open mornings (at most seven, a few options each) finds the
  // placement with the fewest repeats, which a morning-by-morning pick can't when a locked
  // morning sits further along. The first path tried is the preferred pick, so a cut-off search
  // still ends with a sensible week.
  const REPEAT = 10_000;
  const BUDGET = 200_000;
  let nodes = 0;
  let best: { score: number; picks: (Option | null)[] } | null = null;
  const picks: (Option | null)[] = [];
  const search = (index: number, total: number, last: string | null): void => {
    if (best && nodes > BUDGET) return;
    nodes += 1;
    if (index === open.length) {
      if (!best || total > best.score) best = { score: total, picks: [...picks] };
      return;
    }
    const row = open[index];
    const at = all.indexOf(row);
    const before = index > 0 && all[at - 1] === open[index - 1] ? last : fixed(all[at - 1]);
    const next = all[at + 1];
    // A morning right after this one that is not open (locked, cooked) won't be checked later.
    const after = fixed(next);
    const options = (candidates.get(row) ?? []).filter((option) => fits(option, row, ctx, free));
    const ranked = options
      .map((option) => ({
        option,
        gain:
          (option.prep ? 1000 : 0) +
          (option.mine ? 5 : 0) -
          (used.get(option.key) ?? 0) * 20 -
          option.order * 0.001 -
          (before === option.key ? REPEAT : 0) -
          (after === option.key ? REPEAT : 0),
      }))
      .sort((a, b) => b.gain - a.gain);
    if (!ranked.length) {
      picks.push(null);
      search(index + 1, total, null);
      picks.pop();
      return;
    }
    for (const { option, gain } of ranked) {
      used.set(option.key, (used.get(option.key) ?? 0) + 1);
      const portion = option.prep ? (option.prep.portionGrams ?? 0) * portions(row, ctx) : 0;
      if (option.prep) free.set(option.prep.id, (free.get(option.prep.id) ?? 0) - portion);
      picks.push(option);
      search(index + 1, total + gain, option.key);
      picks.pop();
      if (option.prep) free.set(option.prep.id, (free.get(option.prep.id) ?? 0) + portion);
      used.set(option.key, (used.get(option.key) ?? 0) - 1);
    }
  };
  search(0, 0, null);
  const chosen = (best as { picks: (Option | null)[] } | null)?.picks ?? [];
  open.forEach((row, index) => {
    const option = chosen[index];
    if (option) put(row, option);
  });
}

/** Puts an option's dish on a row, leaving its spare ideas alone. */
export function place(row: MealRow, option: Option): void {
  if (option.prep) putPrep(row, option.dish);
  else if (option.cardId !== null) putCard(row, { id: option.cardId, dish: option.dish });
  else putIdea(row, option.dish);
}

/** Puts an option on a row for the first time: its own spare ideas come with it. */
export function put(row: MealRow, option: Option): void {
  place(row, option);
  row.alternates = option.alternates;
  row.seen = [];
}

/**
 * Options for a swap of this one morning, best first: the user's own, prepped ones and library
 * cards tagged breakfast that are safe, not shown here before, and not the neighbors' breakfast.
 */
export function rankBreakfasts(row: MealRow, board: Board, ctx: Context): { option: Option; score: number }[] {
  const rules = rulesFor(row, board, ctx);
  const seen = new Set(row.seen);
  const all = mornings(board);
  const at = all.findIndex((other) => other.id === row.id);
  const around = new Set([keyOfRow(all[at - 1], ctx), keyOfRow(all[at + 1], ctx)]);
  const used = new Map<string, number>();
  for (const other of all) {
    const key = other.id === row.id ? null : keyOfRow(other, ctx);
    if (key) used.set(key, (used.get(key) ?? 0) + 1);
  }
  const free = freeGrams(board, ctx, new Set([row]));
  const user = userOptions(board, ctx);
  const pantry = pantryUse(ctx.pantry, board.week);
  const taste = tasteFor(row, ctx);
  const learned = tasteModel(board, ctx);
  return [...user, ...libraryOptions(ctx, user)]
    .filter(
      (option) =>
        (option.mine || !learned.rejected(option.dish, option.cardId)) &&
        !seen.has(option.key) && !around.has(option.key) && suits(option, row, board, ctx, rules) && fits(option, row, ctx, free),
    )
    .map((option) => ({
      option,
      score:
        (option.prep ? 1000 : 0) +
        (option.mine ? 20 : 0) +
        scoreDish(option.dish, taste, pantry) +
        learned.liking(option.dish, option.cardId) -
        (used.get(option.key) ?? 0) * 15,
    }))
    .sort((a, b) => b.score - a.score || a.option.order - b.option.order);
}
