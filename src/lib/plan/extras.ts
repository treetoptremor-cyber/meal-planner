import { mine } from "@/lib/auth/current-user";
// Extras: sides, sauces, breads, desserts and the like, which the user adds to a meal, a day or
// the whole week (plan §4 phase 11). The planner never places one. An extra sits on its week,
// day and slot rather than on a meal row, so it stays put through swaps and re-plans. Whether
// it may be shown is decided here, against the rules of the people it is for.
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { paintingPair } from "@/lib/art";
import { normalizeIngredientName } from "@/lib/cache/normalize";
import { getDb } from "@/lib/db";
import { planExtras } from "@/lib/db/schema";
import { findViolations } from "@/lib/household/match";
import { hardRulesForEaters } from "@/lib/household/rules";
import type { HardRule } from "@/lib/household/types";
import type { FoodRow } from "@/lib/nutrition/engine";
import { computeMacros, lineFor } from "@/lib/nutrition/macros";
import { countedList } from "@/lib/prep/book";
import { whyNot } from "./breakfast";
import { eatersOf, findRow, isMade, servingsOf, type Board, type Context, type MealRow } from "./board";
import { checkedTexts, dishFromCard, insideDish, isSafe, needsFor } from "./dish";
import { sectionOf } from "./foods";
import type { Need } from "./shopping";
import type { Dish, ExtraNote, ExtraView, Slot } from "./types";
import { dayName } from "./week";

export type ExtraRow = typeof planExtras.$inferSelect;

/** Where an extra sits: a meal, a day, or (both null) the week. */
export type Place = { date: string | null; slot: Slot | null };

/** The extra's dish: the card as it is now while planned, and as it was made or eaten after. */
export function extraDish(extra: Pick<ExtraRow, "cardId" | "dish" | "status">, ctx: Context): Dish {
  if (extra.status !== "planned") return extra.dish;
  const card = ctx.cards.get(extra.cardId);
  return card?.ingredients.length ? dishFromCard(card) : extra.dish;
}

/** The meal at a place, if the place is a meal that is planned. Last Sunday's dinner counts. */
function mealAt(place: Place, board: Board): MealRow | null {
  if (!place.date || !place.slot) return null;
  const rows = [...(board.previousSunday ? [board.previousSunday] : []), ...board.rows];
  return rows.find((row) => row.date === place.date && row.slot === place.slot) ?? null;
}

/**
 * Everyone an extra must be safe for: the whole household, as for a meal. One already made is only
 * checked for those it was for: its meal's eaters, or everyone who ate anything that day.
 */
export function peopleFor(place: Place & { status?: ExtraRow["status"] }, board: Board, ctx: Context): number[] {
  const everyone = ctx.people.map((person) => person.id);
  if (!place.date || !isMade(place.status ?? "planned")) return everyone;
  if (place.slot) {
    const row = mealAt(place, board);
    return row ? eatersOf(row, ctx.people) : everyone;
  }
  const eating = new Set(
    board.rows
      .filter((row) => row.date === place.date && row.status !== "skipped")
      .flatMap((row) => eatersOf(row, ctx.people)),
  );
  return eating.size ? everyone.filter((id) => eating.has(id)) : everyone;
}

export const rulesForPlace = (place: Parameters<typeof peopleFor>[0], board: Board, ctx: Context): HardRule[] =>
  hardRulesForEaters(ctx.people, peopleFor(place, board, ctx));

/** Why a dish can't go to these people: "Ana: Peanut (peanut butter)". */
export function whyUnsafe(dish: Dish, ids: readonly number[], ctx: Context): string {
  const lines = whyNot(dish, { ...ctx, people: ctx.people.filter((person) => ids.includes(person.id)) });
  return lines.length ? lines.join("; ") : "someone it's for";
}

/** How many servings an extra is: its own number, or those of the meal it is with. */
export function extraServings(extra: Pick<ExtraRow, "date" | "slot" | "servings">, board: Board, ctx: Context): number {
  if (extra.servings !== null) return extra.servings;
  const row = mealAt(extra, board);
  return Math.max(1, row ? servingsOf(row, board, ctx) : 1);
}

function placeName(place: Place): string {
  if (!place.date) return "for the week";
  return place.slot ? `with ${dayName(place.date)}'s ${place.slot}` : `on ${dayName(place.date)}`;
}

/**
 * What the week says about an extra that is no longer safe for who it is for. It doesn't name the
 * recipe: like a meal, a dish that breaks a rule of someone it is for isn't shown.
 */
function unsafeNote(extra: ExtraRow, dish: Dish, ids: readonly number[], ctx: Context): ExtraNote {
  const texts = [...checkedTexts(dish), ...insideDish(dish, ctx.preps)];
  const who = ctx.people.flatMap((person) => {
    if (!ids.includes(person.id) || isSafe(dish, person.hardRules, ctx.preps)) return [];
    const rules = [...new Set(findViolations(texts, person.hardRules).map(({ rule }) => rule.label))];
    return [rules.length ? `${person.name} (${rules.join(", ")})` : person.name];
  });
  const why = `because it isn't safe for ${who.join(" and ") || "everyone it is for"}`;
  if (extra.status === "made" || extra.status === "eaten") {
    // Its food has left the pantry, or it is in the diary, so it is hidden until that is undone.
    return {
      id: extra.id,
      text: `An extra ${placeName(extra)} that was marked ${extra.status} isn't shown, ${why}.`,
      undo: extra.status,
    };
  }
  return { id: extra.id, text: `An extra ${placeName(extra)} was taken off, ${why}.`, undo: null };
}

