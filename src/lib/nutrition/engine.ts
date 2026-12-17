import { mine } from "@/lib/auth/current-user";
// Matches ingredients to FDC foods and adds up their macros. Every later phase that needs
// macros goes through `analyzeIngredients`.
import { eq, inArray, ne, or } from "drizzle-orm";
import { getAi, type AiAdapter } from "@/lib/adapters/ai";
import { getNutrition, type FdcDataType, type FoodDetails } from "@/lib/adapters/nutrition";
import { normalizeIngredientName, normalizeText, TTL } from "@/lib/cache";
import { getDb, type Db } from "@/lib/db";
import { ingredientFoods } from "@/lib/db/schema";
import { gramsFor, isWeightUnit } from "@/lib/pantry/amounts";
import type { Unit } from "@/lib/pantry/types";
import { chooseFood, searchText } from "./choose";
import { estimateIngredients, type Estimate } from "./estimate";
import { computeMacros, lineFor, per100gOf } from "./macros";
import type { IngredientFood, MacroResult } from "./types";

/** One search covers all three; `chooseFood` prefers Foundation and SR Legacy. */
export const SEARCH_OPTIONS = {
  dataTypes: ["Foundation", "SR Legacy", "Survey (FNDDS)"] as FdcDataType[],
  pageSize: 50,
};
const SEARCHES_AT_ONCE = 5;

export interface NutritionDeps {
  ai?: AiAdapter;
  nutrition?: ReturnType<typeof getNutrition>;
  db?: Db;
  now?: () => number;
}

export type FoodRow = typeof ingredientFoods.$inferSelect;

export const toIngredientFood = (row: FoodRow): IngredientFood => ({
  id: row.id,
  name: row.name,
  query: row.query,
  fdcId: row.fdcId,
  description: row.description,
  dataType: row.dataType,
  per100g: row.nutrients,
  allNutrients: row.allNutrients,
  portions: row.portions,
  userConfirmed: row.userConfirmed,
});

/** Stored matches for these names, from the current data source only. Keyed by normalized name. */
export async function storedFoods(
  keys: string[],
  mode: "live" | "mock",
  db: Db,
): Promise<Map<string, FoodRow>> {
  if (!keys.length) return new Map();
  const rows = await db.select().from(ingredientFoods).where(mine(ingredientFoods, inArray(ingredientFoods.normalizedName, keys)));
  return new Map(rows.filter((row) => row.source === mode).map((row) => [row.normalizedName, row]));
}

/** Saves an automatic match. It never replaces what the user has confirmed. */
async function saveAutoMatch(row: Omit<typeof ingredientFoods.$inferInsert, "id" | "userConfirmed">, db: Db): Promise<void> {
  const values = { ...row, userConfirmed: false };
  await db
    .insert(ingredientFoods)
    .values(values)
    .onConflictDoUpdate({
      target: [ingredientFoods.userId, ingredientFoods.normalizedName],
      set: values,
      setWhere: or(eq(ingredientFoods.userConfirmed, false), ne(ingredientFoods.source, row.source)),
    });
}

export interface FoodMatches {
  /** Keyed by normalized ingredient name. */
  foods: Map<string, FoodRow>;
  /** Names whose lookup failed this time. Nothing is saved for them, so they are retried. */
  failed: Set<string>;
}

/**
 * Looks up each unique ingredient once: one search each, then details for all the chosen
 * foods in batches of 20. Names already matched need no calls.
 */
