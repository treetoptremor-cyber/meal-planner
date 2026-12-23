import { eq } from "drizzle-orm";
import { isDeepStrictEqual } from "node:util";
import { getNutrition } from "@/lib/adapters/nutrition";
import { mine } from "@/lib/auth/current-user";
import { getDb } from "@/lib/db";
import { intakeLogs, planMeals } from "@/lib/db/schema";
import { UserError } from "@/lib/errors";
import { dishMacros } from "@/lib/intake/meals";
import { storedFoods } from "@/lib/nutrition/engine";
import { outlookFor } from "./board";
import { lockMeal } from "./lock";
import { currentServing, factorOf, portionError, UNKNOWN_BASE, UNKNOWN_CUP, weightOf, type MealPortion, type Serving } from "./portion";
import { basisFor, cupKeys } from "./portion-basis";
import { findMeal, inTurn, loadContext, refreshAround } from "./store";
import type { PortionEdit } from "./validation";

/** A single row owns both the original cooking scale and its last diary correction.
 * Only base quantities from the server and locally cached food matches are trusted. */
export const editPortion = (id: number, edit: PortionEdit) =>
  inTurn(async () => {
    const { row, board, week } = await findMeal(id);
    const { dish } = outlookFor(row, board, await loadContext());
    if (!dish || row.status === "skipped") throw new UserError("Choose a meal before setting its portion.");
    const db = await getDb();
    const done = row.status === "cooked" || row.status === "eaten";
    const old = row.portion;
    const measured = edit.action === "set" && edit.measured ? edit.measured : old?.measured;
    let serving: Serving | null = null;
    if (edit.action === "set") {
      // Meals cooked before portion snapshots still have their original diary dish.
      const [legacy] = done && !old?.cookedDish
        ? await db.select({ dish: intakeLogs.dish }).from(intakeLogs).where(mine(intakeLogs, eq(intakeLogs.planMealId, id))).limit(1)
        : [];
      const recipe = legacy?.dish ?? dish;
      const foods = await storedFoods(cupKeys(recipe), getNutrition().mode, db);
      const { baseGrams, cup } = basisFor(recipe, foods, measured);
      if (!baseGrams) throw new UserError(UNKNOWN_BASE);
      const from = weightOf(edit.from ?? edit.unit, cup);
      const to = weightOf(edit.unit, cup);
      if (!from || !to) throw new UserError(UNKNOWN_CUP);
      const grams = edit.amount * from;
      const problem = portionError(grams);
      if (problem) throw new UserError(problem);
      serving = { grams, baseGrams, unit: edit.unit, amount: from === to ? edit.amount : grams / to };
    } else if (edit.action === "undo") {
      if (!done || old?.previous === undefined) throw new UserError("There’s no portion change to undo.");
      serving = old.previous;
    }
    const portion: MealPortion | null = done
      ? { planned: null, ...old, measured, correction: serving, previous: edit.action === "undo" ? undefined : currentServing(old) }
      : serving || measured ? { planned: serving, measured } : null;
    await db.transaction(async (tx) => {
      const locked = await lockMeal(tx, id);
      if (!isDeepStrictEqual(row, locked)) throw new UserError("That meal changed. Open it again to set the portion.");
      await tx.update(planMeals).set({ portion }).where(mine(planMeals, eq(planMeals.id, id)));
      if (!done) return;
      // Retain each person's own serving count and what was in their meal when logged.
      const logs = await tx.select().from(intakeLogs).where(mine(intakeLogs, eq(intakeLogs.planMealId, id)));
      for (const log of logs) {
        if (!log.dish) continue;
        const adjusted = { ...log.dish, portionFactor: factorOf(serving) };
        const macros = await dishMacros(adjusted, tx);
        await tx.update(intakeLogs).set({ dish: adjusted, macros }).where(mine(intakeLogs, eq(intakeLogs.id, log.id)));
      }
    });
    return refreshAround(week);
  });