export interface WeekExtras {
  /** On the week, and safe for the people they are for. */
  active: ExtraRow[];
  /** Taken off because of a later change, each with the note that says so. */
  notes: ExtraNote[];
}

/**
 * The extras of these plans, checked against who they are for now. One that a later change has
 * made unsafe is left out. If it was only planned it is taken off, which with `mark` is saved.
 */
export async function loadExtras(planIds: readonly number[], board: Board, ctx: Context, mark = false): Promise<WeekExtras> {
  if (!planIds.length) return { active: [], notes: [] };
  const db = await getDb();
  const rows = await db
    .select()
    .from(planExtras)
    .where(mine(planExtras, inArray(planExtras.planId, [...planIds])))
    .orderBy(asc(planExtras.id));
  const active: ExtraRow[] = [];
  const notes: ExtraNote[] = [];
  for (const row of rows) {
    if (row.removed !== null) {
      notes.push({ id: row.id, text: row.removed, undo: null });
      continue;
    }
    const dish = extraDish(row, ctx);
    if (isSafe(dish, rulesForPlace(row, board, ctx), ctx.preps)) {
      active.push(row);
      continue;
    }
    const note = unsafeNote(row, dish, peopleFor(row, board, ctx), ctx);
    if (mark && note.undo === null) {
      await db
        .update(planExtras)
        .set({ removed: note.text })
        .where(mine(planExtras, and(eq(planExtras.id, row.id), isNull(planExtras.removed))));
    }
    notes.push(note);
  }
  return { active, notes };
}

/** What the extras still to be made take, for the shopping list. */
export function extraNeeds(extras: readonly ExtraRow[], board: Board, ctx: Context): Need[] {
  return extras.flatMap((extra) => {
    if (extra.status !== "planned") return [];
    // Nothing is bought for an extra with a meal that was skipped.
    if (mealAt(extra, board)?.status === "skipped") return [];
    return needsFor(extraDish(extra, ctx), extraServings(extra, board, ctx)).map((need) => ({
      ...need,
      ...(extra.date && { date: extra.date }),
    }));
  });
}

/** The dishes of the extras eaten with a meal: those on it, and for leftovers those made with their dinner. */
export function extrasWith(row: MealRow, board: Board, ctx: Context, extras: readonly ExtraRow[]): Dish[] {
  const source = row.kind === "leftover" ? findRow(board, row.leftoverOf) : null;
  const places = [row, ...(source ? [source] : [])];
  return extras
    .filter((extra) => places.some((place) => extra.date === place.date && extra.slot === place.slot))
    .map((extra) => extraDish(extra, ctx));
}

/** The same, loaded for one meal. */
export async function loadExtrasWith(row: MealRow, board: Board, ctx: Context): Promise<Dish[]> {
  const source = row.kind === "leftover" ? findRow(board, row.leftoverOf) : null;
  const planIds = [...new Set([row.planId, ...(source ? [source.planId] : [])])];
  return extrasWith(row, board, ctx, (await loadExtras(planIds, board, ctx)).active);
}

/** A meal and what is eaten with it, as one dish: for its macros and the diary. */
export function withExtras(dish: Dish, extras: readonly Dish[]): Dish {
  if (!extras.length) return dish;
  return {
    ...dish,
    ingredients: [...dish.ingredients, ...extras.flatMap((extra) => extra.ingredients)],
    extra: [...new Set([...dish.extra, ...extras.flatMap((extra) => [extra.title, ...extra.extra])])],
    partial: dish.partial || extras.some((extra) => extra.partial),
  };
}

export function extraView(
  extra: ExtraRow,
  board: Board,
  ctx: Context,
  foods: ReadonlyMap<string, FoodRow>,
  ate: number[],
): ExtraView {
  const dish = extraDish(extra, ctx);
  const servings = extraServings(extra, board, ctx);
  const card = ctx.cards.get(extra.cardId);
  const counted = countedList(dish.ingredients, ctx.preps);
  const keyOf = (name: string) => normalizeIngredientName(name);
  const main = dish.ingredients.filter((item) => !["spices", "oils_condiments"].includes(sectionOf(item.name)));
  return {
    id: extra.id,
    cardId: extra.cardId,
    title: dish.title,
    date: extra.date,
    slot: extra.slot,
    servings,
    status: extra.status === "made" || extra.status === "eaten" ? extra.status : "planned",
    sourceUrl: dish.sourceUrl,
    sourceType: dish.sourceType,
    keyIngredients: (main.length ? main : dish.ingredients).slice(0, 4).map((item) => item.name),
    ingredients: needsFor(dish, servings).map(({ name, qty, unit, grams }) => ({ name, qty, unit, grams })),
    macros: computeMacros(
      counted.map((item) => lineFor(item, foods.get(keyOf(item.name)))),
    ),
    needsLookup: counted.some((item) => !foods.has(keyOf(item.name))),
    checkLabels: rulesForPlace(extra, board, ctx).some((rule) => rule.kind === "allergy"),
    eaters: peopleFor(extra, board, ctx),
    ate,
    painting: paintingPair({ ...dish, tags: card?.tags, course: card?.course, slot: extra.slot }),
  };
}
