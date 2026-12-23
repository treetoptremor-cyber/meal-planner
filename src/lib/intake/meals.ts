// The diary entry for a planned meal someone ate.
import { getNutrition } from "@/lib/adapters/nutrition";
import { normalizeIngredientName } from "@/lib/cache/normalize";
import { getDb, type Db } from "@/lib/db";
import type { intakeLogs } from "@/lib/db/schema";
import { storedFoods } from "@/lib/nutrition/engine";
import { computeMacros, lineFor, portionMacros } from "@/lib/nutrition/macros";
import type { MacroResult } from "@/lib/nutrition/types";
import { countedList, type PrepBook } from "@/lib/prep/book";
import { withContents } from "@/lib/plan/dish";
import type { Dish } from "@/lib/plan/types";

/**
 * The dish as the diary keeps it: with what was in any prepped food written into it, so that
 * later changes to that food, or using it up, don't change what was eaten.
 */
export function eatenDish(dish: Dish, preps: PrepBook): Dish {
  const counted = countedList(dish.ingredients, preps);
  const expanded = counted.length !== dish.ingredients.length || counted.some((item, i) => item !== dish.ingredients[i]);
  return { ...withContents(dish, preps), ...(expanded && { counted }) };
}

/** For one serving, from the food matches already stored. Never makes a call. */
export async function dishMacros(dish: Dish, db?: Db): Promise<MacroResult> {
  const items = dish.counted ?? dish.ingredients;
  const foods = await storedFoods(
    items.map((item) => normalizeIngredientName(item.name)),
    getNutrition().mode,
    db ?? await getDb(),
  );
  return portionMacros(
    computeMacros(items.map((item) => lineFor(item, foods.get(normalizeIngredientName(item.name))))),
    dish.portionFactor,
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
