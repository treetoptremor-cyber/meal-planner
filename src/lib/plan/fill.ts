// Putting dishes into open slots (plan §4 phase 11). For a week, code narrows the library to a
// shortlist and one AI call chooses from it by card id, writing new meals only for slots the
// shortlist can't fill and for preps no card uses (plus one batched retry). Code checks every
// choice and puts its own next-best card where one doesn't stand up. A single lunch takes a
// stored pick, a prep bowl or a quick card, and only then asks the AI for a meal.
import { AiAllowanceError, AiError } from "@/lib/adapters/ai";
import { getNutrition } from "@/lib/adapters/nutrition";
import { normalizeIngredientName, normalizeText } from "@/lib/cache/normalize";
import { TTL } from "@/lib/cache";
import { getDb } from "@/lib/db";
import { matchFoods, storedFoods } from "@/lib/nutrition/engine";
import { addDays } from "@/lib/pantry/amounts";
import { countedList, type PrepBook } from "@/lib/prep/book";
import type { Report } from "@/lib/progress";
import { blankRow, dishOf, rulesFor, servingsOf, type Board, type CardRow, type Context, type MealRow } from "./board";
import { bowlsFor } from "./bowl";
import { keysOf } from "./cover";
import { dishFromCard, dishKey, isSafe } from "./dish";
import { mainProtein } from "./foods";
import { askForIdeas, OPTIONS_PER_SLOT, type IdeaRequest, type IdeaSlot, type SlotIdeas } from "./ideas";
import { ONE_MEAL, WEEK_SECOND_ROUND } from "./purpose";
import { planBreakfasts, isPseudo } from "./breakfast";
import { choiceKey, lunchChoices, picksFor, placeLunch } from "./lunch";
import { goalsFor, uncovered, usesPrep, type Goal } from "./preps";
import { planStep } from "./progress";
import { foodsOf, pantryUse, pickDinners, reorderDays, scoreDish, URGENT_DAYS } from "./pick";
import { putCard, putIdea } from "./put";
import {
  beforeLeftovers,
  cardLine,
  decided,
  fitter,
  forDinner,
  learnedScore,
  packedOn,
  PREP_USED,
  rankFor,
  shortlistFor,
  tasteFor,
  type Fits,
  type Shortlist,
} from "./shortlist";
import { tasteModel } from "./taste";
import type { Dish } from "./types";
import { dayIndex, dayName, weekday } from "./week";

export { putCard, putIdea };

/** How many alternate cards a library dinner keeps for swaps. */
const ALTERNATES = 3;
/** How many of code's own choices for a slot the AI is shown as suggestions. */
const SUGGESTED = 8;
/** A library card just replaced by a re-plan. */
const RECENT_PENALTY = 30;

/** Said on a week that was planned while the AI couldn't be asked. */
export const NOTE_NO_ANSWER =
  "The AI didn't answer, so this week was filled with the best matches from your library. Swap any meal, or tap Something new for a new idea.";

/** How many preps that no other meal uses a dish would use in this slot. */
function waitingUsed(dish: Dish, row: MealRow, board: Board, ctx: Context): number {
  const waiting = uncovered(goalsFor(board, ctx), board, ctx, new Set([row]));
  return waiting.filter((goal) => goal.open(row) && usesPrep(dish, goal)).length;
}

export const usesWaitingPrep = (dish: Dish, row: MealRow, board: Board, ctx: Context): boolean =>
  waitingUsed(dish, row, board, ctx) > 0;

/** The stored spare ideas that are safe and not shown before. */
export function openAlternates(row: MealRow, board: Board, ctx: Context): Dish[] {
  const rules = rulesFor(row, ctx);
  const seen = new Set(row.seen);
  const learned = tasteModel(board, ctx);
  return row.alternates.filter(
    (dish) => !seen.has(dishKey(dish, null)) && !learned.rejected(dish, null) && isSafe(dish, rules, ctx.preps),
  );
}

