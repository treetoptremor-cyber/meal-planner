// Logging a packaged food by its barcode: looked up in FoodData Central's branded foods.
import { getNutrition, type FoodDetails } from "@/lib/adapters/nutrition";
import { normalizeIngredientName } from "@/lib/cache/normalize";
import { getDb } from "@/lib/db";
import { ingredientFoods, intakeLogs } from "@/lib/db/schema";
import { ne } from "drizzle-orm";
import { UserError } from "@/lib/errors";
import { listPeople } from "@/lib/household/store";
import { storedFoods } from "@/lib/nutrition/engine";
import { per100gOf } from "@/lib/nutrition/macros";
import { gtinVariants, readGtin, sameGtin } from "./gtin";
import { getDiary } from "./store";
import { quickMacros } from "./totals";
import type { DiaryState, ProductView, QuickPart } from "./types";

const unreachable = () => new UserError("Couldn't reach FoodData Central. Please try again.", 502);
const notFound = () =>
  new UserError("That barcode isn't in the USDA database. You can use the quick log instead.", 404);

async function findFood(code: string): Promise<{ code: string; food: FoodDetails }> {
  const digits = readGtin(code);
  if (!digits) throw new UserError("That doesn't look like a barcode number. Check the digits.");
  const nutrition = getNutrition();
  try {
    // The search matches the number as written, so try each way of writing it.
    for (const variant of gtinVariants(digits)) {
      const hits = await nutrition.search(variant, { dataTypes: ["Branded"], pageSize: 10 });
      const hit = hits.find((item) => item.gtinUpc && sameGtin(item.gtinUpc, digits));
      if (!hit) continue;
      const [food] = await nutrition.getFoods([hit.fdcId]);
      if (food) return { code: digits, food };
    }
  } catch (error) {
    console.error("FoodData Central barcode lookup failed:", error instanceof Error ? error.message : error);
    throw unreachable();
  }
  throw notFound();
}

const titleOf = (food: FoodDetails) =>
  [food.description, food.brand && `(${food.brand})`].filter(Boolean).join(" ").slice(0, 180);

export async function findProduct(code: string): Promise<ProductView> {
  const found = await findFood(code);
  const per100g = per100gOf(found.food.nutrients);
  if (per100g.kcal === null) throw new UserError("That product has no calorie value listed. Use the quick log instead.", 404);
  return { code: found.code, title: titleOf(found.food), per100g, portions: found.food.portions ?? [] };
}

/** Adds a packaged food to someone's diary. The values come from FDC, never from the browser. */
export async function logProduct(input: { person: number; date: string; code: string; grams: number }): Promise<DiaryState> {
  const eater = (await listPeople()).find((person) => person.id === input.person);
  if (!eater) throw new UserError("That person is no longer in the household.", 404);
  const { code, food } = await findFood(input.code);
  const per100g = per100gOf(food.nutrients);
  if (per100g.kcal === null) throw new UserError("That product has no calorie value listed. Use the quick log instead.", 404);

  const db = await getDb();
  const mode = getNutrition().mode;
  // Kept like any other matched food, under a name no recipe ingredient will share.
  const name = `${titleOf(food)} #${code.replace(/^0+/, "")}`;
  const key = normalizeIngredientName(name);
  const row = {
    normalizedName: key,
    name,
    query: code,
    fdcId: food.fdcId,
    description: food.description,
    dataType: food.dataType,
    nutrients: per100g,
    allNutrients: food.nutrients,
    portions: food.portions ?? [],
    userConfirmed: true,
    source: mode,
    matchedAt: new Date(),
  };
  // A match the user has changed since stays as they left it.
  await db
    .insert(ingredientFoods)
    .values(row)
    .onConflictDoUpdate({ target: [ingredientFoods.userId, ingredientFoods.normalizedName], set: row, setWhere: ne(ingredientFoods.source, mode) });
  const foods = await storedFoods([key], mode, db);

  const of = (value: number | null) => ((value ?? 0) * input.grams) / 100;
  const parts: QuickPart[] = [
    {
      name: food.description.slice(0, 120),
      items: [{ name, grams: input.grams, query: code }],
      estimate: { kcal: of(per100g.kcal), protein: of(per100g.protein), carbs: of(per100g.carbs), fat: of(per100g.fat), fiber: of(per100g.fiber) },
      barcode: code,
    },
  ];
  const { macros, estimated } = quickMacros(parts, (item) => foods.get(normalizeIngredientName(item))?.nutrients ?? null);
  await db.insert(intakeLogs).values({
    personId: eater.id,
    date: input.date,
    text: titleOf(food),
    servings: 1,
    macros,
    isEstimate: estimated.some(Boolean),
    parts,
  });
  return getDiary(input.date, eater.id);
}
