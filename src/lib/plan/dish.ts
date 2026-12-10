// A dish, wherever it came from, and whether it is safe for the people eating it.
import { normalizeIngredientName, normalizeText } from "@/lib/cache/normalize";
import { findViolations } from "@/lib/household/match";
import type { HardRule } from "@/lib/household/types";
import type { libraryCards } from "@/lib/db/schema";
import type { Dish } from "./types";

export function dishFromCard(card: typeof libraryCards.$inferSelect): Dish {
  return {
    title: card.title,
    summary: card.summary,
    cuisine: card.cuisine,
    cookMinutes: card.cookMinutes,
    ingredients: card.ingredients,
    extra: [...card.sourceLines, ...card.tags, card.note].filter(Boolean),
    partial: card.partial,
    sourceUrl: card.sourceUrl,
    sourceType: card.sourceType,
  };
}

const plainWords = (text: string): string[] => normalizeIngredientName(text).match(/[\p{L}\p{N}]+/gu) ?? [];

/** Every piece of wording a hard rule has to pass. */
export function checkedTexts(dish: Dish): string[] {
  return [
    dish.title,
    dish.summary,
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

/**
 * The one test of whether a dish may be shown to or planned for people with these rules.
 * A list that may be missing things can't be vouched for if anyone has a rule at all.
 */
export function isSafe(dish: Dish, rules: readonly HardRule[]): boolean {
  if (!rules.length) return true;
  if (dish.partial || !dish.ingredients.length) return false;
  return findViolations(checkedTexts(dish), rules).length === 0;
}

/** Identifies a dish a slot has already shown. */
export const dishKey = (dish: Dish, cardId: number | null) =>
  cardId === null ? `ai:${normalizeText(dish.title)}` : `card:${cardId}`;
