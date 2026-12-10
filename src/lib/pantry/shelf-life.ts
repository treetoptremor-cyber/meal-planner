// How long food bought from the shopping list is likely to stay good, so that ticking it off
// needs no AI call. Rough figures for food stored the usual way; the date can be edited.
import { normalizeIngredientName } from "@/lib/cache/normalize";
import type { Category } from "./types";

const BY_CATEGORY: Record<Category, number> = {
  produce: 7,
  meat_seafood: 3,
  dairy_eggs: 10,
  bakery: 5,
  grains_pasta: 365,
  canned_jarred: 540,
  frozen: 90,
  spices: 730,
  oils_condiments: 365,
  snacks: 90,
  drinks: 30,
  other: 14,
};

// Fresh foods that differ a lot from their aisle. First match wins.
const EXCEPTIONS: [Category, RegExp, number][] = [
  ["produce", /\b(?:potato|onion|garlic|shallot|squash|pumpkin)\b/, 30],
  ["produce", /\b(?:carrot|beet|cabbage|apple|lemon|lime|orange|ginger)\b/, 21],
  ["produce", /\b(?:spinach|lettuce|arugula|rocket|herb|basil|cilantro|parsley|mint|dill|berry|mushroom)\b|berry\b/, 4],
  ["meat_seafood", /\b(?:chicken|turkey|fish|salmon|tuna|cod|shrimp|prawn|crab|scallop|mussel|ground|mince)\b/, 2],
  ["meat_seafood", /\b(?:bacon|ham|sausage)\b/, 7],
  ["dairy_eggs", /\begg\b/, 28],
  ["dairy_eggs", /\b(?:butter|parmesan|cheddar|gouda|gruyere|pecorino)\b/, 45],
];

export function shelfLifeDays(name: string, category: Category): number {
  const text = normalizeIngredientName(name.replace(/-/g, " "));
  const found = EXCEPTIONS.find(([of, pattern]) => of === category && pattern.test(text));
  return found ? found[2] : BY_CATEGORY[category];
}
