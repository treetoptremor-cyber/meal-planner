import { mine } from "@/lib/auth/current-user";
// Eating a planned meal: "Ate it" for a leftover lunch, and changing who ate any meal.
// Neither touches the pantry: that food was taken out when it was cooked.
import { and, eq, inArray } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { intakeLogs, planMeals } from "@/lib/db/schema";
import { UserError } from "@/lib/errors";
import { dishMacros, eatenDish, mealEntry } from "@/lib/intake/meals";
import { settled } from "@/lib/prep/book";
import { dishOf, eatersOf, findRow, outlookFor, prepsFor, servingsOf } from "./board";
import { isSafe } from "./dish";
import { loadExtrasWith, withExtras } from "./extras";
import { backToPlan, currentServing, factorOf } from "./portion";
import { lockMeal } from "./lock";
import { findMeal, inTurn, loadContext, refreshAround, requirePlanned } from "./store";

/** Marks a leftover lunch eaten and logs one serving for each person eating it. */
export const eatLeftovers = (id: number) =>
  inTurn(async () => {
    const { week, board, row } = await findMeal(id);
    if (row.kind !== "leftover") throw new UserError("Mark this meal cooked instead.");
    if (row.status === "skipped") throw new UserError("That meal is marked skipped. Take that back first.");
    requirePlanned(row);
    const ctx = await loadContext();
    const { dish: shown } = outlookFor(row, board, ctx);
    if (!shown) throw new UserError("There are no leftovers to eat here yet.");
    const dinner = findRow(board, row.leftoverOf);
    const dish = eatenDish(withExtras(shown, await loadExtrasWith(row, board, ctx)), dinner ? prepsFor(dinner, ctx) : ctx.preps);
    dish.portionFactor = factorOf(row.portion?.planned);
    const servings = servingsOf(row, board, ctx);
    const eaters = eatersOf(row, ctx.people);
    const macros = await dishMacros(dish);

    await (await getDb()).transaction(async (tx) => {
      requirePlanned(await lockMeal(tx, id));
      const portion = { planned: null, ...row.portion, cookedDish: shown };
      await tx.update(planMeals).set({ status: "eaten", servings, portion }).where(mine(planMeals, eq(planMeals.id, id)));
      if (eaters.length) await tx.insert(intakeLogs).values(eaters.map((person) => mealEntry(row, dish, macros, person)));
    });
    return refreshAround(week);
  });

const notEaten = () => new UserError("That meal isn't marked eaten.");

export const undoEaten = (id: number) =>
  inTurn(async () => {
    const { week } = await findMeal(id);
    await (await getDb()).transaction(async (tx) => {
      const locked = await lockMeal(tx, id);
      if (locked.status !== "eaten") throw notEaten();
      await tx.delete(intakeLogs).where(mine(intakeLogs, eq(intakeLogs.planMealId, id)));
      await tx.update(planMeals).set({ status: "planned", portion: backToPlan(locked.portion) }).where(mine(planMeals, eq(planMeals.id, id)));
    });
    return refreshAround(week);
  });

/** Sets who ate a cooked or eaten meal, and how many servings each. */
export const setAte = (id: number, ate: { personId: number; servings: number }[]) =>
  inTurn(async () => {
    const { week, board, row } = await findMeal(id);
    const done = (status: string) => status === "cooked" || status === "eaten";
    const early = () => new UserError("Mark this meal cooked or eaten first.");
    if (!done(row.status)) throw early();

    const ctx = await loadContext();
    const db = await getDb();
    const logged = await db.select().from(intakeLogs).where(mine(intakeLogs, eq(intakeLogs.planMealId, id)));
    const source = row.kind === "leftover" ? findRow(board, row.leftoverOf) : row;
    // What was eaten is the meal as already logged; with nobody logged yet, the meal as planned.
    const before = logged.find((entry) => entry.dish)?.dish;
    const own = before ? null : row.portion?.cookedDish ?? (source && dishOf(source, ctx));
    const planned = own ? withExtras(own, await loadExtrasWith(row, board, ctx)) : null;
    const dish = before ?? (planned ? eatenDish(planned, prepsFor(source!, ctx)) : null);
    if (dish && !before) dish.portionFactor = factorOf(currentServing(row.portion));
    const added = ate.filter((entry) => !logged.some((old) => old.personId === entry.personId));
    for (const { personId } of added) {
      const person = ctx.people.find((item) => item.id === personId);
      if (!person) throw new UserError("Someone chosen is no longer in the household.", 404);
      if (!dish) throw new UserError("There's no meal here to log.");
      if (!isSafe(dish, person.hardRules, settled(ctx.preps))) {
        throw new UserError(
          `This meal doesn't fit ${person.name}'s rules, so it isn't logged for them. If they ate something else, add it in their notes.`,
        );
      }
    }
    const macros = dish ? await dishMacros(dish) : null;

    await db.transaction(async (tx) => {
      if (!done((await lockMeal(tx, id)).status)) throw early();
      const keep = new Set(ate.map((entry) => entry.personId));
      const dropped = logged.filter((entry) => !keep.has(entry.personId)).map((entry) => entry.id);
      if (dropped.length) await tx.delete(intakeLogs).where(mine(intakeLogs, inArray(intakeLogs.id, dropped)));
      for (const { personId, servings } of ate) {
        const theirs = and(eq(intakeLogs.planMealId, id), eq(intakeLogs.personId, personId));
        if (added.some((entry) => entry.personId === personId)) {
          await tx.insert(intakeLogs).values(mealEntry(row, dish!, macros!, personId, servings));
        } else {
          await tx.update(intakeLogs).set({ servings }).where(mine(intakeLogs, theirs));
        }
      }
    });
    return refreshAround(week);
  });
