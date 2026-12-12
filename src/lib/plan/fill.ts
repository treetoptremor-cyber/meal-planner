// Putting dishes into open slots: the library first, then stored alternates, then one AI
// call for everything still open (plus one retry), as plan §4 phase 5 and §2a set out.
import { AiError } from "@/lib/adapters/ai";
import { getNutrition } from "@/lib/adapters/nutrition";
import { normalizeIngredientName, normalizeText } from "@/lib/cache/normalize";
import { TTL } from "@/lib/cache";
import { getDb } from "@/lib/db";
import { matchFoods, storedFoods } from "@/lib/nutrition/engine";
import { addDays } from "@/lib/pantry/amounts";
import { countedList, type PrepBook } from "@/lib/prep/book";
import type { Report } from "@/lib/progress";
import { blankRow, eatersOf, dishOf, rulesFor, servingsOf, type Board, type Context, type MealRow } from "./board";
import { keysOf } from "./cover";
import { dishFromCard, dishKey, isSafe } from "./dish";
import { mainProtein } from "./foods";
import { askForIdeas, OPTIONS_PER_SLOT, type IdeaRequest, type IdeaSlot, type SlotIdeas } from "./ideas";
import { planBreakfasts, isPseudo } from "./breakfast";
import { goalsFor, uncovered, usesPrep, type Goal } from "./preps";
import { planStep } from "./progress";
import {
  foodsOf,
  pantryUse,
  pickDinners,
  reorderDays,
  repeats,
  scoreDish,
  shapeOf,
  URGENT_DAYS,
  type PantryUse,
  type Taste,
} from "./pick";
import { putCard, putIdea } from "./put";
import type { Dish } from "./types";
import { dayIndex, dayName, weekday } from "./week";

/** A library card shown in this slot before, or just replaced by a re-plan. */
const RECENT_PENALTY = 30;
/** For using a prep no meal uses yet, which outweighs everything else, and for using one at all. */
const PREP_WAITING = 1000;
const PREP_USED = 20;
/** How many preps one new idea can reasonably be asked to use. */
const PREPS_PER_IDEA = 2;

function tasteFor(row: MealRow, ctx: Context): Taste {
  const eating = new Set(eatersOf(row, ctx.people));
  const weekend = weekday(row.date) >= 5;
  return {
    preferences: ctx.people.filter((person) => eating.has(person.id)).map((person) => person.preferences),
    maxMinutes: weekend ? ctx.settings.maxCookMinutesWeekend : ctx.settings.maxCookMinutesWeekday,
  };
}

/** Cards that could ever be planned, as dishes. Blank cards have nothing to cook from. */
const library = (ctx: Context) =>
  [...ctx.cards.values()]
    .filter((card) => card.ingredients.length)
    .sort((a, b) => a.id - b.id)
    .map((card) => ({ id: card.id, dish: dishFromCard(card), mealTypes: card.mealTypes }));

export { putCard, putIdea };

/**
 * Lunches and dinners of this week that have their own dish, apart from the ones being filled.
 * Breakfasts rotate on their own terms and don't count toward variety.
 */
const decided = (board: Board, ctx: Context, open: ReadonlySet<MealRow>) =>
  board.rows.flatMap((row) => {
    const dish = row.kind === "idea" && row.slot !== "breakfast" && !open.has(row) ? dishOf(row, ctx) : null;
    return dish ? [{ row, dish }] : [];
  });

const dinnerDish = (board: Board, ctx: Context, date: string): Dish | null => {
  const row = [board.previousSunday, ...board.rows].find((item) => item?.slot === "dinner" && item.date === date);
  return row ? dishOf(row, ctx) : null;
};

/**
 * Library cards for one slot, best first, for a swap or a single new lunch. Lunches may
 * take lunch or dinner cards. Cards already on this week are left out unless `reuse`.
 */
