import { mine } from "@/lib/auth/current-user";
// What one week's planned batches need, and what they will make.
import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { prepBatches } from "@/lib/db/schema";
import { addDays } from "@/lib/pantry/amounts";
import type { Category } from "@/lib/pantry/types";
import { sectionOf } from "@/lib/plan/foods";
import type { Batches, Need, Stocked } from "@/lib/plan/shopping";
import { outputName, ratioOf, scaled, stockKindOf } from "./recipe";
import type { PrepKind, PrepRecipe, Storage } from "./types";

export const categoryFor = (kind: PrepKind, storage: Storage = "fridge", main = ""): Category => {
  if (storage === "freezer") return "frozen";
  switch (kind) {
    case "grain":
    case "legume":
      return "grains_pasta";
    case "stock":
      return "canned_jarred";
    case "protein":
      return sectionOf(main);
    case "roasted_veg":
    case "pickle":
    case "ferment":
      return "produce";
    case "dressing":
    case "sauce":
      return "oils_condiments";
    default:
      return "other";
  }
};

/** What a batch of this recipe takes. `recipe` is already scaled. */
export const needsOfBatch = (recipe: PrepRecipe): Need[] =>
  recipe.inputs.map(({ name, qty, unit, grams }) => ({ name, qty, unit, grams }));

/** When a batch planned for `prepDate` can be eaten, assuming it goes in the fridge. */
export function windowOf(recipe: PrepRecipe, prepDate: string): { from: string; until: string } {
  const from = addDays(prepDate, recipe.readyDays);
  return { from, until: addDays(from, recipe.fridgeDays) };
}

/** The entry a planned batch will put in the pantry. `recipe` is already scaled. */
export function outputOf(recipe: PrepRecipe, batchId: number, prepDate: string): Stocked {
  const { from, until } = windowOf(recipe, prepDate);
  return {
    name: outputName(recipe),
    category: categoryFor(recipe.kind, "fridge", recipe.mainInput),
    kind: "tracked",
    qty: recipe.yieldGrams,
    unit: "g",
    grams: recipe.yieldGrams,
    status: "in",
    madeFrom: {
      batchId,
      kind: recipe.kind,
      mainInput: recipe.mainInput,
      stockKind: stockKindOf(recipe),
      recipeName: recipe.name,
      ratio: ratioOf(recipe),
      inputs: recipe.inputs,
    },
    from,
    useBy: until,
  };
}

/** A batch that is planned and not yet made. */
export interface Planned {
  id: number;
  /** The Monday of the week whose shopping list it is on. */
  week: string;
  prepDate: string;
  /** Scaled to the batch. */
  recipe: PrepRecipe;
}

export async function loadPlanned(): Promise<Planned[]> {
  const rows = await (await getDb()).select().from(prepBatches).where(mine(prepBatches, eq(prepBatches.status, "planned"))).orderBy(prepBatches.id);
  return rows.map((row) => ({
    id: row.id,
    week: row.weekStart,
    prepDate: row.prepDate ?? row.weekStart,
    recipe: scaled(row.recipe, row.scale),
  }));
}

/** What one week's planned batches need, and what they will make. */
export function batchesOf(week: string, planned: readonly Planned[]): Batches {
  const mine = planned.filter((batch) => batch.week === week);
  return {
    needs: mine.flatMap((batch) => needsOfBatch(batch.recipe).map((need) => ({ ...need, date: batch.prepDate }))),
    coming: mine.map((batch) => outputOf(batch.recipe, batch.id, batch.prepDate)),
  };
}