/** The best of them, taken off the list: one that uses a waiting prep, else the first. */
export function takeAlternate(row: MealRow, board: Board, ctx: Context): boolean {
  const open = openAlternates(row, board, ctx);
  const best = open.find((dish) => usesWaitingPrep(dish, row, board, ctx)) ?? open[0];
  if (!best) return false;
  const index = row.alternates.indexOf(best);
  putIdea(row, best);
  row.alternates = row.alternates.filter((_, other) => other !== index);
  return true;
}

/**
 * Another saved recipe or prep bowl for a lunch or dinner, not shown there before: a dinner's
 * stored alternates first, a lunch's stored picks first, then code's next-best. No AI call.
 * False when nothing fits.
 */
export function takeLibrary(row: MealRow, board: Board, ctx: Context): boolean {
  const fits = fitter(board, ctx);
  const seen = new Set(row.seen);
  if (row.slot === "lunch") {
    const choice = lunchChoices(row, board, ctx, fits).find((option) => !seen.has(choiceKey(option)));
    if (!choice) return false;
    placeLunch(row, choice);
    return true;
  }
  if (row.slot !== "dinner") return false;
  // Not a recipe the week already has, as another dinner or as a lunch.
  const elsewhere = new Set(
    decided(board, ctx, new Set([row])).flatMap((meal) => (meal.row.cardId !== null ? [meal.row.cardId] : [])),
  );
  const usable = (id: number) => {
    const card = ctx.cards.get(id);
    return !!card && !elsewhere.has(id) && !seen.has(`card:${id}`) && fits(card, row);
  };
  const stored = row.altCards.filter(usable);
  const waits = (id: number) => usesWaitingPrep(dishFromCard(ctx.cards.get(id)!), row, board, ctx);
  const id =
    stored.find(waits) ??
    stored[0] ??
    rankFor(row, [...ctx.cards.values()].filter(forDinner), board, ctx, fits, { taken: elsewhere }).find(({ card }) =>
      usable(card.id),
    )?.card.id;
  if (id === undefined) return false;
  putCard(row, { id, dish: dishFromCard(ctx.cards.get(id)!) });
  return true;
}

interface Asking {
  avoid?: string[];
  round?: number;
  rejected?: string[][];
  /** The preps still wanting a meal. Left out: the ones no other meal uses. */
  needed?: ReadonlySet<number>;
  /** The rows the AI is to write a meal for. */
  write?: ReadonlySet<MealRow>;
  /** The week's shortlist, and code's own ranking of it for each row. */
  choose?: { list: Shortlist; suggested: ReadonlyMap<MealRow, (number | null)[]>; fits: Fits };
}

