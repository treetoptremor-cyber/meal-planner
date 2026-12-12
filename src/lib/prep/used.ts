// How much dry or raw food a batch was made from, which sets what its cooked weight stands
// for: the amount taken is the amount used. Someone who used more than the pantry had changes
// the amount. Shared by server and browser code, so nothing here is server-only.
import { PREP_LIMITS, type MainTake, type PartTake } from "./types";

/** An amount taken. `cooked` is the "Already cooked" switch; left out, the code's guess stands. */
export type Takes = readonly { itemId: number; qty: number; cooked?: boolean }[];
type MainItem = MainTake["items"][number];

export interface Taken {
  /** Null when none is taken, or the weight of something taken isn't known. */
  grams: number | null;
  /** The pantry entries it comes from. */
  names: string[];
  /** Those of them counted as already cooked, by the switch. */
  cooked: string[];
}

/** Whether an entry counts as cooked: the user's switch if set, else the code's guess. */
export const isCooked = (item: MainItem, takes: Takes): boolean =>
  takes.find((take) => take.itemId === item.itemId)?.cooked ?? item.ready;

/** What one of the entry's unit stands for as dry or raw food, by the switch. Null if unknown. */
export function dryEach(item: Pick<MainItem, "weightEach" | "ratio">, cooked: boolean): number | null {
  if (!cooked) return item.weightEach;
  return item.weightEach !== null && item.ratio ? item.weightEach / item.ratio : null;
}

/** What is taken for the main ingredient: from its own entries, or ones used in its place. */
export function takenOfMain(main: MainTake, takes: Takes): Taken {
  let grams = 0;
  const names: string[] = [];
  const cooked: string[] = [];
  for (const item of main.items) {
    const qty = takes.find((take) => take.itemId === item.itemId)?.qty ?? 0;
    if (!(qty > 0)) continue;
    names.push(item.name);
    const ready = isCooked(item, takes);
    if (ready) cooked.push(item.name);
    const each = dryEach(item, ready);
    grams += each === null ? NaN : qty * each;
  }
  return { grams: grams > 0 ? grams : null, names, cooked };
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

/**
 * The weight of another input that counts as used: what is taken of it. The recipe's own amount
 * when none is taken or a weight isn't known (or the difference is only unit rounding).
 */
export function partUsed(part: PartTake, takes: Takes): number {
  let grams = 0;
  for (const item of part.items) {
    const qty = takes.find((take) => take.itemId === item.itemId)?.qty ?? 0;
    if (!(qty > 0)) continue;
    if (item.gramsEach === null) return part.grams;
    grams += qty * item.gramsEach;
  }
  return grams > 0 && Math.abs(grams - part.grams) > 0.5 ? grams : part.grams;
}

/** What the batch should come to with these amounts taken: the weight to start the field at. */
export function usualYield(
  main: MainTake | null,
  takes: Takes,
  recipeYield: number,
  parts: readonly PartTake[] = [],
): number {
  let made = recipeYield;
  if (main?.grams) {
    const used = mainUsed(main, takes)!;
    if (used !== main.grams) made = (main.yieldGrams * used) / main.grams;
  }
  // Each other input that went in short, or in excess, takes its share of the weight with it.
  for (const part of parts) made -= part.yieldGrams * (1 - partUsed(part, takes) / part.grams);
  if (made === recipeYield) return recipeYield;
  return Math.min(PREP_LIMITS.maxYield, Math.max(1, Math.round(made)));
}
