// Which painting goes with a recipe, after design/dejeuner/phase-12/Paintings.md: the course first,
// then the title, the tags, the main ingredient and at last the meal. Decoration only: nothing
// about a dish's ingredients or safety is ever read from its painting.
import type { DishNumber } from "@/art";
import table from "./paintings.json";

/** A dish's own painting, and the one it uses right after the same painting in a list. */
export type PaintingPair = readonly [DishNumber, DishNumber];

export interface Painted {
  title?: string | null;
  course?: string | null;
  tags?: readonly string[];
  /** Where it is planned. */
  slot?: string | null;
  mealTypes?: readonly string[];
  /** For one serving. */
  ingredients?: readonly { name: string; grams: number | null }[];
}

const clean = (text: string) =>
  text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

const asPair = (pair: readonly number[]) => pair as unknown as PaintingPair;
const PATTERNS = table.keywords.map(([pair, terms]) => ({
  pair: asPair(pair as number[]),
  terms: (terms as string).split("|").map((term) => ` ${clean(term)} `),
}));
const lookup = (map: Record<string, number[]>, key: string | null | undefined) =>
  key && Object.hasOwn(map, key) ? asPair(map[key]) : null;

const BASICS =
  /^(?:water|ice|salt|sea salt|kosher salt|pepper|black pepper|oil|olive oil|extra virgin olive oil|vegetable oil|cooking oil|stock|broth)$/;

/** The heaviest ingredient that isn't a basic; the first of them on a tie. */
function mainIngredient(ingredients: Painted["ingredients"] = []): string {
  let weight = 0;
  let winner = "";
  for (const { name, grams } of ingredients) {
    const plain = clean(name);
    if (!plain || BASICS.test(plain) || grams === null || !(grams > weight)) continue;
    weight = grams;
    winner = name;
  }
  return winner;
}

export function paintingPair(dish: Painted): PaintingPair {
  const fixed = lookup(table.courseFirst, dish.course);
  if (fixed) return fixed;
  for (const field of [[dish.title ?? ""], dish.tags ?? [], [mainIngredient(dish.ingredients)]]) {
    const texts = field.map((text) => ` ${clean(text)} `);
    const hit = PATTERNS.find(({ terms }) => terms.some((term) => texts.some((text) => text.includes(term))));
    if (hit) return hit.pair;
  }
  const type = Object.keys(table.mealType).find((meal) => dish.mealTypes?.includes(meal));
  return lookup(table.course, dish.course) ?? lookup(table.mealType, dish.slot) ?? lookup(table.mealType, type) ?? asPair(table.fallback);
}

/** The painting for each dish of a list as shown, so no two in a row are the same. */
export function paintingsFor(pairs: readonly PaintingPair[]): DishNumber[] {
  let previous: DishNumber | null = null;
  return pairs.map(([own, other]) => (previous = own === previous ? other : own));
}
