// How much dry or raw food a batch was really made from, which sets what its cooked weight
// stands for. Shared by server and browser code, so nothing here is server-only.
import { PREP_LIMITS, type MainTake } from "./types";

type Takes = readonly { itemId: number; qty: number }[];

/**
 * The weight of the main ingredient behind a batch that came to `weighed` grams: what is taken
 * from the pantry, or the recipe's amount if nothing is taken or its weight is unknown. Null
 * if neither says.
 */
export function mainUsed(main: MainTake, takes: Takes, weighed: number): number | null {
  let taken = 0;
  let edited = false;
  for (const item of main.items) {
    const qty = takes.find((take) => take.itemId === item.itemId)?.qty ?? 0;
    if (Math.abs(qty - item.suggested) > 1e-6) edited = true;
    if (qty > 0) taken += item.gramsEach === null ? NaN : qty * item.gramsEach;
  }
  if (!(taken > 0)) return main.grams;
  if (edited || main.grams === null) return taken;
  // Left as suggested, and the pantry had enough: the recipe's amount, free of unit rounding.
  if (taken >= main.grams - 0.5) return main.grams;
  // The pantry had less than the batch takes. Either that was all of it, or the rest was never
  // entered in the pantry. The weight tells which: the one nearer the usual ratio.
  const usual = main.yieldGrams / main.grams;
  const off = (used: number) => Math.abs(Math.log(weighed / used / usual));
  return off(taken) < off(main.grams) ? taken : main.grams;
}

/** What the batch should come to with these amounts taken: the weight to start the field at. */
export function usualYield(main: MainTake | null, takes: Takes, recipeYield: number): number {
  if (!main?.grams) return recipeYield;
  const used = mainUsed(main, takes, main.yieldGrams)!;
  if (used === main.grams) return recipeYield;
  return Math.min(PREP_LIMITS.maxYield, Math.max(1, Math.round((main.yieldGrams * used) / main.grams)));
}