/** The question for the AI about these slots. */
export function ideaRequest(slots: MealRow[], board: Board, ctx: Context, asking: Asking = {}): IdeaRequest {
  const open = new Set(slots);
  const planned = decided(board, ctx, open);
  const goals = goalsFor(board, ctx);
  const needed = asking.needed ?? new Set(uncovered(goals, board, ctx, open).map((goal) => goal.id));
  // A prep is only offered for the slots where it can be eaten safely and in time.
  const preps = goals.flatMap((goal) => {
    const fitting = slots.flatMap((row, index) => (row.kind === "idea" && goal.open(row) ? [index] : []));
    if (!fitting.length) return [];
    const amount = goal.grams === null ? null : `${Math.round(goal.grams)} g`;
    return [{ name: goal.name, amount, slots: fitting, needed: needed.has(goal.id), keys: goal.keys }];
  });
  const pantry = pantryUse(ctx.pantry, board.week);
  const early = new Set(
    planned.filter(({ row }) => dayIndex(board.week, row.date) < URGENT_DAYS).flatMap(({ dish }) => [...foodsOf(dish)]),
  );
  const stocked = ctx.pantry.filter(
    (item) => item.status !== "out" && !(item.madeFrom?.readyOn && item.madeFrom.readyOn > addDays(board.week, 6)),
  );
  /** Prepped food no slot here can take isn't pushed to be used first. */
  const useFirst = (food: string) => {
    const holding = stocked.filter((item) => keysOf(item).includes(food));
    const bought = holding.find((item) => !item.madeFrom);
    return bought ?? (preps.some((prep) => prep.keys.includes(food)) ? holding[0] : undefined);
  };

  const choose = asking.choose;
  const learned = tasteModel(board, ctx);
  const summary = learned.summary();
  const cardLines = (cards: readonly CardRow[], slot: "dinner" | "lunch") =>
    cards.map((card) =>
      cardLine(
        card,
        slots.filter((row) => row.slot === slot),
        board,
        ctx,
        choose!.fits,
      ),
    );

  return {
    week_start: board.week,
    pantry: stocked.map((item) => ({
      name: item.name,
      amount: item.qty === null ? null : `${item.qty} ${item.unit}`,
      use_by: item.useBy,
      staple: item.kind === "staple",
      ...(item.madeFrom && { made_from: item.madeFrom.contents }),
      ...(item.madeFrom?.readyOn && item.madeFrom.readyOn > board.week && { ready_on: item.madeFrom.readyOn }),
    })),
    use_first: [...pantry.urgent].flatMap((food) => (early.has(food) ? [] : (useFirst(food)?.name ?? []))),
    // The food keys are for our own matching and are not part of the question.
    ...(preps.length > 0 && { preps: preps.map(({ name, amount, slots, needed }) => ({ name, amount, slots, needed })) }),
    planned: planned.map(({ row, dish }) => ({
      day: dayName(row.date),
      meal: row.slot,
      title: dish.title,
      cuisine: dish.cuisine,
      protein: mainProtein(dish.ingredients),
    })),
    avoid: [...new Set([...(asking.avoid ?? []), ...learned.rejectedTitles()])],
    ...(summary && { taste: summary }),
    ...(choose && choose.list.dinner.length > 0 && { dinner_cards: cardLines(choose.list.dinner, "dinner") }),
    ...(choose && choose.list.lunch.length > 0 && { lunch_cards: cardLines(choose.list.lunch, "lunch") }),
    slots: slots.map((row, index): IdeaSlot => {
      const taste = tasteFor(row, ctx);
      const unique = (values: string[]) => [...new Set(values.filter(Boolean))].sort();
      const leftovers = beforeLeftovers(row, board, ctx);
      const packed = row.slot === "lunch" ? packedOn(row.date, ctx) : leftovers && packedOn(addDays(row.date, 1), ctx);
      const suggested = choose?.suggested.get(row);
      return {
        day: isPseudo(row) ? "Any morning" : dayName(row.date),
        meal: row.slot,
        servings: servingsOf(row, board, ctx),
        max_minutes: taste.maxMinutes,
        rules: rulesFor(row, ctx)
          .map((rule) => rule.key)
          .sort(),
        likes: unique(taste.preferences.flatMap((preference) => preference.cuisines)),
        dislikes: unique(taste.preferences.flatMap((preference) => preference.dislikes)),
        eating_style: unique(taste.preferences.map((preference) => preference.diet)),
        rejected: asking.rejected?.[index] ?? [],
        ...(asking.write?.has(row) && { write: true as const }),
        ...(row.id === board.explore && { something_different: true as const }),
        ...(row.slot === "lunch" && { lunch: row.kind === "leftover" ? ("leftovers" as const) : ("own" as const) }),
        ...(leftovers && { leftovers_next_day: true as const }),
        ...(packed && { packed: true as const }),
        ...(suggested && suggested.length > 0 && { suggested }),
      };
    }),
    round: asking.round ?? 1,
  };
}

const unique = (dishes: Dish[]) => [...new Map(dishes.map((dish) => [normalizeText(dish.title), dish])).values()];