export async function matchFoods(
  wanted: readonly { name: string; query: string }[],
  deps: NutritionDeps = {},
): Promise<FoodMatches> {
  const db = deps.db ?? (await getDb());
  const nutrition = deps.nutrition ?? getNutrition();
  const now = (deps.now ?? Date.now)();

  const unique = new Map<string, { name: string; query: string }>();
  for (const { name, query } of wanted) {
    const key = normalizeIngredientName(name);
    if (key && !unique.has(key)) unique.set(key, { name: name.trim(), query: searchText(query) || searchText(name) });
  }
  const stored = await storedFoods([...unique.keys()], nutrition.mode, db);

  const todo = [...unique].filter(([key, { query }]) => {
    const row = stored.get(key);
    if (!row) return true;
    if (row.userConfirmed) return false;
    if (now - row.matchedAt.getTime() > TTL.fdc) return true;
    // A different search is worth trying where the last one found nothing.
    return row.fdcId === null && normalizeText(query) !== normalizeText(row.query);
  });

  const failed = new Set<string>();
  const chosen = new Map<string, number | null>();
  for (let start = 0; start < todo.length; start += SEARCHES_AT_ONCE) {
    await Promise.all(
      todo.slice(start, start + SEARCHES_AT_ONCE).map(async ([key, { query }]) => {
        try {
          // A name with nothing searchable in it has no match, and costs no call.
          const hits = query ? await nutrition.search(query, SEARCH_OPTIONS) : [];
          chosen.set(key, chooseFood(query, hits)?.fdcId ?? null);
        } catch (error) {
          console.error("FoodData Central search failed:", error instanceof Error ? error.message : error);
          failed.add(key);
        }
      }),
    );
  }

  // The adapter asks only for foods not cached, 20 to a request. If a request fails, the
  // others stay cached, so a retry fetches only what is still missing.
  const details = new Map<number, FoodDetails | null>();
  const ids = [...new Set([...chosen.values()].filter((id): id is number => id !== null))];
  if (ids.length) {
    try {
      const foods = await nutrition.getFoods(ids);
      ids.forEach((id, index) => details.set(id, foods[index]));
    } catch (error) {
      console.error("FoodData Central details failed:", error instanceof Error ? error.message : error);
    }
  }

  for (const [key, { name, query }] of todo) {
    if (!chosen.has(key)) continue;
    const id = chosen.get(key)!;
    if (id !== null && !details.has(id)) {
      failed.add(key);
      continue;
    }
    const food = id === null ? null : details.get(id);
    const per100g = food ? per100gOf(food.nutrients) : null;
    const usable = food && per100g && per100g.kcal !== null ? food : null;
    await saveAutoMatch(
      {
        normalizedName: key,
        name,
        query,
        fdcId: usable?.fdcId ?? null,
        description: usable?.description ?? null,
        dataType: usable?.dataType ?? null,
        nutrients: usable ? per100g : null,
        allNutrients: usable ? usable.nutrients : null,
        portions: usable ? (usable.portions ?? []) : null,
        source: nutrition.mode,
        matchedAt: new Date(now),
      },
      db,
    );
  }

  return { foods: await storedFoods([...unique.keys()], nutrition.mode, db), failed };
}

export interface IngredientInput {
  name: string;
  qty?: number | null;
  unit?: Unit | null;
  /** Pass these when an earlier AI call already gave them, so no second call is made. */
  grams?: number | null;
  query?: string | null;
}

export interface AnalyzedIngredient {
  name: string;
  grams: number | null;
  food: IngredientFood | null;
  status: "matched" | "no_match" | "lookup_failed";
}

export interface Analysis {
  /** In input order. */
  ingredients: AnalyzedIngredient[];
  macros: MacroResult;
}

/**
 * Grams, food matches and macros for a list of ingredients. At most one AI call, only for
 * the ingredients that lack grams or have no search to use yet.
 */
export async function analyzeIngredients(
  inputs: readonly IngredientInput[],
  deps: NutritionDeps = {},
): Promise<Analysis> {
  const db = deps.db ?? (await getDb());
  const nutrition = deps.nutrition ?? getNutrition();
  const keys = inputs.map((input) => normalizeIngredientName(input.name));
  const known = await storedFoods(keys, nutrition.mode, db);

  const items = inputs.map((input, index) => {
    const qty = input.qty ?? null;
    const unit = input.unit ?? null;
    return {
      name: input.name,
      qty,
      unit,
      // A weight unit decides the grams exactly.
      grams: isWeightUnit(unit) && qty ? gramsFor({ qty, unit }) : (input.grams ?? null),
      query: input.query || known.get(keys[index])?.query || null,
    };
  });

  const unknown = items.filter((item) => item.grams === null || item.query === null);
  const estimates = new Map<(typeof items)[number], Estimate>();
  if (unknown.length) {
    const answers = await estimateIngredients(unknown, deps.ai ?? getAi());
    unknown.forEach((item, index) => estimates.set(item, answers[index]));
  }

  const { foods, failed } = await matchFoods(
    items.map((item) => ({ name: item.name, query: item.query ?? estimates.get(item)!.query })),
    { ...deps, db, nutrition },
  );

  const ingredients = items.map((item, index): AnalyzedIngredient => {
    const row = foods.get(keys[index]);
    const estimated = item.grams ?? estimates.get(item)?.grams ?? null;
    return {
      name: item.name,
      grams: lineFor({ ...item, grams: estimated }, row).grams,
      food: row?.fdcId ? toIngredientFood(row) : null,
      status: row?.fdcId ? "matched" : failed.has(keys[index]) ? "lookup_failed" : "no_match",
    };
  });
  return {
    ingredients,
    macros: computeMacros(
      ingredients.map(({ name, grams, food }) => ({ name, grams, per100g: food?.per100g ?? null })),
    ),
  };
}
