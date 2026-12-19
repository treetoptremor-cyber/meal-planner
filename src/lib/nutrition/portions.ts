// Weighing an amount with USDA's household measures ("1 cup, chopped" = 128 g) in place of
// the AI's guess. Shared by server and browser code.
import type { FoodPortion } from "@/lib/adapters/nutrition/types";
import { ML_PER_VOLUME_UNIT } from "@/lib/pantry/amounts";
import type { Unit } from "@/lib/pantry/types";

const VOLUME_WORDS: [RegExp, Unit][] = [
  [/^(cups?)\b/, "cup"],
  [/^(tbsp|tablespoons?)\b/, "tbsp"],
  [/^(tsp|teaspoons?)\b/, "tsp"],
  [/^(fl\.? ?oz|fluid ounces?)\b/, "fl oz"],
  [/^(ml|milliliters?)\b/, "ml"],
];

const COUNT_WORDS: Partial<Record<Unit, RegExp>> = {
  item: /^(extra large|extra small|jumbo|large|medium|small|whole|each)\b/,
  clove: /^cloves?\b/,
  slice: /^slices?\b/,
  head: /^heads?\b/,
  bunch: /^bunch(es)?\b/,
};

function parse(label: string): { amount: number; rest: string } {
  const found = /^\s*(\d+)\s*\/\s*(\d+)\s*|^\s*(\d*\.?\d+)\s*/.exec(label);
  if (!found) return { amount: 1, rest: label.trim().toLowerCase() };
  const amount = found[3] ? Number(found[3]) : Number(found[1]) / Number(found[2]);
  return { amount, rest: label.slice(found[0].length).trim().toLowerCase() };
}

/** What one `unit` weighs according to each portion that measures it. */
export function weightsOfOne(unit: Unit, portions: readonly FoodPortion[]): number[] {
  const volume = ML_PER_VOLUME_UNIT[unit];
  return portions.flatMap(({ label, grams }) => {
    const { amount, rest } = parse(label);
    if (!(amount > 0)) return [];
    if (volume) {
      const measure = VOLUME_WORDS.find(([words]) => words.test(rest));
      return measure ? [(grams / amount) * (volume / ML_PER_VOLUME_UNIT[measure[1]]!)] : [];
    }
    return COUNT_WORDS[unit]?.test(rest) ? [grams / amount] : [];
  });
}

/**
 * The weight of `qty` of `unit`, or null if no portion measures it. A food often has several
 * ("cup, chopped", "cup, sliced"; "small", "large"): the estimate picks between them. With
 * no estimate to go by, only measures that roughly agree are used.
 */
export function portionGrams(
  qty: number | null | undefined,
  unit: Unit | null | undefined,
  portions: readonly FoodPortion[] | null | undefined,
  estimate: number | null,
): number | null {
  if (!qty || !unit || !portions?.length) return null;
  const weights = weightsOfOne(unit, portions).map((each) => each * qty);
  if (!weights.length) return null;
  let best: number;
  if (estimate) {
    const distance = (grams: number) => Math.abs(Math.log(grams / estimate));
    best = weights.reduce((a, b) => (distance(b) < distance(a) ? b : a));
  } else {
    if (Math.max(...weights) > Math.min(...weights) * 1.2) return null;
    best = weights[0];
  }
  return Math.round(best * 10) / 10;
}
