import { mine } from "@/lib/auth/current-user";
// Marking a meal cooked: the preview, taking it out of the pantry, and undoing that.
// Leftover lunches take nothing, because their food was counted at dinner.
import { and, eq, isNull } from "drizzle-orm";
import { getDb, type Db } from "@/lib/db";
import { cookEvents, intakeLogs, pantryItems, planMeals } from "@/lib/db/schema";
import { UserError } from "@/lib/errors";
import { findViolations } from "@/lib/household/match";
import { hardRulesForEaters } from "@/lib/household/rules";
import type { HardRule } from "@/lib/household/types";
import { dishMacros, eatenDish, mealEntry } from "@/lib/intake/meals";
import { amountIn, formatDate, gramsFor } from "@/lib/pantry/amounts";
import { listPantry, toItem, type PantryRow } from "@/lib/pantry/store";
import type { PantryItem } from "@/lib/pantry/types";
import { backToPlan, factorOf } from "./portion";
import { eatersOf, outlookFor, recipeServings, requiredEaters, servingsOf } from "./board";
import { insideDish, needsFor } from "./dish";
import { loadExtrasWith, withExtras } from "./extras";
import { notReady, remainderOf, suggestDeductions, type Suggestion } from "./deduct";
import { snapshotOf } from "./snapshot";
import { lockMeal } from "./lock";
import { findMeal, inTurn, loadContext, refreshAround, requirePlanned } from "./store";
import type { CookEdits, CookItem, CookPreview, Deductions } from "./types";

/** The meal, if it is one that can be cooked now. */
async function cookable(id: number) {
  const found = await findMeal(id);
  const { board, row } = found;
  if (row.kind === "leftover") {
    throw new UserError("Leftovers come out of the pantry when their dinner is cooked.");
  }
  if (row.status === "skipped") throw new UserError("That meal is marked skipped. Take that back first.");
  requirePlanned(row);
  const ctx = await loadContext();
  const { dish } = outlookFor(row, board, ctx);
  // A meal that isn't safe is never shown, so there is nothing to confirm.
  if (!dish) throw new UserError("Pick a meal here before marking it cooked.");
  const servings = servingsOf(row, board, ctx);
  const cookedServings = recipeServings(row, board, ctx);
  const needs = needsFor(dish, cookedServings);
  const rules = hardRulesForEaters(ctx.people, requiredEaters(row, board, ctx));
  return { ...found, dish, servings, cookedServings, needs, date: row.date, eaters: eatersOf(row, ctx.people), preps: ctx.preps, rules };
}

/** Says so when this prepped entry holds something an eater can't have. */
export function prepWarning(item: PantryItem, rules: readonly HardRule[]): string | null {
  if (!item.madeFrom) return null;
  const broken = findViolations([item.name, ...item.madeFrom.contents], rules);
  const words = [...new Set(broken.map((violation) => violation.term))];
  return words.length ? `Holds ${words.join(", ")}, which someone eating this can't have.` : null;
}

export function cookItem(item: PantryItem, rules: readonly HardRule[] = [], on?: string): CookItem {
  const waiting = notReady(item, on) ? `Not ready until ${formatDate(item.madeFrom!.readyOn!)}.` : null;
  const warning = [prepWarning(item, rules), waiting].filter(Boolean).join(" ") || null;
  return {
    itemId: item.id,
    name: item.name,
    unit: item.unit ?? "item",
    have: item.qty ?? 0,
    useBy: item.useBy,
    ...(warning && { warning }),
  };
}

export function previewOf(
  title: string,
  servings: number,
  pantry: PantryItem[],
  suggestion: Suggestion,
  rules: readonly HardRule[] = [],
  on?: string,
): CookPreview {
  const tracked = pantry.filter((item) => item.kind === "tracked");
  return {
    title,
    servings,
    lines: tracked
      .filter((item) => suggestion.takes.has(item.id))
      .map((item) => ({ ...cookItem(item, rules, on), take: suggestion.takes.get(item.id)! })),
    staples: suggestion.staples.map(({ id, name, status }) => ({ itemId: id, name, status })),
    missing: suggestion.missing,
    short: suggestion.short,
    others: tracked.filter((item) => !suggestion.takes.has(item.id)).map((item) => cookItem(item, rules, on)),
  };
}