/** Code's own dinners for the week, and each day's ranking of the shortlist. */
function codeDinners(
  dinners: readonly MealRow[],
  cards: readonly CardRow[],
  board: Board,
  ctx: Context,
  fits: Fits,
  taken: ReadonlySet<number>,
  recent: ReadonlySet<number>,
) {
  const open = new Set(dinners);
  const pantry = pantryUse(ctx.pantry, board.week);
  const fixed = new Map<number, Dish>();
  for (let day = -1; day < 7; day++) {
    const row = [board.previousSunday, ...board.rows].find(
      (item) => item?.slot === "dinner" && item.date === addDays(board.week, day),
    );
    const dish = row && !open.has(row) ? dishOf(row, ctx) : null;
    if (dish) fixed.set(day, dish);
  }
  const goals = goalsFor(board, ctx);
  const wanted = uncovered(goals, board, ctx, open);
  const ranked = new Map<MealRow, number[]>();
  const slots = dinners.map((row) => {
    const entries = rankFor(row, cards, board, ctx, fits, { taken, recent });
    ranked.set(
      row,
      entries.map((entry) => entry.card.id),
    );
    const taste = tasteFor(row, ctx);
    const mine = goals.filter((goal) => goal.open(row));
    return {
      day: dayIndex(board.week, row.date),
      options: entries.map(({ card }) => {
        const dish = dishFromCard(card);
        const used = mine.filter((goal) => usesPrep(dish, goal));
        const before = recent.has(card.id) ? RECENT_PENALTY : 0;
        return {
          candidate: { id: card.id, dish },
          score: scoreDish(dish, taste, pantry) + learnedScore(dish, card.id, row, board, ctx) + used.length * PREP_USED - before,
          covers: used.flatMap((goal) => (wanted.includes(goal) ? [wanted.indexOf(goal)] : [])),
        };
      }),
    };
  });
  const chosen = pickDinners(slots, fixed, pantry, taken, wanted.length);
  return { picks: new Map(dinners.map((row, index) => [row, chosen[index] ?? null])), ranked };
}

/** Brings urgent foods forward by trading whole days' dinners, if they aren't early already. */
function urgentFirst(open: ReadonlySet<MealRow>, board: Board, ctx: Context, fits: Fits): void {
  const urgent = pantryUse(ctx.pantry, board.week).urgent;
  if (!urgent.size) return;
  const early = new Set(
    decided(board, ctx, new Set())
      .filter(({ row }) => dayIndex(board.week, row.date) < URGENT_DAYS)
      .flatMap(({ dish }) => [...foodsOf(dish)]),
  );
  if ([...urgent].every((food) => early.has(food))) return;

  const dinners = board.rows.filter((row) => row.slot === "dinner");
  const rules = dinners.map((row) => rulesFor(row, ctx));
  const goals = goalsFor(board, ctx);
  const swaps = reorderDays(
    dinners.map((row, day) => ({
      day,
      dish: dishOf(row, ctx),
      maxMinutes: tasteFor(row, ctx).maxMinutes,
      movable: open.has(row),
    })),
    board.previousSunday ? dishOf(board.previousSunday, ctx) : null,
    urgent,
    (from, to) => {
      const card = dinners[from].cardId === null ? undefined : ctx.cards.get(dinners[from].cardId!);
      if (card && !fits(card, dinners[to])) return false;
      const dish = dishOf(dinners[from], ctx);
      return !dish || isSafe(dish, rules[to], ctx.preps);
    },
    (dishes) =>
      goals.filter((goal) => dishes.some((dish, day) => dish && usesPrep(dish, goal) && goal.open(dinners[day]))).length *
      5000,
  );
  const contents = (row: MealRow) => ({ cardId: row.cardId, idea: row.idea, source: row.source, alternates: row.alternates });
  for (const [a, b] of swaps) {
    const [first, second] = [contents(dinners[a]), contents(dinners[b])];
    Object.assign(dinners[a], second);
    Object.assign(dinners[b], first);
  }
}

/** FoodData Central only for ingredients with no match on file. */
export async function lookUpNewFoods(dishes: Dish[], preps: PrepBook): Promise<void> {
  const nutrition = getNutrition();
  const ingredients = countedList(
    dishes.flatMap((dish) => dish.ingredients),
    preps,
  );
  const stored = await storedFoods(
    ingredients.map((item) => normalizeIngredientName(item.name)),
    nutrition.mode,
    await getDb(),
  );
  const missing = ingredients.filter((item) => {
    const row = stored.get(normalizeIngredientName(item.name));
    return !row || (!row.userConfirmed && Date.now() - row.matchedAt.getTime() > TTL.fdc);
  });
  if (missing.length) await matchFoods(missing);
}

