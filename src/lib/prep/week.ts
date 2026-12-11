// What one week's planned batches need, and what they will make.
import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { prepBatches } from "@/lib/db/schema";
import type { Batches, Need, Stocked } from "@/lib/plan/shopping";
import { outputName, ratioOf, scaled, stockKindOf } from "./recipe";
import type { PrepKind, PrepRecipe, Storage } from "./types";

export const categoryFor = (kind: PrepKind, storage: Storage = "fridge") => {
  if (storage === "freezer") return "frozen";
  const by = { grain: "grains_pasta", legume: "grains_pasta", stock: "canned_jarred" } as const;
  return kind === "grain" || kind === "legume" || kind === "stock"
    ? by[kind]
    : kind === "other"
      ? "other"
      : "oils_condiments";
};

/** What a batch of this recipe takes. `recipe` is already scaled. */
export const needsOfBatch = (recipe: PrepRecipe): Need[] =>
  recipe.inputs.map(({ name, qty, unit, grams }) => ({ name, qty, unit, grams }));

/** The entry a batch of this recipe will put in the pantry. `recipe` is already scaled. */
export const outputOf = (recipe: PrepRecipe): Stocked => ({
  name: outputName(recipe),
  category: categoryFor(recipe.kind),
  kind: "tracked",
  qty: recipe.yieldGrams,
  unit: "g",
  grams: recipe.yieldGrams,
  status: "in",
  madeFrom: {
    kind: recipe.kind,
    mainInput: recipe.mainInput,
    stockKind: stockKindOf(recipe),
    recipeName: recipe.name,
    ratio: ratioOf(recipe),
  },
});

export async function weekBatches(week: string): Promise<Batches> {
  const rows = await (await getDb())
    .select()
    .from(prepBatches)
    .where(and(eq(prepBatches.weekStart, week), eq(prepBatches.status, "planned")))
    .orderBy(prepBatches.id);
  const recipes = rows.map((row) => scaled(row.recipe, row.scale));
  return { needs: recipes.flatMap(needsOfBatch), coming: recipes.map(outputOf) };
}
