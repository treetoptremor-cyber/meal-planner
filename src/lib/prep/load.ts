import { mine } from "@/lib/auth/current-user";
// Reads what the prep book is built from. Depends only on the database, so the planner, the
// library and the diary can all use it.
import { asc, desc, eq, isNotNull, or } from "drizzle-orm";
import { getDb, type Db } from "@/lib/db";
import { pantryItems, prepBatches, prepRecipes } from "@/lib/db/schema";
import { buildBook, type PrepBook } from "./book";
import type { PrepRecipe } from "./types";

export type TemplateRow = typeof prepRecipes.$inferSelect;
export type BatchRow = typeof prepBatches.$inferSelect;

export const recipeOf = (row: TemplateRow): PrepRecipe => ({
  name: row.name,
  kind: row.kind,
  method: row.method,
  mainInput: row.mainInput,
  inputs: row.inputs,
  yieldGrams: row.yieldGrams,
  minutes: row.minutes,
  readyDays: row.readyDays,
  fridgeDays: row.fridgeDays,
  freezerDays: row.freezerDays,
  note: row.note,
  guess: row.guess,
  breakfast: row.breakfast,
  portions: row.portions,
  ...(row.bowlGrams !== null && { bowlGrams: row.bowlGrams }),
});

export async function loadPrepBook(within?: Db): Promise<PrepBook> {
  const db = within ?? (await getDb());
  const [items, batches, templates] = await Promise.all([
    // Batches of one food can differ in their cooked weight, and the last read wins: the entry
    // to use soonest, as cooking takes it first, and the latest made.
    db
      .select({ name: pantryItems.name, unit: pantryItems.unit, madeFrom: pantryItems.madeFrom })
      .from(pantryItems)
      .where(mine(pantryItems, or(eq(pantryItems.kind, "tracked"), isNotNull(pantryItems.madeFrom))))
      .orderBy(desc(pantryItems.useBy), desc(pantryItems.id)),
    db.select().from(prepBatches).where(mine(prepBatches)).orderBy(asc(prepBatches.madeAt), asc(prepBatches.id)),
    db.select().from(prepRecipes).where(mine(prepRecipes, eq(prepRecipes.starter, false))),
  ]);
  return buildBook({
    stocked: items,
    planned: batches.filter((batch) => batch.status === "planned").map(({ recipe, names }) => ({ recipe, names })),
    made: batches.flatMap(({ status, recipe, madeFrom, names }) =>
      status === "made" && madeFrom ? [{ recipe, madeFrom, names }] : [],
    ),
    templates: templates.map(recipeOf),
  });
}