/** What cooking this meal would take from the pantry. Changes nothing. */
export const cookPreview = (id: number) =>
  inTurn(async () => {
    const { dish, servings, needs, rules, date } = await cookable(id);
    const pantry = await listPantry();
    return previewOf(dish.title, servings, pantry, suggestDeductions(needs, pantry, false, date), rules, date);
  });

export const changed = () =>
  new UserError("The pantry has changed since this list was made. Close it and open it again.", 404);

/**
 * Takes the confirmed amounts out of the pantry, inside a transaction. Returns what changed,
 * for undoing, and what was inside any prepped food taken.
 */
export async function takeOut(
  tx: Db,
  takes: NonNullable<CookEdits["takes"]>,
  staples: NonNullable<CookEdits["staples"]>,
): Promise<{ deductions: Deductions; contents: string[] }> {
  const rows = await tx.select().from(pantryItems).where(mine(pantryItems)).for("update");
  const byId = new Map(rows.map((row) => [row.id, row]));
  const deductions: Deductions = { items: [], staples: [] };
  const contents: string[] = [];

  for (const { itemId, qty } of takes) {
    if (!qty) continue;
    const row = byId.get(itemId);
    if (!row) throw changed();
    if (row.kind === "staple") throw new UserError(`${row.name} is a staple, so no amount is taken from it.`);
    // Never below zero: taking more than there is takes all of it.
    const after = remainderOf(row, qty);
    if (after) await tx.update(pantryItems).set(after).where(mine(pantryItems, eq(pantryItems.id, itemId)));
    else await tx.delete(pantryItems).where(mine(pantryItems, eq(pantryItems.id, itemId)));
    deductions.items.push({ before: snapshotOf(row), after });
    if (row.madeFrom) contents.push(row.name, row.madeFrom.recipeName, ...row.madeFrom.contents);
  }

  for (const { itemId, status } of staples) {
    const row = byId.get(itemId);
    if (!row || row.kind !== "staple") throw changed();
    if (row.status === status) continue;
    await tx.update(pantryItems).set({ status }).where(mine(pantryItems, eq(pantryItems.id, itemId)));
    deductions.staples.push({ itemId, from: row.status, to: status });
  }
  return { deductions, contents };
}

/** Takes the confirmed amounts out of the pantry, marks the meal cooked and logs who ate. */
export const cookMeal = (id: number, edits: CookEdits = {}) =>
  inTurn(async () => {
    const { week, board, row: meal, dish, servings, cookedServings, needs, date, eaters, preps } = await cookable(id);
    const db = await getDb();
    const suggested = suggestDeductions(needs, await listPantry(), false, date).takes;
    const takes = edits.takes ?? [...suggested].map(([itemId, qty]) => ({ itemId, qty }));
    // What goes with it is eaten with it. Its own food comes out of the pantry when it is made.
    const eaten = eatenDish(withExtras(dish, await loadExtrasWith(meal, board, await loadContext())), preps);
    eaten.portionFactor = factorOf(meal.portion?.planned);
    const macros = await dishMacros(eaten);

    await db.transaction(async (tx) => {
      requirePlanned(await lockMeal(tx, id));
      const { deductions, contents } = await takeOut(tx, takes, edits.staples ?? []);
      await tx.insert(cookEvents).values({ planMealId: id, deductions });
      // What went into it stays with the meal, so its leftovers are checked against it too.
      const prepContents = [...new Set([...insideDish(dish, preps), ...contents])];
      // What it was cooked for stays, however the week changes later.
      // Equal totals can hide different dinner and lunch portions. Always freeze the total.
      const portion = { planned: null, ...meal.portion, cookedServings, cookedDish: dish };
      await tx.update(planMeals).set({ status: "cooked", servings, portion, prepContents }).where(mine(planMeals, eq(planMeals.id, id)));
      // One serving each for whoever is eating it; guests have no diary.
      if (eaters.length) {
        const logged = { ...eaten, extra: [...new Set([...eaten.extra, ...contents])] };
        await tx.insert(intakeLogs).values(eaters.map((person) => mealEntry(meal, logged, macros, person)));
      }
    });
    return refreshAround(week);
  });

