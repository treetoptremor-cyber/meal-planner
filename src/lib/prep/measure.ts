import { gramsPerUnit } from "@/lib/pantry/amounts";
import type { PantryItem } from "@/lib/pantry/types";
import { formOfItem } from "@/lib/plan/cover";
import { matchKey } from "@/lib/plan/foods";
import { PREP_TABLE } from "./table";
import type { PrepRecipe } from "./types";

export type TakeMeasure = {
  each: number | null;
  cooked: boolean;
  rawCup: number | null;
  cookedCup: number | null;
  measuredCup: number | null;
};

/** A weight is usable only in the form in which it was measured. */
export function cupWeight(name: string, cooked: boolean): number | null {
  const key = matchKey(name);
  const row = PREP_TABLE.find((row) => [row.name, ...row.aliases ?? [], ...row.also ?? []]
    .some((food) => matchKey(food) === key));
  return (cooked ? row?.cookedGramsPerCup : row?.gramsPerCup) ?? null;
}

export function measureOf(item: PantryItem): TakeMeasure {
  const cooked = !!item.madeFrom || formOfItem(item) !== "dry";
  const name = item.madeFrom?.mainInput || item.name;
  const each = gramsPerUnit(item);
  const measuredCup = item.unit === "cup" && each && each > 0 ? each : null;
  const rawCup = (!cooked && measuredCup) || cupWeight(name, false);
  const cookedCup = (cooked && measuredCup) || cupWeight(name, true);
  return { each: each ?? (item.unit === "cup" ? cooked ? cookedCup : rawCup : null), cooked, rawCup, cookedCup, measuredCup };
}

export function yieldCup(recipe: PrepRecipe) {
  if (recipe.kind !== "grain" && recipe.kind !== "legume") return null;
  return cupWeight(recipe.mainInput, true);
}
