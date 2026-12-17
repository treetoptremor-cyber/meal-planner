// Micronutrients, and the other label values beyond the five macros. Shared by server and
// browser code.
import type { FoodNutrient } from "@/lib/adapters/nutrition/types";

/** What the diary adds up. FDC has more than one ID for some, depending on the dataset. */
const TRACKED: { label: string; unit: string; ids: number[] }[] = [
  { label: "Saturated fat", unit: "g", ids: [1258] },
  { label: "Trans fat", unit: "g", ids: [1257] },
  { label: "Cholesterol", unit: "mg", ids: [1253] },
  { label: "Sodium", unit: "mg", ids: [1093] },
  { label: "Sugar", unit: "g", ids: [2000, 1063] },
  { label: "Added sugar", unit: "g", ids: [1235] },
  { label: "Potassium", unit: "mg", ids: [1092] },
  { label: "Calcium", unit: "mg", ids: [1087] },
  { label: "Iron", unit: "mg", ids: [1089] },
  { label: "Magnesium", unit: "mg", ids: [1090] },
  { label: "Phosphorus", unit: "mg", ids: [1091] },
  { label: "Zinc", unit: "mg", ids: [1095] },
  { label: "Copper", unit: "mg", ids: [1098] },
  { label: "Manganese", unit: "mg", ids: [1101] },
  { label: "Selenium", unit: "µg", ids: [1103] },
  { label: "Vitamin A", unit: "µg", ids: [1106] },
  { label: "Vitamin C", unit: "mg", ids: [1162] },
  { label: "Vitamin D", unit: "µg", ids: [1114] },
  { label: "Vitamin E", unit: "mg", ids: [1109] },
  { label: "Vitamin K", unit: "µg", ids: [1185] },
  { label: "Thiamin", unit: "mg", ids: [1165] },
  { label: "Riboflavin", unit: "mg", ids: [1166] },
  { label: "Niacin", unit: "mg", ids: [1167] },
  { label: "Pantothenic acid", unit: "mg", ids: [1170] },
  { label: "Vitamin B6", unit: "mg", ids: [1175] },
  { label: "Folate", unit: "µg", ids: [1190, 1177] },
  { label: "Vitamin B12", unit: "µg", ids: [1178] },
  { label: "Choline", unit: "mg", ids: [1180] },
];

export interface MicroTotal {
  label: string;
  unit: string;
  amount: number;
  /** Some of the food has no value for it, so there is probably more than this. */
  partial: boolean;
}

export interface MicroLine {
  grams: number | null;
  /** `null` when the food isn't matched or its details haven't been fetched. */
  nutrients: readonly FoodNutrient[] | null;
}

/**
 * Adds up the tracked nutrients. One that no food has a value for is left out, not shown as
 * zero. `missingFood` says something eaten isn't in `lines` at all, such as an AI estimate.
 */
export function microTotals(lines: readonly MicroLine[], missingFood = false): MicroTotal[] {
  return TRACKED.flatMap(({ label, unit, ids }) => {
    let amount = 0;
    let known = 0;
    for (const { grams, nutrients } of lines) {
      if (!grams || !nutrients) continue;
      const value = ids.map((id) => nutrients.find((nutrient) => nutrient.id === id)?.amount).find((found) => found !== undefined);
      if (value === undefined) continue;
      amount += (grams / 100) * Math.max(0, value);
      known++;
    }
    return known ? [{ label, unit, amount, partial: missingFood || known < lines.length }] : [];
  });
}

export const formatNutrient = (amount: number, unit: string) =>
  `${amount.toLocaleString("en-US", { maximumFractionDigits: amount < 10 ? 2 : amount < 100 ? 1 : 0 })} ${unit === "ug" ? "µg" : unit}`;
