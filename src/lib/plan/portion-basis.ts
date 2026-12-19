import { normalizeIngredientName as key } from "@/lib/cache/normalize";
import type { FoodRow } from "@/lib/nutrition/engine";
import { weightsOfOne } from "@/lib/nutrition/portions";
import { ML_PER_VOLUME_UNIT } from "@/lib/pantry/amounts";
import { PREP_TABLE } from "@/lib/prep/table";
import { measuredBasis, type Basis, type Cup, type Measurement } from "./portion";
import type { Dish } from "./types";

export const cupKeys = (dish: Dish) => [key(dish.title), ...dish.ingredients.map((item) => key(item.name))];

const preparation = (name: string): string[] =>
  name.toLowerCase().match(/\b(?:raw|dry|dried|cooked|boiled|steamed|baked|roasted|fried|canned|diced|chopped|sliced|shredded|mashed|grated|whole|packed)\b/g) ?? [];

/** Only use a household measure for the same food and form, never a single ingredient
 * as the weight of a mixed dish. Matching is deliberately stricter than pantry coverage. */
function matchingCup(name: string, query: string, foods: ReadonlyMap<string, FoodRow>): number | null {
  const food = foods.get(key(name));
  if (!food?.portions?.length) return null;
  const wanted = new Set(preparation(name + " " + query));
  const candidates = food.portions.filter(({ label }) => {
    const form = new Set(preparation((food.description ?? "") + " " + label));
    return form.size === wanted.size && [...form].every((word) => wanted.has(word));
  });
  const weights = weightsOfOne("cup", candidates).filter((g) => Number.isFinite(g) && g > 0);
  return weights.length && Math.max(...weights) <= Math.min(...weights) * 1.2 ? weights[0] : null;
}

function cupFor(dish: Dish, foods: ReadonlyMap<string, FoodRow>): Cup | null {
  const whole = matchingCup(dish.title, "", foods);
  if (whole) return { grams: whole, source: "matched" };
  if (!dish.ingredients.length) return null;
  // An ingredient may be weighed in a different form from the finished food. Neither
  // that measure nor its raw volume is an estimate for a mashed, roasted, etc. dish.
  const finished = preparation(dish.title);
  if (finished.length && !dish.ingredients.every((item) => {
    const forms = preparation(item.name + " " + item.query);
    return finished.every((word) => forms.includes(word));
  })) return null;
  let total = 0;
  let cups = 0;
  for (const item of dish.ingredients) {
    const match = matchingCup(item.name, item.query, foods);
    if (match && dish.ingredients.length === 1) return { grams: match, source: "matched" };
    if (!item.grams || item.grams <= 0) return null;
    total += item.grams;
    const ml = item.unit && ML_PER_VOLUME_UNIT[item.unit];
    if (item.qty && ml) cups += (item.qty * ml) / ML_PER_VOLUME_UNIT.cup!;
    else {
      const table = PREP_TABLE.find((row) => key(row.name) === key(item.name) && !preparation(item.query).some(
        (word) => !["raw", "dry", "dried"].includes(word),
      ));
      const weight = match ?? table?.gramsPerCup;
      if (!weight) return null;
      cups += item.grams / weight;
    }
  }
  return cups > 0 ? { grams: total / cups, source: "estimated" } : null;
}

/** All ingredient weights are per recipe serving. A partial sum isn't a serving. */
export function basisFor(dish: Dish, foods: ReadonlyMap<string, FoodRow>, measured?: Measurement): Basis {
  const cup = cupFor(dish, foods);
  if (measured) return measuredBasis(measured, cup);
  const known = !dish.partial && dish.ingredients.length && dish.ingredients.every(({ grams }) => grams && grams > 0);
  return { baseGrams: known ? dish.ingredients.reduce((sum, item) => sum + item.grams!, 0) : null, cup };
}
