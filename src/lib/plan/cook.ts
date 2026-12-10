// Marking a meal cooked: the preview, taking it out of the pantry, and undoing that.
// Leftover lunches take nothing, because their food was counted at dinner.
import { and, eq, isNull } from "drizzle-orm";
import { getDb, type Db } from "@/lib/db";
import { cookEvents, intakeLogs, pantryItems, planMeals } from "@/lib/db/schema";
import { UserError } from "@/lib/errors";
import { dishMacros, mealEntry } from "@/lib/intake/meals";
import { amountIn, gramsFor } from "@/lib/pantry/amounts";
import { listPantry, toItem, type PantryRow } from "@/lib/pantry/store";
import type { PantryItem } from "@/lib/pantry/types";
import { eatersOf, outlookFor, servingsOf } from "./board";
import { remainderOf, suggestDeductions, type Suggestion } from "./deduct";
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
  const needs = dish.ingredients.map(({ name, qty, unit, grams }) => ({
    name,
    qty: qty === null ? null : qty * servings,
    unit,
    grams: grams === null ? null : grams * servings,
  }));
  return { ...found, dish, servings, needs, eaters: eatersOf(row, ctx.people) };
}

const cookItem = (item: PantryItem): CookItem => ({
  itemId: item.id,
  name: item.name,
  unit: item.unit ?? "item",
  have: item.qty ?? 0,
  useBy: item.useBy,
});

function previewOf(title: string, servings: number, pantry: PantryItem[], suggestion: Suggestion): CookPreview {
  const tracked = pantry.filter((item) => item.kind === "tracked");
  return {
    title,
    servings,
    lines: tracked
      .filter((item) => suggestion.takes.has(item.id))
      .map((item) => ({ ...cookItem(item), take: suggestion.takes.get(item.id)! })),
    staples: suggestion.staples.map(({ id, name, status }) => ({ itemId: id, name, status })),
    missing: suggestion.missing,
    short: suggestion.short,
    others: tracked.filter((item) => !suggestion.takes.has(item.id)).map(cookItem),
  };
}

/** What cooking this meal would take from the pantry. Changes nothing. */
export const cookPreview = (id: number) =>
  inTurn(async () => {
    const { dish, servings, needs } = await cookable(id);
    const pantry = await listPantry();
    return previewOf(dish.title, servings, pantry, suggestDeductions(needs, pantry));
  });

const changed = () => new UserError("The pantry has changed since this list was made. Close it and open it again.", 404);

/** Takes the confirmed amounts out of the pantry, marks the meal cooked and logs who ate. */
export const cookMeal = (id: number, edits: CookEdits = {}) =>
  inTurn(async () => {
    const { week, row: meal, dish, servings, needs, eaters } = await cookable(id);
    const db = await getDb();
    const macros = await dishMacros(dish);
    const suggested = suggestDeductions(needs, await listPantry()).takes;
    const takes = edits.takes ?? [...suggested].map(([itemId, qty]) => ({ itemId, qty }));

    await db.transaction(async (tx) => {
      requirePlanned(await lockMeal(tx, id));
      const rows = await tx.select().from(pantryItems).for("update");
      const byId = new Map(rows.map((row) => [row.id, row]));
      const deductions: Deductions = { items: [], staples: [] };

      for (const { itemId, qty } of takes) {
        if (!qty) continue;
        const row = byId.get(itemId);
        if (!row) throw changed();
        if (row.kind === "staple") throw new UserError(`${row.name} is a staple, so no amount is taken from it.`);
        // Never below zero: taking more than there is takes all of it.
        const after = remainderOf(row, qty);
        if (after) await tx.update(pantryItems).set(after).where(eq(pantryItems.id, itemId));
        else await tx.delete(pantryItems).where(eq(pantryItems.id, itemId));
        deductions.items.push({ before: snapshotOf(row), after });
      }

      for (const { itemId, status } of edits.staples ?? []) {
        const row = byId.get(itemId);
        if (!row || row.kind !== "staple") throw changed();
        if (row.status === status) continue;
        await tx.update(pantryItems).set({ status }).where(eq(pantryItems.id, itemId));
        deductions.staples.push({ itemId, from: row.status, to: status });
      }

      await tx.insert(cookEvents).values({ planMealId: id, deductions });
      // What it was cooked for stays, however the week changes later.
      await tx.update(planMeals).set({ status: "cooked", servings }).where(eq(planMeals.id, id));
      // One serving each for whoever is eating it; guests have no diary.
      if (eaters.length) {
        await tx.insert(intakeLogs).values(eaters.map((person) => mealEntry(meal, dish, macros, person)));
      }
    });
    return refreshAround(week);
  });

const round = (value: number) => Math.round(value * 10_000) / 10_000;

/**
 * Puts back what one cooking took from one entry. An entry untouched since gets exactly its
 * old amount. One that has changed since keeps the change and gets back what was taken.
 */
async function putBack(tx: Db, { before, after }: Deductions["items"][number]): Promise<void> {
  const [row] = await tx.select().from(pantryItems).where(eq(pantryItems.id, before.id)).for("update");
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
    await tx.update(pantryItems).set({ qty: before.qty, grams: before.grams }).where(eq(pantryItems.id, row.id));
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
  await tx.update(pantryItems).set({ qty, grams }).where(eq(pantryItems.id, row.id));
}

async function putBackStaple(tx: Db, { itemId, from, to }: Deductions["staples"][number]): Promise<void> {
  const [row]: PantryRow[] = await tx.select().from(pantryItems).where(eq(pantryItems.id, itemId)).for("update");
  // Left alone if it has been set to something else since.
  if (row?.kind === "staple" && row.status === to) {
    await tx.update(pantryItems).set({ status: from }).where(eq(pantryItems.id, itemId));
  }
}

/** Takes back "cooked": the pantry is restored, the diary entries go and the meal is planned again. */
export const undoCook = (id: number) =>
  inTurn(async () => {
    const { week } = await findMeal(id);
    await (await getDb()).transaction(async (tx) => {
      if ((await lockMeal(tx, id)).status !== "cooked") throw new UserError("That meal isn't marked cooked.");
      const active = and(eq(cookEvents.planMealId, id), isNull(cookEvents.undoneAt));
      const [event] = await tx.select().from(cookEvents).where(active);
      if (event) {
        for (const item of event.deductions.items) await putBack(tx, item);
        for (const staple of event.deductions.staples) await putBackStaple(tx, staple);
        await tx.update(cookEvents).set({ undoneAt: new Date() }).where(eq(cookEvents.id, event.id));
      }
      await tx.delete(intakeLogs).where(eq(intakeLogs.planMealId, id));
      await tx.update(planMeals).set({ status: "planned" }).where(eq(planMeals.id, id));
    });
    return refreshAround(week);
  });
