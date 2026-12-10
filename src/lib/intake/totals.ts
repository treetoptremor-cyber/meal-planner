// The diary's arithmetic. Entries are rounded first and days add up the rounded figures,
// so a day's total is always exactly the sum of what is listed under it.
import { MACRO_KEYS, type MacroKey } from "@/lib/household/types";
import { computeMacros, type MacroLine } from "@/lib/nutrition/macros";
import type { MacroResult } from "@/lib/nutrition/types";
import type { QuickPart, Totals } from "./types";

/** Whole calories, grams to one decimal. */
export const roundMacro = (key: MacroKey, value: number) =>
  key === "kcal" ? Math.round(value) : Math.round(value * 10) / 10;

const totalsOf = (value: (key: MacroKey) => number | null): Totals =>
  Object.fromEntries(MACRO_KEYS.map((key) => [key, value(key)])) as Totals;

export const scaled = (perServing: Totals, servings: number): Totals =>
  totalsOf((key) => {
    const value = perServing[key];
    return value === null ? null : roundMacro(key, value * servings);
  });

/** Nothing logged adds up to zero; something logged with no known value stays unknown. */
export const sumTotals = (list: readonly Totals[]): Totals =>
  totalsOf((key) => {
    const known = list.flatMap((totals) => (totals[key] === null ? [] : [totals[key]]));
    if (!known.length) return list.length ? null : 0;
    return roundMacro(key, known.reduce((sum, value) => sum + value, 0));
  });

export function averageTotals(days: readonly Totals[]): Totals | null {
  if (!days.length) return null;
  return totalsOf((key) => {
    const known = days.flatMap((totals) => (totals[key] === null ? [] : [totals[key]]));
    return known.length ? roundMacro(key, known.reduce((sum, value) => sum + value, 0) / known.length) : null;
  });
}

export interface QuickResult {
  /** For one serving. */
  macros: MacroResult;
  /** For each part, whether the AI's estimate stands in for it. */
  estimated: boolean[];
}

/**
 * Each part is counted from USDA values if every one of its ingredients is matched, and from
 * the AI's estimate if not. The two are never mixed within a part.
 */
export function quickMacros(parts: readonly QuickPart[], per100g: (name: string) => MacroLine["per100g"]): QuickResult {
  const results = parts.map((part) => {
    const counted = computeMacros(part.items.map(({ name, grams }) => ({ name, grams, per100g: per100g(name) })));
    const whole =
      part.items.length > 0 && !counted.unmatched.length && !counted.unknownGrams.length && counted.totals.kcal !== null;
    return whole
      ? { totals: counted.totals, incomplete: counted.incomplete, estimated: false }
      : { totals: part.estimate as Totals, incomplete: [] as MacroKey[], estimated: true };
  });
  const incomplete = MACRO_KEYS.filter((key) => results.some((result) => result.incomplete.includes(key)));
  return {
    macros: {
      totals: totalsOf((key) => {
        const known = results.flatMap(({ totals }) => (totals[key] === null ? [] : [totals[key]]));
        return known.length ? known.reduce((sum, value) => sum + value, 0) : null;
      }),
      unmatched: [],
      unknownGrams: [],
      incomplete,
      complete: !incomplete.length,
    },
    estimated: results.map((result) => result.estimated),
  };
}
