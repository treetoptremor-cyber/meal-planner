// A dish, wherever it came from, and whether it is safe for the people it must suit.
import { normalizeIngredientName, normalizeText } from "@/lib/cache/normalize";
import { findViolations } from "@/lib/household/match";
import type { HardRule } from "@/lib/household/types";
import type { libraryCards } from "@/lib/db/schema";
import { insideOf, type PrepBook } from "@/lib/prep/book";
import type { Need } from "./shopping";
import type { Dish } from "./types";

/** What a dish for this many servings takes. */
export const needsFor = (dish: Dish, servings: number): Need[] =>
  dish.ingredients.map(({ name, qty, unit, grams, query }) => ({
    name,
    qty: qty === null ? null : qty * servings,
    unit,
    grams: grams === null ? null : grams * servings,
    query,
  }));

/** The parts of a card that make a dish, so one not saved yet can be checked too. */
export type CardParts = Pick<
  typeof libraryCards.$inferSelect,
  | "title" | "summary" | "method" | "cuisine" | "cookMinutes" | "ingredients" | "sourceLines" | "tags" | "note"
  | "partial" | "aiRead" | "sourceUrl" | "sourceType"
>;

export function dishFromCard(card: CardParts): Dish {
  // Until the AI has read a card, its ingredients are its own lines, whole, so hard rules see every word.
  const unread = !card.aiRead && !card.ingredients.length;
  return {
    title: card.title,
    summary: card.summary,
    method: card.method,
    cuisine: card.cuisine,
    cookMinutes: card.cookMinutes,
    ingredients: unread
      ? card.sourceLines.map((line) => ({ name: line, qty: null, unit: null, grams: null, query: "" }))
      : card.ingredients,
    extra: [...card.sourceLines, ...card.tags, card.note].filter(Boolean),
    partial: card.partial,
    sourceUrl: card.sourceUrl,
    sourceType: card.sourceType,
  };
}

const LINKING_WORDS = new Set(["a", "an", "and", "the", "with", "of", "in", "on"]);

const plainWords = (text: string): string[] => normalizeIngredientName(text).match(/[\p{L}\p{N}]+/gu) ?? [];

/** Every piece of wording a hard rule has to pass. */
export function checkedTexts(dish: Dish): string[] {
  return [
    dish.title,
    dish.summary,
    // A method that names a food counts as using it.
    dish.method ?? "",
    dish.cuisine ?? "",
    ...dish.extra,
    ...dish.ingredients.flatMap((item) => {
      // The food search can say more than the name does ("sauce" searched as "peanut sauce").
      // Only its extra words are checked: searches put words in an odd order ("milk soy").
      const named = new Set(plainWords(item.name));
      return [item.name, plainWords(item.query).filter((word) => !named.has(word)).join(" ")];
    }),
  ].filter(Boolean);
}

/** What is inside the prepped food this dish would use. */
export const insideDish = (dish: Dish, preps: PrepBook) =>
  insideOf(
    checkedTexts(dish),
    dish.ingredients.map((item) => item.name),
    preps,
  );

/** Whether a dish already says everything in this text, so using it for the text loses no food named there. */
export function covers(dish: Dish, text: string): boolean {
  const said = new Set(checkedTexts(dish).flatMap(plainWords));
  return plainWords(text).every((word) => said.has(word) || LINKING_WORDS.has(word));
}

/** The dish with that written into it, so it still says so once the food is used up. */
export function withContents(dish: Dish, preps: PrepBook): Dish {
  const inside = insideDish(dish, preps);
  return inside.length ? { ...dish, extra: [...new Set([...dish.extra, ...inside])] } : dish;
}

/**
 * The one test of whether a dish may be shown to or planned for people with these rules,
 * counting what went into any prepped food it uses.
 * A list that may be missing things can't be vouched for if anyone has a rule at all.
 */
export function isSafe(dish: Dish, rules: readonly HardRule[], preps: PrepBook): boolean {
  if (!rules.length) return true;
  if (dish.partial || !dish.ingredients.length) return false;
  return findViolations([...checkedTexts(dish), ...insideDish(dish, preps)], rules).length === 0;
}

/** Identifies a dish a slot has already shown. */
export const dishKey = (dish: Dish, cardId: number | null) =>
  cardId === null ? `ai:${normalizeText(dish.title)}` : `card:${cardId}`;