/**
 * One meal written by the AI for one slot: the best safe option not shown there before, or
 * null. It is one call, for a swap, Something new and a lunch switch alike: an answer with
 * nothing safe in it is not asked for again. (An answer that doesn't match the schema still
 * gets the AI adapter's own retry.)
 */
export async function writeMeal(
  row: MealRow,
  board: Board,
  ctx: Context,
  options: { avoid?: string[]; round?: number } = {},
): Promise<{ dish: Dish | null; spares: Dish[] }> {
  const [ideas] = await askForIdeas(
    ideaRequest([row], board, ctx, { avoid: options.avoid, round: options.round ?? 1, write: new Set([row]) }),
    ctx.settings.equipment,
    [rulesFor(row, ctx)],
    ctx.preps,
    undefined,
    ONE_MEAL,
  );
  const seen = new Set(row.seen);
  const learned = tasteModel(board, ctx);
  const fresh = ideas.safe.filter((dish) => !seen.has(dishKey(dish, null)) && !learned.rejected(dish, null));
  const dish = fresh.find((idea) => usesWaitingPrep(idea, row, board, ctx)) ?? fresh[0] ?? null;
  return { dish, spares: fresh.filter((idea) => idea !== dish) };
}

/**
 * A lunch that has just become a meal of its own: a stored pick, a prep bowl or a quick recipe,
 * with no AI call, and otherwise one call for a meal. If nothing in that answer is safe for the
 * household, the lunch is left needing a pick. Throws `AiError` if the call fails.
 * With `ask` off it makes no call, and needs a pick if nothing is on hand.
 */
export async function fillLunch(row: MealRow, board: Board, ctx: Context, ask = true): Promise<void> {
  Object.assign(row, { cardId: null, idea: null, source: null, alternates: [] });
  const [choice] = lunchChoices(row, board, ctx, fitter(board, ctx), row.lunchPicks, undefined, { bowlFirst: true });
  if (choice) {
    placeLunch(row, choice);
  } else if (ask) {
    const { dish } = await writeMeal(row, board, ctx);
    if (dish) putIdea(row, dish);
  }
  if (row.idea) await lookUpNewFoods([row.idea], ctx.preps);
}

/**
 * A lunch whose dinner doesn't keep, given a meal of its own: anything on hand but that dinner
 * again, with no AI call. It needs a pick if nothing fits.
 */
export async function fillInstead(row: MealRow, dinnerCard: number | null, board: Board, ctx: Context): Promise<void> {
  Object.assign(row, { kind: "idea", leftoverOf: null, fallback: true, portion: null });
  const cards = new Map([...ctx.cards].filter(([id]) => id !== dinnerCard));
  await fillLunch(row, board, { ...ctx, cards }, false);
}

export interface FillOptions {
  /** Library cards just replaced, to be picked again only if little else fits. */
  recentCards?: ReadonlySet<number>;
  /** Titles the AI should not repeat. */
  avoid?: string[];
  /** Told as each step starts. */
  report?: Report;
}

/** The days a dinner for something different goes on, first choice first: Saturday, Friday, Sunday. */
const EXPLORE_DAYS = [5, 4, 6];

/**
 * The one open dinner of a week to give to something the household hasn't had, once there is
 * enough history to know what that is. Only when most of the week is being chosen at once.
 */
function exploreRow(dinners: readonly MealRow[], board: Board, ctx: Context): number | undefined {
  if (dinners.length < 4 || !tasteModel(board, ctx).canExplore) return undefined;
  for (const day of EXPLORE_DAYS) {
    const row = dinners.find((item) => weekday(item.date) === day);
    if (row) return row.id;
  }
  return dinners.at(-1)?.id;
}

