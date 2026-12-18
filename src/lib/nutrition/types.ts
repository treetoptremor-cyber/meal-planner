// Shared by server and browser code, so this file must not import anything server-only.
import type { FoodNutrient, FoodPortion } from "@/lib/adapters/nutrition/types";
import type { MacroKey } from "@/lib/household/types";

/** A food's values per 100 g. `null` means FoodData Central gives no value, not zero. */
export type Per100g = Record<MacroKey, number | null>;

/** One ingredient name and the USDA food it counts as. */
export interface IngredientFood {
  id: number;
  name: string;
  /** The search that found, or failed to find, the food. */
  query: string;
  /** All four are null when there is no match. */
  fdcId: number | null;
  description: string | null;
  dataType: string | null;
  per100g: Per100g | null;
  /** Both are null until the food's details have been fetched. */
  allNutrients: FoodNutrient[] | null;
  portions: FoodPortion[] | null;
  userConfirmed: boolean;
}

/** A search result the user can pick instead. */
export interface FoodCandidate {
  fdcId: number;
  description: string;
  dataType: string;
  per100g: Per100g | null;
}

export interface FoodsState {
  /** Unmatched ingredients first, then by name. */
  foods: IngredientFood[];
  /** Pantry foods that have not been looked up yet. */
  pantryToMatch: number;
  /** Matched foods whose micronutrients and portion sizes have not been fetched yet. */
  detailsToFetch: number;
  /** True while no FoodData Central key is set, so the values are examples. */
  mock: boolean;
  /** Matches are shared by everyone, so only the owner changes one. */
  canChange: boolean;
}

/** What a set of ingredients adds up to, and what is missing from that sum. */
export interface MacroResult {
  /** Sums over the counted ingredients only. `null` when nothing could be counted. */
  totals: Record<MacroKey, number | null>;
  /** Ingredients with no food match: left out, not counted as zero. */
  unmatched: string[];
  /** Matched ingredients whose weight is unknown: also left out. */
  unknownGrams: string[];
  /** Nutrients that a counted food has no value for, so that total is too low. */
  incomplete: MacroKey[];
  /** True when nothing above is missing. */
  complete: boolean;
}

export const FOOD_QUERY_LENGTH = 100;
