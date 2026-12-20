// Which food covers which: prepped food stands in for what it was made from, and cooked grains,
// legumes and proteins are converted to their dry or raw weight before anything is compared. Shared by the
// shopping list, cooking, batch prep and the planner's scoring.
import { coverKeys, figuresFor, rowFor } from "@/lib/prep/recipe";
import { PREP_TABLE } from "@/lib/prep/table";
import { changesWeight, type MadeFrom } from "@/lib/prep/types";
import type { Unit } from "@/lib/pantry/types";
import { dryName, formOf, matchKey, type Form } from "./foods";

export type PrepInfo = Pick<MadeFrom, "kind" | "mainInput" | "stockKind" | "recipeName" | "ratio"> &
  Partial<Pick<MadeFrom, "batchId" | "inputs" | "readyOn" | "madeOn" | "yieldGrams">>;

export interface Holding {
  name: string;
  unit?: Unit | null;
  madeFrom?: PrepInfo | null;
}

export interface Amounted {
  name: string;
  qty: number | null;
  unit: Unit | null;
  grams: number | null;
  /** The nutrition search text, if any. It helps tell cooked weight from dry. */
  query?: string;
}

/** The food keys an entry counts as, its main one first. */
export function keysOf(item: Holding): string[] {
  const made = item.madeFrom;
  if (!made) return [matchKey(item.name)];
  return coverKeys({ ...made, names: [item.name, made.recipeName] });
}

const GRAIN_KEYS = new Map(
  PREP_TABLE.filter((row) => row.kind === "grain" || row.kind === "legume").map((row) => [matchKey(row.name), row]),
);

const cookedPrep = (item: Holding) => !!item.madeFrom && changesWeight(item.madeFrom.kind);

export const formOfNeed = (need: Amounted): Form => formOf(need.name, need.unit, need.query);

export const formOfItem = (item: Holding): Form => (cookedPrep(item) ? "cooked" : formOf(item.name, item.unit ?? null));

/**
 * Grams cooked from a gram dry, by the table: for what a meal asks for, and for cooked food
 * that batch prep didn't make. A batch's own figure is for its own food only, and whoever
 * compares against that food uses it. A food the table doesn't list gets its kind's figure
 * once prepped food shows what kind it is.
 */
export function ratioFor(key: string, held: readonly Holding[]): number | null {
  const row = GRAIN_KEYS.get(key) ?? rowFor("grain", key);
  if (row) return figuresFor(row.kind, row.name).yield;
  const made = held.find((item) => cookedPrep(item) && item.madeFrom!.ratio)?.madeFrom;
  return made ? figuresFor(made.kind, made.mainInput).yield : null;
}

/**
 * The conversion to use for this food, or null when none applies. It only applies once cooked
 * food is involved: cans against cans, or dry against dry, compare as they always did.
 */
export function conversion(
  key: string,
  needs: readonly Amounted[],
  held: readonly Holding[],
): { ratio: number } | null {
  const ratio = ratioFor(key, held);
  if (!ratio || !Number.isFinite(ratio) || ratio <= 0) return null;
  const cooked =
    held.some((item) => formOfItem(item) === "cooked") || needs.some((need) => formOfNeed(need) === "cooked");
  return cooked ? { ratio } : null;
}

/** The weight this would be dry. */
export const dryGrams = (grams: number, form: Form, ratio: number) => (form === "dry" ? grams : grams / ratio);

/** A need written as the dry food to buy. */
export function asDry(need: Amounted, ratio: number): Amounted {
  if (formOfNeed(need) === "dry") return need;
  const grams = need.grams === null ? null : need.grams / ratio;
  return { name: dryName(need.name), qty: null, unit: null, grams };
}
