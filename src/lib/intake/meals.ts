// The diary entry for a planned meal someone ate.
import { getNutrition } from "@/lib/adapters/nutrition";
import { normalizeIngredientName } from "@/lib/cache/normalize";
import { getDb } from "@/lib/db";
import type { intakeLogs } from "@/lib/db/schema";
import { storedFoods } from "@/lib/nutrition/engine";
import { computeMacros } from "@/lib/nutrition/macros";
import type { MacroResult } from "@/lib/nutrition/types";
import type { Dish } from "@/lib/plan/types";

/** For one serving, from the food matches already stored. Never makes a call. */
export async function dishMacros(dish: Dish): Promise<MacroResult> {
  const foods = await storedFoods(
    dish.ingredients.map((item) => normalizeIngredientName(item.name)),
    getNutrition().mode,
    await getDb(),
  );
  return computeMacros(
    dish.ingredients.map(({ name, grams }) => ({
      name,
      grams,
      per100g: foods.get(normalizeIngredientName(name))?.nutrients ?? null,
    })),
  );
}

export const mealEntry = (
  meal: { id: number; date: string },
  dish: Dish,
  macros: MacroResult,
  personId: number,
  servings = 1,
): typeof intakeLogs.$inferInsert => ({
  personId,
  date: meal.date,
  planMealId: meal.id,
  text: dish.title,
  servings,
  macros,
  isEstimate: false,
  dish,
});