/**
 * Fills the open slots of a week in place, and keeps each lunch's picks for when it becomes a
 * meal of its own. If the AI can't answer, code's own choices fill the week and the result
 * carries a note; if code can fill nothing either, `AiError` is thrown and nothing should be saved.
 */
export async function fillWeek(
  slots: MealRow[],
  board: Board,
  ctx: Context,
  options: FillOptions = {},
): Promise<{ note: string | null }> {
  const report = options.report ?? (() => {});
  planStep.library(report);
  board = { ...board, explore: exploreRow(slots.filter((row) => row.slot === "dinner"), board, ctx) };
  const learned = tasteModel(board, ctx);
  const wanted = (ideas: SlotIdeas): SlotIdeas => ({
    ...ideas,
    safe: ideas.safe.filter((dish) => !learned.rejected(dish, null)),
  });
  const recent = options.recentCards ?? new Set<number>();
  for (const row of slots) Object.assign(row, { cardId: null, idea: null, source: null, alternates: [], altCards: [], seen: [] });
  const open = new Set(slots);
  const dinners = slots.filter((row) => row.slot === "dinner");
  const own = slots.filter((row) => row.slot === "lunch");
  // Lunches on leftovers are asked about too, so that switching one later costs nothing.
  const resting = board.rows.filter(
    (row) => row.slot === "lunch" && row.kind === "leftover" && row.status === "planned" && !row.locked,
  );
  const lunches = [...own, ...resting].sort((a, b) => a.date.localeCompare(b.date));

  const fits = fitter(board, ctx);
  const taken = new Set(
    decided(board, ctx, open).flatMap(({ row }) => (row.slot === "dinner" && row.cardId !== null ? [row.cardId] : [])),
  );
  const list = shortlistFor(dinners, lunches, board, ctx, fits, { recent, taken });
  const code = codeDinners(dinners, list.dinner, board, ctx, fits, taken, recent);
  const codePicks = new Set([...code.picks.values()].filter((id) => id !== null));

  const suggested = new Map<MealRow, (number | null)[]>();
  for (const row of dinners) {
    const pick = code.picks.get(row) ?? null;
    const others = code.ranked.get(row)!.filter((id) => id !== pick);
    const ranked = [...others.filter((id) => !codePicks.has(id)), ...others.filter((id) => codePicks.has(id))];
    suggested.set(row, [...(pick === null ? [] : [pick]), ...ranked].slice(0, SUGGESTED));
  }
  /** The cards a lunch row can be offered: the lunch shortlist, and for a fallback lunch the dinners too. */
  const cardsFor = (row: MealRow) =>
    row.fallback ? [...list.lunch, ...list.dinner.filter((card) => !list.lunch.includes(card))] : list.lunch;
  for (const row of lunches) {
    const ranked = rankFor(row, cardsFor(row), board, ctx, fits).map((entry) => entry.card.id);
    suggested.set(
      row,
      [
        ...(bowlsFor(row, board, ctx).length ? [null] : []),
        ...ranked.filter((id) => !codePicks.has(id)),
        ...ranked.filter((id) => codePicks.has(id)),
      ].slice(0, 5),
    );
  }

  // Ask for a meal to be written only where nothing saved or prepped can go.
  const write = new Set<MealRow>([
    ...dinners.filter((row) => (code.picks.get(row) ?? null) === null),
    ...own.filter((row) => !suggested.get(row)!.length),
  ]);
  const goals = goalsFor(board, ctx);
  const usable = (goal: Goal, row: MealRow) =>
    goal.open(row) &&
    (suggested.get(row) ?? []).some((id) =>
      id === null
        ? bowlsFor(row, board, ctx).some((bowl) => usesPrep(bowl, goal))
        : usesPrep(dishFromCard(ctx.cards.get(id)!), goal),
    );
  const needed = new Set(
    uncovered(goals, board, ctx, open)
      .filter((goal) => ![...dinners, ...own].some((row) => usable(goal, row)))
      .map((goal) => goal.id),
  );

  // The user's breakfasts and prepped ones, then the library; the AI only for options still missing.
  const breakfasts = planBreakfasts(slots, board, ctx, (id, date) => blankRow(id, date, "breakfast", "idea"), recent);
  const avoid = breakfasts.pseudo.length ? [...(options.avoid ?? []), ...breakfasts.titles] : (options.avoid ?? []);
  const asked = [...board.rows.filter((row) => open.has(row) && row.slot !== "breakfast"), ...breakfasts.pseudo];
  const order = asked.length ? [...asked, ...(resting.some((row) => suggested.get(row)!.length) ? resting : [])] : [];

  const answers = new Map<MealRow, SlotIdeas>();
  let answered = false;
  let note: string | null = null;
  if (order.length) {
    planStep.ai(report, asked.length);
    try {
      const result = await askForIdeas(
        ideaRequest(order, board, ctx, { avoid, write, needed, choose: { list, suggested, fits } }),
        ctx.settings.equipment,
        order.map((row) => rulesFor(row, ctx)),
        ctx.preps,
      );
      order.forEach((row, index) => answers.set(row, wanted(result[index])));
      answered = true;
    } catch (error) {
      if (!(error instanceof AiError)) throw error;
      const wanted = [...dinners, ...own];
      // With nothing saved or prepped to put on the week, there is no week to show.
      if (wanted.length ? wanted.every((row) => write.has(row)) : !breakfasts.titles.length) throw error;
      note = error instanceof AiAllowanceError ? error.message : NOTE_NO_ANSWER;
    }
  }

  // Dinners: the AI's choice where it stands up, else code's next-best card, else a written meal.
  const listed = new Set(list.dinner.map((card) => card.id));
  const used = new Set(taken);
  const valid = (row: MealRow, id: number) => listed.has(id) && !used.has(id) && fits(ctx.cards.get(id)!, row);
  const place = (row: MealRow, id: number) => {
    putCard(row, { id, dish: dishFromCard(ctx.cards.get(id)!) });
    used.add(id);
  };
  for (const row of dinners) {
    const answer = answers.get(row);
    if (answer?.declined && answer.safe.length) putIdea(row, answer.safe[0]);
  }
  const free = () => dinners.filter((row) => row.idea === null);
  for (const row of free()) {
    const first = answers.get(row)?.cards[0];
    if (first !== undefined && valid(row, first)) place(row, first);
  }
  for (const row of free()) {
    // A first choice another day has already taken: the AI's next one for this day.
    const cards = answers.get(row)?.cards ?? [];
    if (cards.length && used.has(cards[0])) {
      const next = cards.slice(1).find((id) => valid(row, id));
      if (next !== undefined) place(row, next);
    }
  }
  for (const row of free()) {
    const pick = code.picks.get(row) ?? null;
    if (pick !== null && valid(row, pick)) place(row, pick);
  }
  for (const row of free()) {
    const next = code.ranked.get(row)!.find((id) => valid(row, id));
    if (next !== undefined) place(row, next);
  }
  for (const row of free()) {
    const dish = answers.get(row)?.safe[0];
    if (dish) putIdea(row, dish);
  }

  // Lunches: keep every lunch's picks, and fill the ones that are meals of their own.
  for (const row of lunches) row.lunchPicks = picksFor(row, board, ctx, fits, answers.get(row)?.lunches ?? [], cardsFor(row));
  for (const row of [...own].sort((a, b) => a.date.localeCompare(b.date))) {
    const answer = answers.get(row);
    const [choice] = lunchChoices(row, board, ctx, fits, row.lunchPicks, cardsFor(row));
    if (answer?.declined && answer.safe.length) putIdea(row, answer.safe[0]);
    else if (choice) placeLunch(row, choice);
    else if (answer?.safe.length) putIdea(row, answer.safe[0]);
  }

  // A prep no meal uses takes a meal the AI wrote for it, unless that leaves another prep unused.
  const slotsToFill = [...own, ...dinners];
  const unused = () =>
    uncovered(goals, board, ctx, new Set()).filter((goal) => slotsToFill.some((row) => goal.open(row)));
  const writeFor = (goal: Goal, rows: readonly MealRow[]) => {
    if (!unused().some((other) => other.id === goal.id)) return;
    const candidates = [...rows].sort(
      (a, b) => Number(a.idea !== null) - Number(b.idea !== null) || Number(a.slot === "dinner") - Number(b.slot === "dinner"),
    );
    for (const row of candidates) {
      if (!goal.open(row)) continue;
      const dish = answers.get(row)?.safe.find((idea) => usesPrep(idea, goal));
      if (!dish) continue;
      const before = unused().length;
      const kept = { cardId: row.cardId, idea: row.idea, source: row.source };
      putIdea(row, dish);
      if (unused().length < before) return;
      Object.assign(row, kept);
    }
  };
  const places = (goal: Goal) => slotsToFill.filter((row) => goal.open(row)).length;
  for (const goal of unused().sort((a, b) => places(a) - places(b))) writeFor(goal, slotsToFill);

  // One batched retry: slots with nothing safe, breakfast options that came up short, and preps still unused.
  if (answered) {
    const again = new Set<MealRow>([
      ...slotsToFill.filter((row) => row.idea === null),
      ...breakfasts.pseudo.filter((row) => unique(answers.get(row)?.safe ?? []).length < OPTIONS_PER_SLOT),
    ]);
    const waiting = unused();
    for (const goal of waiting) {
      if ([...again].some((row) => row.slot !== "breakfast" && goal.open(row))) continue;
      const room = slotsToFill
        .filter((row) => goal.open(row))
        .sort((a, b) => Number(a.slot === "dinner") - Number(b.slot === "dinner"))[0];
      if (room) again.add(room);
    }
    if (again.size) {
      const rows = order.filter((row) => again.has(row));
      planStep.retry(report, rows.length);
      try {
        const result = await askForIdeas(
          ideaRequest(rows, board, ctx, {
            avoid,
            round: 2,
            rejected: rows.map((row) => answers.get(row)?.rejected ?? []),
            needed: new Set(waiting.map((goal) => goal.id)),
            write: new Set(rows.filter((row) => row.slot !== "breakfast")),
          }),
          ctx.settings.equipment,
          rows.map((row) => rulesFor(row, ctx)),
          ctx.preps,
          undefined,
          WEEK_SECOND_ROUND,
        );
        rows.forEach((row, index) => {
          const before = answers.get(row)!;
          answers.set(row, { ...before, safe: unique([...before.safe, ...wanted(result[index]).safe]) });
        });
      } catch (error) {
        // What the first answer got right still counts.
        if (!(error instanceof AiError)) throw error;
      }
      for (const row of rows) {
        const dish = row.slot !== "breakfast" && row.idea === null ? answers.get(row)?.safe[0] : undefined;
        if (dish) putIdea(row, dish);
      }
      for (const goal of waiting) writeFor(goal, rows.filter((row) => row.slot !== "breakfast"));
    }
  }

  if (dinners.length > 1) urgentFirst(open, board, ctx, fits);

  // Each library dinner keeps three more cards for that day, the AI's order first.
  const onWeek = new Set(decided(board, ctx, new Set()).flatMap(({ row }) => (row.cardId === null ? [] : [row.cardId])));
  for (const row of dinners) {
    row.altCards =
      row.cardId === null
        ? []
        : [...new Set([...(answers.get(row)?.cards ?? []), ...code.ranked.get(row)!])]
            .filter((id) => listed.has(id) && !onWeek.has(id) && !taken.has(id) && fits(ctx.cards.get(id)!, row))
            .slice(0, ALTERNATES);
  }

  for (const row of breakfasts.pseudo) {
    const safe = unique(answers.get(row)?.safe ?? []);
    if (!safe.length) continue;
    putIdea(row, safe[0]);
    row.alternates = safe.slice(1, OPTIONS_PER_SLOT);
  }
  breakfasts.assign();

  planStep.nutrition(report);
  await lookUpNewFoods(
    [...slots, ...breakfasts.pseudo].flatMap((row) => [...(row.idea ? [row.idea] : []), ...row.alternates]),
    ctx.preps,
  );
  return { note };
}
