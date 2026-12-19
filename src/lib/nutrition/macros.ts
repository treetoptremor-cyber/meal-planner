// The arithmetic of nutrition. Shared by server and browser code.
import type { FoodNutrient, FoodPortion } from "@/lib/adapters/nutrition/types";
import { MACRO_KEYS, type MacroKey } from "@/lib/household/types";
import type { Unit } from "@/lib/pantry/types";
import { portionGrams } from "./portions";
import type { MacroResult, Per100g } from "./types";

const KJ_PER_KCAL = 4.184;

/** Reads the five macros from FDC's nutrient list. */
export function per100gOf(nutrients: readonly FoodNutrient[]): Per100g {
  // The first ID that has a value wins.
  const read = (...ids: number[]): number | null => {
    for (const id of ids) {
      const amount = nutrients.find((nutrient) => nutrient.id === id)?.amount;
      // Carbohydrate "by difference" can come out slightly below zero.
      if (amount !== undefined && Number.isFinite(amount)) return Math.max(0, amount);
    }
    return null;
  };
  const kilojoules = read(1062);
  const carbs = read(1005, 1050);
  const fiber = read(1079, 2033);
  return {
    // Foundation foods often report energy as 2048 or 2047 (Atwater factors) instead of 1008.
    kcal: read(1008, 2048, 2047) ?? (kilojoules === null ? null : kilojoules / KJ_PER_KCAL),
    protein: read(1003),
    carbs,
    fat: read(1004, 1085),
    // Fiber is part of carbohydrate, so a food with next to none has next to no fiber.
    fiber: fiber ?? (carbs !== null && carbs <= 0.5 ? 0 : null),
  };
}

export interface MacroLine {
  name: string;
  grams: number | null;
  /** `null` when the ingredient has no food match. */
  per100g: Per100g | null;
}

/** An ingredient as it is stored: its amount, and a weight that may be the AI's guess. */
export interface Measured {
  name: string;
  grams: number | null;
  qty?: number | null;
  unit?: Unit | null;
  /** The user typed the weight, so nothing replaces it. */
  weighed?: boolean;
}

/** An ingredient ready to count, weighed with its food's USDA portions where they apply. */
export function lineFor(
  item: Measured,
  food: { nutrients: Per100g | null; portions: FoodPortion[] | null } | null | undefined,
): MacroLine {
  const measured = item.weighed ? null : portionGrams(item.qty, item.unit, food?.portions, item.grams);
  return { name: item.name, grams: measured ?? item.grams, per100g: food?.nutrients ?? null };
}

/**
 * The sum of grams ÷ 100 × each food's per-100 g values. Anything that cannot be counted
 * is listed rather than treated as zero.
 */
export function computeMacros(lines: readonly MacroLine[]): MacroResult {
  const totals = Object.fromEntries(MACRO_KEYS.map((key) => [key, null])) as MacroResult["totals"];
  const unmatched: string[] = [];
  const unknownGrams: string[] = [];
  const incomplete = new Set<MacroKey>();

  for (const { name, grams, per100g } of lines) {
    if (!per100g || per100g.kcal === null) {
      unmatched.push(name);
    } else if (grams === null || !(grams > 0) || !Number.isFinite(grams)) {
      unknownGrams.push(name);
    } else {
      for (const key of MACRO_KEYS) {
        const value = per100g[key];
        if (value === null) incomplete.add(key);
        else totals[key] = (totals[key] ?? 0) + (grams / 100) * value;
      }
    }
  }

  return {
    totals,
    unmatched,
    unknownGrams,
    incomplete: MACRO_KEYS.filter((key) => incomplete.has(key)),
    complete: !unmatched.length && !unknownGrams.length && !incomplete.size,
  };
}

const NAMES: Record<MacroKey, string> = { kcal: "kcal", protein: "protein", carbs: "carbs", fat: "fat", fiber: "fiber" };

/** "41 kcal · 0.9 g protein · …". Missing values say so. */
export function describePer100g(values: Per100g): string {
  return MACRO_KEYS.map((key) => {
    const value = values[key];
    if (value === null) return `${NAMES[key]} unknown`;
    if (key === "kcal") return `${Math.round(value)} kcal`;
    return `${Math.round(value * 10) / 10} g ${NAMES[key]}`;
  }).join(" · ");
}

/** Scale unrounded totals only after USDA household measures have been resolved. */
export function portionMacros(base: MacroResult, factor = 1): MacroResult {
  if (factor === 1) return base;
  const totals = { ...base.totals };
  for (const key of MACRO_KEYS) {
    const value = totals[key];
    if (value !== null) totals[key] = value * factor;
  }
  return { ...base, totals };
}