const round = (value: number) => Math.round(value * 10_000) / 10_000;

/**
 * Puts back what one cooking took from one entry. An entry untouched since gets exactly its
 * old amount. One that has changed since keeps the change and gets back what was taken.
 */
export async function putBack(tx: Db, { before, after }: Deductions["items"][number]): Promise<void> {
  const [row] = await tx.select().from(pantryItems).where(mine(pantryItems, eq(pantryItems.id, before.id))).for("update");
  const taken = {
    qty: round((before.qty ?? 0) - (after?.qty ?? 0)),
    unit: before.unit,
    grams: before.grams === null || (after && after.grams === null) ? null : round(before.grams - (after?.grams ?? 0)),
  };
  const restored = { ...before, addedAt: new Date(before.addedAt) };

  if (!row) {
    // Used up by this cooking, or removed since: either way what was taken comes back.
    await tx.insert(pantryItems).values(after ? { ...restored, qty: taken.qty, grams: taken.grams } : restored);
    return;
  }
  // Made into a staple since: those have no amount.
  if (row.kind === "staple") return;
  const current = toItem(row);
  if (after && row.unit === before.unit && row.qty === after.qty && row.grams === after.grams) {
    await tx.update(pantryItems).set({ qty: before.qty, grams: before.grams }).where(mine(pantryItems, eq(pantryItems.id, row.id)));
    return;
  }
  const more = amountIn(taken, current);
  if (more === null) {
    // Now counted in a unit that can't be compared: keep the two apart.
    const { id: _id, ...entry } = restored;
    void _id;
    await tx.insert(pantryItems).values({ ...entry, qty: taken.qty, grams: taken.grams });
    return;
  }
  const qty = round((current.qty ?? 0) + more);
  const grams =
    current.grams !== null && taken.grams !== null
      ? round(current.grams + taken.grams)
      : gramsFor({ qty, unit: current.unit }, current);
  await tx.update(pantryItems).set({ qty, grams }).where(mine(pantryItems, eq(pantryItems.id, row.id)));
}

export async function putBackStaple(tx: Db, { itemId, from, to }: Deductions["staples"][number]): Promise<void> {
  const [row]: PantryRow[] = await tx.select().from(pantryItems).where(mine(pantryItems, eq(pantryItems.id, itemId))).for("update");
  // Left alone if it has been set to something else since.
  if (row?.kind === "staple" && row.status === to) {
    await tx.update(pantryItems).set({ status: from }).where(mine(pantryItems, eq(pantryItems.id, itemId)));
  }
}

/** Takes back "cooked": the pantry is restored, the diary entries go and the meal is planned again. */
export const undoCook = (id: number) =>
  inTurn(async () => {
    const { week } = await findMeal(id);
    await (await getDb()).transaction(async (tx) => {
      const locked = await lockMeal(tx, id);
      if (locked.status !== "cooked") throw new UserError("That meal isn't marked cooked.");
      const active = and(eq(cookEvents.planMealId, id), isNull(cookEvents.undoneAt));
      const [event] = await tx.select().from(cookEvents).where(mine(cookEvents, active));
      if (event) {
        for (const item of event.deductions.items) await putBack(tx, item);
        for (const staple of event.deductions.staples) await putBackStaple(tx, staple);
        await tx.update(cookEvents).set({ undoneAt: new Date() }).where(mine(cookEvents, eq(cookEvents.id, event.id)));
      }
      await tx.delete(intakeLogs).where(mine(intakeLogs, eq(intakeLogs.planMealId, id)));
      await tx
        .update(planMeals)
        .set({ status: "planned", portion: backToPlan(locked.portion), rating: null, prepContents: [] })
        .where(mine(planMeals, eq(planMeals.id, id)));
    });
    return refreshAround(week);
  });
