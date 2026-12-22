// Which foods count as a kitchen basic, and which pantry entry a basic is. Used by the shopping
// list and the Pantry page's Basics group, so the two never disagree. Browser-safe.
//
// Nothing here is read by the hard rules (`household/match.ts`): it only says what is at home.
import { matchKey } from "@/lib/plan/foods";
import { BASICS } from "./basics";
import { STOCK_LEVELS, type PantryItem } from "./types";

/**
 * The everyday names recipes use for each basic, beyond the ones `matchKey` already reads as the
 * same food ("kosher salt", "ground cumin", "extra virgin olive oil"). Reviewed one by one: a name
 * belongs here only if the basic at home really is that food. Smoked paprika, garlic salt, rice and
 * red wine vinegar, tamari, gluten-free soy sauce, sesame oil, chili powder and Dijon mustard are
 * different foods, and are bought.
 */
const EVERYDAY_NAMES: Record<string, readonly string[]> = {
  salt: [
    "fine salt",
    "fine sea salt",
    "fine kosher salt",
    "fine grain sea salt",
    "coarse salt",
    "coarse sea salt",
    "coarse kosher salt",
    "flaky salt",
    "flaky sea salt",
    "flake salt",
    "sea salt flakes",
    "iodized salt",
  ],
  "black pepper": [
    "ground pepper",
    "cracked pepper",
    "cracked black pepper",
    "coarse black pepper",
    "coarsely ground black pepper",
  ],
  "garlic powder": ["granulated garlic"],
  "onion powder": ["granulated onion"],
  paprika: ["sweet paprika", "sweet hungarian paprika"],
  cumin: ["cumin powder"],
  oregano: ["oregano leaves"],
  cinnamon: ["cinnamon powder"],
  "chili flakes": [
    "chilli flakes",
    "chile flakes",
    "red chili flakes",
    "red chilli flakes",
    "red chile flakes",
    "red pepper flakes",
    "crushed red pepper",
    "crushed red pepper flakes",
    "crushed chili flakes",
    "crushed chilli flakes",
  ],
  "olive oil": ["virgin olive oil", "light olive oil", "pure olive oil"],
  "vegetable oil": [
    "oil",
    "cooking oil",
    "neutral oil",
    "neutral cooking oil",
    "neutral flavored oil",
    "canola oil",
    "rapeseed oil",
    "sunflower oil",
    "sunflower seed oil",
    "high oleic sunflower oil",
    "grapeseed oil",
    "grape seed oil",
  ],
  vinegar: ["white vinegar", "distilled vinegar", "distilled white vinegar", "white distilled vinegar"],
  "soy sauce": [
    "soya sauce",
    "light soy sauce",
    "lite soy sauce",
    "low sodium soy sauce",
    "reduced sodium soy sauce",
    "less sodium soy sauce",
    "lower sodium soy sauce",
  ],
  mustard: ["yellow mustard", "prepared mustard"],
  honey: ["runny honey", "clear honey", "liquid honey", "pure honey"],
};

const BASIC_OF = new Map(
  BASICS.flatMap((basic) =>
    [basic.name, ...(EVERYDAY_NAMES[basic.name] ?? [])].map((name) => [matchKey(name), basic.name] as const),
  ),
);

/** The basic a food name means, or null when it isn't one of them. */
export const basicOf = (name: string): string | null => BASIC_OF.get(matchKey(name)) ?? null;

/**
 * The key a food is counted under against this pantry: `matchKey`, except that the names for one
 * basic all count under the name the pantry holds it by. So "salt" at home covers "fine sea salt",
 * and one amount is never counted for two names. A basic the pantry doesn't hold is left alone.
 */
export function keyAgainst(pantry: readonly { name: string; madeFrom?: unknown }[]): (name: string) => string {
  const held = new Map<string, string>();
  for (const item of pantry) {
    const basic = item.madeFrom ? null : basicOf(item.name);
    if (!basic) continue;
    // The basic's own name is preferred, when the pantry has it.
    const key = matchKey(item.name);
    if (!held.has(basic) || key === matchKey(basic)) held.set(basic, key);
  }
  return (name) => {
    const basic = basicOf(name);
    return (basic && held.get(basic)) || matchKey(name);
  };
}

/**
 * For each basic named, the entry to show, or null when it isn't in the pantry. A staple comes
 * before a measured amount of the same food. Of several staples, the best stocked is shown,
 * because one that is in already covers the week. Batch-prepped food is never a basic.
 */
export function basicEntries(names: readonly string[], items: readonly PantryItem[]): (PantryItem | null)[] {
  const keyed = items.filter((item) => !item.madeFrom).map((item) => ({ item, basic: basicOf(item.name) }));
  return names.map((name) => {
    const wanted = basicOf(name);
    const rank = (item: PantryItem) =>
      (item.kind === "staple" ? 0 : 100) + STOCK_LEVELS.indexOf(item.status) * 2 + (item.name === name ? 0 : 1);
    const found = keyed.filter((entry) => wanted !== null && entry.basic === wanted).map((entry) => entry.item);
    return found.sort((a, b) => rank(a) - rank(b))[0] ?? null;
  });
}
