// Reads what the prep book is built from. Depends only on the database, so the planner, the
// library and the diary can all use it.
import { eq } from "drizzle-orm";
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
});

export async function loadPrepBook(within?: Db): Promise<PrepBook> {
  const db = within ?? (await getDb());
  const [items, batches, templates] = await Promise.all([
    db.select({ name: pantryItems.name, madeFrom: pantryItems.madeFrom }).from(pantryItems),
    db.select().from(prepBatches),
    db.select().from(prepRecipes).where(eq(prepRecipes.starter, false)),
  ]);
  return buildBook({
    stocked: items.flatMap(({ name, madeFrom }) => (madeFrom ? [{ name, madeFrom }] : [])),
    planned: batches.filter((batch) => batch.status === "planned").map(({ recipe, names }) => ({ recipe, names })),
    made: batches.flatMap(({ status, recipe, madeFrom, names }) =>
      status === "made" && madeFrom ? [{ recipe, madeFrom, names }] : [],
    ),
    templates: templates.map(recipeOf),
  });
}
