import { mine } from "@/lib/auth/current-user";
import { eq } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { planMeals } from "@/lib/db/schema";
import { UserError } from "@/lib/errors";
import type { MealRow } from "./board";

/** Reads the meal again inside a transaction, so two requests can't both act on it. */
export async function lockMeal(tx: Db, id: number): Promise<MealRow> {
  const [row] = await tx.select().from(planMeals).where(mine(planMeals, eq(planMeals.id, id))).for("update");
  if (!row) throw new UserError("That meal is no longer planned.", 404);
  return row;
}