export function rankCards(row: MealRow, board: Board, ctx: Context, reuse = false) {
  const rules = rulesFor(row, board, ctx);
  const taste = tasteFor(row, ctx);
  const pantry = pantryUse(ctx.pantry, board.week);
  const others = decided(board, ctx, new Set([row]));
  const timesUsed = (id: number) => others.filter((meal) => meal.row.cardId === id).length;
  const neighbors =
    row.slot === "dinner"
      ? [addDays(row.date, -1), addDays(row.date, 1)].map((date) => dinnerDish(board, ctx, date))
      : [dinnerDish(board, ctx, row.date)];
  const seen = new Set(row.seen);
  const goals = goalsFor(board, ctx);
  const waiting = new Set(uncovered(goals, board, ctx, new Set([row])));
  const prepScore = (dish: Dish) =>
    goals
      .filter((goal) => goal.open(row) && usesPrep(dish, goal))
      .reduce((sum, goal) => sum + (waiting.has(goal) ? PREP_WAITING : PREP_USED), 0);

  return library(ctx)
    .filter(({ mealTypes }) => mealTypes.includes("dinner") || (row.slot === "lunch" && mealTypes.includes("lunch")))
    .filter(({ id, dish }) => (reuse || !timesUsed(id)) && !seen.has(dishKey(dish, id)) && isSafe(dish, rules, ctx.preps))
    .map(({ id, dish, mealTypes }) => {
      const repeated = neighbors.reduce((sum, near) => sum + repeats(near ? shapeOf(near) : null, shapeOf(dish)), 0);
      const lunchBonus = row.slot === "lunch" && mealTypes.includes("lunch") ? 10 : 0;
      const score = scoreDish(dish, taste, pantry) + prepScore(dish) + lunchBonus - repeated * 15 - timesUsed(id) * 100;
      return { id, dish, score };
    })
    .sort((a, b) => b.score - a.score || a.id - b.id);
}

/** How many preps that no other meal uses a dish would use in this slot. */
function waitingUsed(dish: Dish, row: MealRow, board: Board, ctx: Context): number {
  const waiting = uncovered(goalsFor(board, ctx), board, ctx, new Set([row]));
  return waiting.filter((goal) => goal.open(row) && usesPrep(dish, goal)).length;
}

export const usesWaitingPrep = (dish: Dish, row: MealRow, board: Board, ctx: Context): boolean =>
  waitingUsed(dish, row, board, ctx) > 0;

