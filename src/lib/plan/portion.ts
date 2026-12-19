import type { Dish } from "./types";

// Shared by the sheet and server. The amount entered and its unit are kept separately from
// the selected display unit. Changing units never parses a rounded value back into the edit.
export const PORTION_UNITS = ["g", "oz", "cup"] as const;
export type PortionUnit = (typeof PORTION_UNITS)[number];
export type Measurement = { grams: number; cups: number | null };
export type Cup = { grams: number; source: "measured" | "matched" | "estimated" };
export type Basis = { baseGrams: number | null; cup: Cup | null };
export type Serving = { grams: number; baseGrams: number; amount: number; unit: PortionUnit };
export interface MealPortion {
  planned: Serving | null;
  measured?: Measurement;
  /** Missing means no correction. Null explicitly restores the recipe serving. */
  correction?: Serving | null;
  previous?: Serving | null;
  /** Number of recipe servings actually cooked, including any custom leftover portions. */
  cookedServings?: number;
  /** The recipe at cooking/eating time, before extras. A later card edit is a different dish. */
  cookedDish?: Dish;
}
export interface PortionView extends Basis {
  current: Serving | null;
  measured?: Measurement;
  canUndo: boolean;
}

export const currentServing = (portion: MealPortion | null) =>
  portion?.correction !== undefined ? portion.correction : portion?.planned ?? null;

export const factorOf = (serving: Serving | null | undefined) => serving ? serving.grams / serving.baseGrams : 1;

export function backToPlan(portion: MealPortion | null): MealPortion | null {
  if (!portion?.planned && !portion?.measured) return null;
  return { planned: portion.planned, measured: portion.measured };
}

export const weightOf = (unit: PortionUnit, cup: Cup | null) =>
  unit === "g" ? 1 : unit === "oz" ? 28.349523125 : cup?.grams ?? null;

export const displayAmount = (amount: number) => String(Number(amount.toFixed(3)));
export const portionLabel = ({ amount, unit }: Serving) =>
  `Portion · ${displayAmount(amount)} ${unit === "cup" && amount !== 1 ? "cups" : unit}`;

export const UNKNOWN_CUP = "No cup weight for this meal. Use grams or ounces.";
export const UNKNOWN_BASE = "Add the recipe’s yield in grams per serving before setting a portion.";

export function portionError(grams: number | null) {
  if (grams === null || !Number.isFinite(grams) || grams <= 0) return "Enter an amount greater than zero.";
  if (grams < 1 || grams > 5000) return "Enter between 1 and 5,000 g per person.";
  return null;
}

export function measuredBasis(measured: Measurement, fallback: Cup | null): Basis {
  return {
    baseGrams: measured.grams,
    cup: measured.cups ? { grams: measured.grams / measured.cups, source: "measured" } : fallback,
  };
}
