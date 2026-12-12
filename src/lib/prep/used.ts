// How much dry or raw food a batch was made from, which sets what its cooked weight stands
// for: the amount taken is the amount used. Someone who used more than the pantry had changes
// the amount. Shared by server and browser code, so nothing here is server-only.
import { PREP_LIMITS, type MainTake } from "./types";

type Takes = readonly { itemId: number; qty: number }[];

export interface Taken {
  /** Null when none is taken, or the weight of something taken isn't known. */
  grams: number | null;
  /** The pantry entries it comes from. */
  names: string[];
}

/** What is taken for the main ingredient: from its own entries, or ones used in its place. */
export function takenOfMain(main: MainTake, takes: Takes): Taken {
  let grams = 0;
  const names: string[] = [];
  for (const item of main.items) {
    const qty = takes.find((take) => take.itemId === item.itemId)?.qty ?? 0;
    if (!(qty > 0)) continue;
    names.push(item.name);
    grams += item.gramsEach === null ? NaN : qty * item.gramsEach;
  }
  return { grams: grams > 0 ? grams : null, names };
}

/**
 * The weight of the main ingredient behind the batch: what is taken. Only when the takes don't
 * say (none taken, or a weight unknown) is it the recipe's amount. Null if neither says.
 */
export function mainUsed(main: MainTake, takes: Takes): number | null {
  const { grams } = takenOfMain(main, takes);
  if (grams === null) return main.grams;
  // The recipe's own amount, in an entry measured in other units, is off only by rounding.
  return main.grams !== null && Math.abs(grams - main.grams) <= 0.5 ? main.grams : grams;
}

/** What the batch should come to with these amounts taken: the weight to start the field at. */
export function usualYield(main: MainTake | null, takes: Takes, recipeYield: number): number {
  if (!main?.grams) return recipeYield;
  const used = mainUsed(main, takes)!;
  if (used === main.grams) return recipeYield;
  return Math.min(PREP_LIMITS.maxYield, Math.max(1, Math.round((main.yieldGrams * used) / main.grams)));
}