/** The stored alternates that are safe and not shown before. */
export function openAlternates(row: MealRow, board: Board, ctx: Context): Dish[] {
  const rules = rulesFor(row, board, ctx);
  const seen = new Set(row.seen);
  return row.alternates.filter((dish) => !seen.has(dishKey(dish, null)) && isSafe(dish, rules, ctx.preps));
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

/** The question for the AI about these slots. */
export function ideaRequest(
  slots: MealRow[],
  board: Board,
  ctx: Context,
  extra: { avoid?: string[]; round?: number; rejected?: string[][]; needed?: ReadonlySet<number> } = {},
): IdeaRequest {
  const open = new Set(slots);
  const planned = decided(board, ctx, open);
  const goals = goalsFor(board, ctx);
  const needed = extra.needed ?? new Set(uncovered(goals, board, ctx, open).map((goal) => goal.id));
  // A prep is only offered for the slots where it can be eaten safely and in time.
  const preps = goals.flatMap((goal) => {
    const fitting = slots.flatMap((row, index) => (goal.open(row) ? [index] : []));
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
    avoid: extra.avoid ?? [],
    slots: slots.map((row, index): IdeaSlot => {
      const taste = tasteFor(row, ctx);
      const unique = (values: string[]) => [...new Set(values.filter(Boolean))].sort();
      return {
        day: isPseudo(row) ? "Any morning" : dayName(row.date),
        meal: row.slot,
        servings: servingsOf(row, board, ctx),
        max_minutes: taste.maxMinutes,
        rules: rulesFor(row, board, ctx)
          .map((rule) => rule.key)
          .sort(),
        likes: unique(taste.preferences.flatMap((preference) => preference.cuisines)),
        dislikes: unique(taste.preferences.flatMap((preference) => preference.dislikes)),
        eating_style: unique(taste.preferences.map((preference) => preference.diet)),
        rejected: extra.rejected?.[index] ?? [],
      };
    }),
    round: extra.round ?? 1,
  };
}

const unique = (dishes: Dish[]) => [...new Map(dishes.map((dish) => [normalizeText(dish.title), dish])).values()];

/**
 * One call for all the open slots. Every slot left short of safe options, and one for each
 * prep no option would use, goes into one retry call. A slot with no option after that stays
 * empty: it "needs a pick".
 */
async function askAi(open: MealRow[], board: Board, ctx: Context, avoid: string[], report: Report): Promise<void> {
  const rules = open.map((row) => rulesFor(row, board, ctx));
  const waiting = uncovered(goalsFor(board, ctx), board, ctx, new Set(open));
  planStep.ai(report, open.length);
  const first = await askForIdeas(ideaRequest(open, board, ctx, { avoid }), ctx.settings.equipment, rules, ctx.preps);

  const options = first.map((answer) => unique(answer.safe));
  const again = new Set(open.flatMap((_, index) => (options[index].length < OPTIONS_PER_SLOT ? [index] : [])));
  const unused = waiting.filter((goal) => {
    const fitting = open.flatMap((row, index) => (goal.open(row) ? [index] : []));
    if (!fitting.length || fitting.some((index) => options[index].some((dish) => usesPrep(dish, goal)))) return false;
    if (!fitting.some((index) => again.has(index))) again.add(fitting[0]);
    return true;
  });
  const short = [...again].sort((a, b) => a - b);
  const second = new Map<number, SlotIdeas>();
  if (short.length) {
    planStep.retry(report, short.length);
    const request = ideaRequest(
      short.map((index) => open[index]),
      board,
      ctx,
      {
        avoid,
        round: 2,
        rejected: short.map((index) => first[index].rejected),
        needed: new Set(unused.map((goal) => goal.id)),
      },
    );
    // The other slots of this request count as planned, with the idea each is about to get.
    open.forEach((row, index) => {
      const dish = first[index].safe[0];
      if (dish && !short.includes(index) && row.slot !== "breakfast") {
        request.planned.push({
          day: dayName(row.date),
          meal: row.slot,
          title: dish.title,
          cuisine: dish.cuisine,
          protein: mainProtein(dish.ingredients),
        });
      }
    });
    try {
      const answers = await askForIdeas(
        request,
        ctx.settings.equipment,
        short.map((index) => rules[index]),
        ctx.preps,
      );
      short.forEach((index, position) => second.set(index, answers[position]));
    } catch (error) {
      // What the first answer got right still counts.
      if (!(error instanceof AiError)) throw error;
    }
  }

  const answers = open.map((_, index) => unique([...first[index].safe, ...(second.get(index)?.safe ?? [])]));
  const chosen = chooseForPreps(open, answers, waiting);
  open.forEach((row, index) => {
    const best = chosen.get(index) ?? answers[index][0];
    if (!best) return;
    putIdea(row, best);
    row.alternates = answers[index].filter((dish) => dish !== best).slice(0, OPTIONS_PER_SLOT - 1);
  });
}

/** Which option each slot takes so that as many preps as possible get used. */
function chooseForPreps(open: MealRow[], answers: Dish[][], waiting: readonly Goal[]): Map<number, Dish> {
  const chosen = new Map<number, Dish>();
  const slotsFor = (goal: Goal) =>
    open.flatMap((row, index) => (goal.open(row) && answers[index].some((dish) => usesPrep(dish, goal)) ? [index] : []));
  // The prep with the fewest places to go chooses first.
  for (const goal of [...waiting].sort((a, b) => slotsFor(a).length - slotsFor(b).length)) {
    const fitting = slotsFor(goal);
    if (fitting.some((index) => chosen.has(index) && usesPrep(chosen.get(index)!, goal))) continue;
    const free = fitting.find((index) => !chosen.has(index));
    if (free !== undefined) chosen.set(free, answers[free].find((dish) => usesPrep(dish, goal))!);
  }
  return chosen;
}

/** Brings urgent foods forward and separates repeats by trading whole days' dinners. */
function reorder(open: ReadonlySet<MealRow>, board: Board, ctx: Context): void {
  const dinners = board.rows.filter((row) => row.slot === "dinner");
  const rules = dinners.map((row) => rulesFor(row, board, ctx));
  const goals = goalsFor(board, ctx);
  const swaps = reorderDays(
    dinners.map((row, day) => ({
      day,
      dish: dishOf(row, ctx),
      maxMinutes: tasteFor(row, ctx).maxMinutes,
      movable: open.has(row),
    })),
    dinnerDish(board, ctx, addDays(board.week, -1)),
    pantryUse(ctx.pantry, board.week).urgent,
    (from, to) => {
      const dish = dishOf(dinners[from], ctx);
      return !dish || isSafe(dish, rules[to], ctx.preps);
    },
    (dishes) =>
      goals.filter((goal) => dishes.some((dish, day) => dish && usesPrep(dish, goal) && goal.open(dinners[day]))).length *
      5000,
  );
  const contents = (row: MealRow) => ({
    cardId: row.cardId,
    idea: row.idea,
    source: row.source,
    alternates: row.alternates,
  });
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

export interface FillOptions {
  /** Library cards just replaced, to be picked again only if little else fits. */
  recentCards?: ReadonlySet<number>;
  /** Titles the AI should not repeat. */
  avoid?: string[];
  /** Told as each step starts. */
  report?: Report;
  /**
   * For a whole week: a prep no card uses may be worth an AI call even though the library
   * could fill every slot. A single meal being refilled takes a card.
   */
  askForPreps?: boolean;
}

/**
 * Fills the open slots of a week in place. Throws `AiError` if the AI is needed and can't
 * answer, and then nothing should be saved.
 */
export async function fillSlots(slots: MealRow[], board: Board, ctx: Context, options: FillOptions = {}): Promise<void> {
  const report = options.report ?? (() => {});
  planStep.library(report);
  const open = new Set(slots);
  const pantry: PantryUse = pantryUse(ctx.pantry, board.week);
  const cards = library(ctx);
  const others = decided(board, ctx, open);

  const dinners = slots.filter((row) => row.slot === "dinner");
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
  const picks = pickDinners(
    dinners.map((row) => {
      const rules = rulesFor(row, board, ctx);
      const taste = tasteFor(row, ctx);
      const open = goals.filter((goal) => goal.open(row));
      return {
        day: dayIndex(board.week, row.date),
        options: cards
          .filter((card) => card.mealTypes.includes("dinner") && isSafe(card.dish, rules, ctx.preps))
          .map((card) => {
            const used = open.filter((goal) => usesPrep(card.dish, goal));
            const recent = options.recentCards?.has(card.id) ? RECENT_PENALTY : 0;
            return {
              candidate: card,
              score: scoreDish(card.dish, taste, pantry) + used.length * PREP_USED - recent,
              covers: used.flatMap((goal) => (wanted.includes(goal) ? [wanted.indexOf(goal)] : [])),
            };
          }),
      };
    }),
    fixed,
    pantry,
    new Set(others.flatMap(({ row }) => (row.cardId === null ? [] : [row.cardId]))),
    wanted.length,
  );
  // Breakfasts have their own rotation; the rest are filled from the library or by the AI.
  const empty = new Set(slots.filter((row) => row.slot !== "breakfast"));
  for (const row of slots) Object.assign(row, { cardId: null, idea: null, source: null });
  dinners.forEach((row, index) => {
    const card = cards.find((item) => item.id === picks[index]);
    if (!card) return;
    putCard(row, card);
    empty.delete(row);
  });

  // Lunches with their own idea: a card not already on this week.
  const place = (row: MealRow, reuse: boolean) => {
    const [best] = rankCards(row, board, ctx, reuse);
    if (!best) return;
    putCard(row, best);
    empty.delete(row);
  };
  for (const row of slots.filter((item) => item.slot === "lunch")) place(row, false);
  /** Preps with no meal yet, and whether an empty slot is there for the AI to use one in. */
  const waiting = () => uncovered(goals, board, ctx, empty).filter((goal) => slots.some((row) => goal.open(row)));
  const hasRoom = (goal: Goal) => [...empty].some((row) => goal.open(row));
  // Rather than ask the AI for a lunch alone, repeat a card, unless a prep needs the lunch.
  if ([...empty].every((row) => row.slot === "lunch") && !(options.askForPreps && waiting().some(hasRoom))) {
    for (const row of [...empty]) place(row, true);
  }
  for (const row of [...empty]) if (takeAlternate(row, board, ctx)) empty.delete(row);

  // Preps that no card uses, in a week the library filled: hand the AI a slot for them.
  const displaced = new Map<MealRow, Pick<MealRow, "cardId" | "idea" | "source">>();
  const asked = new Map<MealRow, number>();
  const places = (goal: Goal) => slots.filter((row) => goal.open(row)).length;
  // The one with the fewest days it can go on first.
  const queue = options.askForPreps ? waiting().sort((a, b) => places(a) - places(b)) : [];
  for (let next = 0; next < queue.length; next++) {
    const goal = queue[next];
    const requests = (row: MealRow) => asked.get(row) ?? 0;
    let room = [...empty]
      .filter((row) => goal.open(row) && requests(row) < PREPS_PER_IDEA)
      .sort((a, b) => requests(a) - requests(b))[0];
    if (!room) {
      // Take a card's slot: one nothing else depends on first, and a lunch before a dinner.
      const before = uncovered(goals, board, ctx, empty);
      const [choice] = slots
        .filter((row) => !empty.has(row) && goal.open(row))
        .map((row) => {
          const after = uncovered(goals, board, ctx, new Set([...empty, row]));
          return { row, lost: after.filter((other) => !before.includes(other)) };
        })
        .sort((a, b) => a.lost.length - b.lost.length || Number(a.row.slot === "dinner") - Number(b.row.slot === "dinner"));
      if (choice) {
        room = choice.row;
        displaced.set(room, { cardId: room.cardId, idea: room.idea, source: room.source });
        Object.assign(room, { cardId: null, idea: null, source: null });
        empty.add(room);
        // What its card used now needs a place too.
        queue.push(...choice.lost);
      }
    }
    if (room) asked.set(room, requests(room) + 1);
  }

  // The user's breakfasts and prepped ones, then the library; the AI only for options still missing.
  const breakfasts = planBreakfasts(slots, board, ctx, (id, date) => blankRow(id, date, "breakfast", "idea"), options.recentCards);
  const rows = [...board.rows.filter((row) => empty.has(row)), ...breakfasts.pseudo];
  if (rows.length) {
    const avoid = breakfasts.pseudo.length ? [...(options.avoid ?? []), ...breakfasts.titles] : (options.avoid ?? []);
    try {
      await askAi(rows, board, ctx, avoid, report);
    } catch (error) {
      // The library had filled these, so the week doesn't fail for want of a prep idea.
      if (!(error instanceof AiError) || rows.some((row) => !displaced.has(row))) throw error;
    }
    // The card comes back unless the new idea uses more of the waiting preps than it did.
    for (const [row, card] of displaced) {
      const better = row.idea && waitingUsed(row.idea, row, board, ctx) > waitingUsed(card.idea!, row, board, ctx);
      if (!better) Object.assign(row, card, { alternates: [] });
    }
  }
  if (empty.size && dinners.length > 1) reorder(open, board, ctx);
  breakfasts.assign();

  planStep.nutrition(report);
  await lookUpNewFoods(
    [...slots, ...breakfasts.pseudo].flatMap((row) => [...(row.idea ? [row.idea] : []), ...row.alternates]),
    ctx.preps,
  );
}
