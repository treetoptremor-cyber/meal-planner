import { mine } from "@/lib/auth/current-user";
// What the Foods screen shows and changes.
import { eq, isNotNull, isNull } from "drizzle-orm";
import { getNutrition } from "@/lib/adapters/nutrition";
import { normalizeIngredientName } from "@/lib/cache";
import { getDb } from "@/lib/db";
import { ingredientFoods, pantryItems } from "@/lib/db/schema";
import { UserError } from "@/lib/errors";
import { rankFoods, searchText } from "./choose";
import { matchFoods, SEARCH_OPTIONS, toIngredientFood, type FoodRow } from "./engine";
import { estimateIngredients } from "./estimate";
import { per100gOf } from "./macros";
import type { FoodCandidate, FoodsState } from "./types";

const CANDIDATES = 15;
const unreachable = () => new UserError("Couldn't reach FoodData Central. Please try again.", 502);

/** Pantry foods with no match yet, one per normalized name. */
async function pantryToMatch(mode: "live" | "mock"): Promise<string[]> {
  const db = await getDb();
  const [pantry, matched] = await Promise.all([
    db.select({ name: pantryItems.name }).from(pantryItems).where(mine(pantryItems)),
    db.select().from(ingredientFoods).where(mine(ingredientFoods, eq(ingredientFoods.source, mode))),
  ]);
  const done = new Set(matched.map((row) => row.normalizedName));
  const todo = new Map<string, string>();
  for (const { name } of pantry) {
    const key = normalizeIngredientName(name);
    if (!done.has(key)) todo.set(key, name);
  }
  return [...todo.values()];
}

export async function getFoodsState(): Promise<FoodsState> {
  const { mode } = getNutrition();
  const db = await getDb();
  const rows = await db.select().from(ingredientFoods).where(mine(ingredientFoods, eq(ingredientFoods.source, mode)));
  const foods = rows
    .map(toIngredientFood)
    .sort((a, b) => Number(a.fdcId !== null) - Number(b.fdcId !== null) || a.name.localeCompare(b.name));
  const detailsToFetch = rows.filter((row) => row.fdcId !== null && row.allNutrients === null).length;
  return { foods, pantryToMatch: (await pantryToMatch(mode)).length, detailsToFetch, mock: mode === "mock" };
}

/** Looks up every pantry food not matched yet: one AI call for all of them. */
export async function matchPantryFoods(): Promise<void> {
  const { mode } = getNutrition();
  const names = await pantryToMatch(mode);
  if (!names.length) return;
  const estimates = await estimateIngredients(names.map((name) => ({ name, qty: null, unit: null })));
  const { failed } = await matchFoods(names.map((name, index) => ({ name, query: estimates[index].query })));
  if (failed.size) {
    throw new UserError(`Couldn't look up ${failed.size} of ${names.length} foods. Please try again.`, 502);
  }
}

/** Foods the user can choose between, best first. Foods without an energy value are left out. */
export async function searchCandidates(query: string): Promise<FoodCandidate[]> {
  const text = searchText(query);
  if (!text) throw new UserError("Type the name of a food.");
  let hits;
  try {
    hits = await getNutrition().search(text, SEARCH_OPTIONS);
  } catch {
    throw unreachable();
  }
  return rankFoods(text, hits)
    .map(({ hit }) => ({
      fdcId: hit.fdcId,
      description: hit.description,
      dataType: hit.dataType,
      per100g: hit.nutrients ? per100gOf(hit.nutrients) : null,
    }))
    .filter((food) => !food.per100g || food.per100g.kcal !== null)
    .slice(0, CANDIDATES);
}

/**
 * Records the user's choice for an ingredient: a food, or `null` for "nothing fits".
 * Either way automatic matching leaves it alone afterwards.
 */
export async function setMatch(id: number, fdcId: number | null, query?: string): Promise<void> {
  const nutrition = getNutrition();
  const db = await getDb();
  const [row] = await db.select().from(ingredientFoods).where(mine(ingredientFoods, eq(ingredientFoods.id, id)));
  if (!row || row.source !== nutrition.mode) throw new UserError("That ingredient is no longer listed.", 404);

  const save = async (match: Pick<FoodRow, "fdcId" | "description" | "dataType" | "nutrients" | "allNutrients" | "portions">) => {
    await db
      .update(ingredientFoods)
      .set({ ...match, query: searchText(query ?? "") || row.query, userConfirmed: true, matchedAt: new Date() })
      .where(mine(ingredientFoods, eq(ingredientFoods.id, id)));
  };
  if (fdcId === null) return save({ fdcId: null, description: null, dataType: null, nutrients: null, allNutrients: null, portions: null });
  // The values always come from FDC, never from the browser.
  let food;
  try {
    [food] = await nutrition.getFoods([fdcId]);
  } catch {
    throw unreachable();
  }
  if (!food) throw new UserError("That food couldn't be found.", 404);
  const nutrients = per100gOf(food.nutrients);
  if (nutrients.kcal === null) throw new UserError("That food has no calorie value. Choose another.");
  await save({
    fdcId,
    description: food.description,
    dataType: food.dataType,
    nutrients,
    allNutrients: food.nutrients,
    portions: food.portions ?? [],
  });
}

/**
 * Fetches micronutrients and portion sizes for foods matched before those were kept. The
 * match itself doesn't change, including one the user chose.
 */
export async function fillFoodDetails(): Promise<void> {
  const nutrition = getNutrition();
  const db = await getDb();
  const rows = await db
    .select()
    .from(ingredientFoods)
    .where(mine(ingredientFoods, eq(ingredientFoods.source, nutrition.mode), isNotNull(ingredientFoods.fdcId), isNull(ingredientFoods.allNutrients)));
  if (!rows.length) return;
  const ids = [...new Set(rows.map((row) => row.fdcId!))];
  let foods;
  try {
    foods = await nutrition.getFoods(ids);
  } catch {
    throw unreachable();
  }
  for (const [index, id] of ids.entries()) {
    const food = foods[index];
    await db
      .update(ingredientFoods)
      .set({ allNutrients: food?.nutrients ?? [], portions: food?.portions ?? [] })
      // Only while it is still this food: the user may have changed the match meanwhile.
      .where(mine(ingredientFoods, eq(ingredientFoods.source, nutrition.mode), eq(ingredientFoods.fdcId, id), isNull(ingredientFoods.allNutrients)));
  }
}
