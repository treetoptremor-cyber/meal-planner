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
import { eatersOf, dishOf, rulesFor, servingsOf, type Board, type Context, type MealRow } from "./board";
import { keysOf } from "./cover";
import { dishFromCard, dishKey, isSafe } from "./dish";
import { mainProtein } from "./foods";
import { askForIdeas, OPTIONS_PER_SLOT, type IdeaRequest, type IdeaSlot, type SlotIdeas } from "./ideas";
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
import type { Dish } from "./types";
import { dayIndex, dayName, weekday } from "./week";

/** A library card shown in this slot before, or just replaced by a re-plan. */
const RECENT_PENALTY = 30;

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

/** Meals of this week that have their own dish, apart from the ones being filled. */
const decided = (board: Board, ctx: Context, open: ReadonlySet<MealRow>) =>
  board.rows.flatMap((row) => {
    const dish = row.kind === "idea" && !open.has(row) ? dishOf(row, ctx) : null;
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

  return library(ctx)
    .filter(({ mealTypes }) => mealTypes.includes("dinner") || (row.slot === "lunch" && mealTypes.includes("lunch")))
    .filter(({ id, dish }) => (reuse || !timesUsed(id)) && !seen.has(dishKey(dish, id)) && isSafe(dish, rules, ctx.preps))
    .map(({ id, dish, mealTypes }) => {
      const repeated = neighbors.reduce((sum, near) => sum + repeats(near ? shapeOf(near) : null, shapeOf(dish)), 0);
      const lunchBonus = row.slot === "lunch" && mealTypes.includes("lunch") ? 10 : 0;
      const score = scoreDish(dish, taste, pantry) + lunchBonus - repeated * 15 - timesUsed(id) * 100;
      return { id, dish, score };
    })
    .sort((a, b) => b.score - a.score || a.id - b.id);
}

export function putCard(row: MealRow, card: { id: number; dish: Dish }): void {
  row.cardId = card.id;
  row.idea = card.dish;
  row.source = "library";
}

export function putIdea(row: MealRow, dish: Dish): void {
  row.cardId = null;
  row.idea = dish;
  row.source = "ai";
}

/** The first stored alternate that is safe and not shown before, taken off the list. */
export function takeAlternate(row: MealRow, board: Board, ctx: Context): boolean {
  const rules = rulesFor(row, board, ctx);
  const seen = new Set(row.seen);
  const index = row.alternates.findIndex((dish) => !seen.has(dishKey(dish, null)) && isSafe(dish, rules, ctx.preps));
  if (index < 0) return false;
  putIdea(row, row.alternates[index]);
  row.alternates = row.alternates.filter((_, other) => other !== index);
  return true;
}

/** The question for the AI about these slots. */
export function ideaRequest(
  slots: MealRow[],
  board: Board,
  ctx: Context,
  extra: { avoid?: string[]; round?: number; rejected?: string[][] } = {},
): IdeaRequest {
  const open = new Set(slots);
  const planned = decided(board, ctx, open);
  const pantry = pantryUse(ctx.pantry, board.week);
  const early = new Set(
    planned.filter(({ row }) => dayIndex(board.week, row.date) < URGENT_DAYS).flatMap(({ dish }) => [...foodsOf(dish)]),
  );
  const stocked = ctx.pantry.filter((item) => item.status !== "out");

  return {
    week_start: board.week,
    pantry: stocked.map((item) => ({
      name: item.name,
      amount: item.qty === null ? null : `${item.qty} ${item.unit}`,
      use_by: item.useBy,
      staple: item.kind === "staple",
      ...(item.madeFrom && { made_from: item.madeFrom.contents }),
    })),
    use_first: [...pantry.urgent]
      .filter((food) => !early.has(food))
      .map((food) => stocked.find((item) => keysOf(item).includes(food))!.name),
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
        day: dayName(row.date),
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
 * One call for all the open slots. Every slot left short of safe options goes into one
 * retry call. A slot with none after that stays empty: it "needs a pick".
 */
async function askAi(open: MealRow[], board: Board, ctx: Context, avoid: string[], report: Report): Promise<void> {
  const rules = open.map((row) => rulesFor(row, board, ctx));
  planStep.ai(report, open.length);
  const first = await askForIdeas(ideaRequest(open, board, ctx, { avoid }), ctx.settings.equipment, rules, ctx.preps);

  const short = open.flatMap((_, index) => (unique(first[index].safe).length < OPTIONS_PER_SLOT ? [index] : []));
  const second = new Map<number, SlotIdeas>();
  if (short.length) {
    planStep.retry(report, short.length);
    const request = ideaRequest(
      short.map((index) => open[index]),
      board,
      ctx,
      { avoid, round: 2, rejected: short.map((index) => first[index].rejected) },
    );
    // The other slots of this request count as planned, with the idea each is about to get.
    open.forEach((row, index) => {
      const dish = first[index].safe[0];
      if (dish && !short.includes(index)) {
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

  open.forEach((row, index) => {
    const [best, ...rest] = unique([...first[index].safe, ...(second.get(index)?.safe ?? [])]);
    if (!best) return;
    putIdea(row, best);
    row.alternates = rest.slice(0, OPTIONS_PER_SLOT - 1);
  });
}

/** Brings urgent foods forward and separates repeats by trading whole days' dinners. */
function reorder(open: ReadonlySet<MealRow>, board: Board, ctx: Context): void {
  const dinners = board.rows.filter((row) => row.slot === "dinner");
  const rules = dinners.map((row) => rulesFor(row, board, ctx));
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
  const picks = pickDinners(
    dinners.map((row) => {
      const rules = rulesFor(row, board, ctx);
      const taste = tasteFor(row, ctx);
      return {
        day: dayIndex(board.week, row.date),
        options: cards
          .filter((card) => card.mealTypes.includes("dinner") && isSafe(card.dish, rules, ctx.preps))
          .map((card) => ({
            candidate: card,
            score: scoreDish(card.dish, taste, pantry) - (options.recentCards?.has(card.id) ? RECENT_PENALTY : 0),
          })),
      };
    }),
    fixed,
    pantry,
    new Set(others.flatMap(({ row }) => (row.cardId === null ? [] : [row.cardId]))),
  );
  const empty = new Set(slots);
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
  // Rather than ask the AI for a lunch alone, repeat a card.
  if ([...empty].every((row) => row.slot === "lunch")) for (const row of [...empty]) place(row, true);
  for (const row of [...empty]) if (takeAlternate(row, board, ctx)) empty.delete(row);

  if (empty.size) {
    await askAi(
      board.rows.filter((row) => empty.has(row)),
      board,
      ctx,
      options.avoid ?? [],
      report,
    );
    if (dinners.length > 1) reorder(open, board, ctx);
  }

  planStep.nutrition(report);
  await lookUpNewFoods(
    slots.flatMap((row) => [...(row.idea ? [row.idea] : []), ...row.alternates]),
    ctx.preps,
  );
}
