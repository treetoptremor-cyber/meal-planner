import { mine } from "@/lib/auth/current-user";
// Ticking off the shopping list: what was bought goes into the pantry, with a weight and a
// use-by date, and unticking takes it out again. No external calls.
import { and, eq, ne } from "drizzle-orm";
import { getDb, type Db } from "@/lib/db";
import { pantryItems, plans, shoppingItems } from "@/lib/db/schema";
import { UserError } from "@/lib/errors";
import { addDays, localToday } from "@/lib/pantry/amounts";
import { shelfLifeDays } from "@/lib/pantry/shelf-life";
import { addItems } from "@/lib/pantry/store";
import { isStapleCategory } from "@/lib/pantry/types";
import { matchKey } from "./foods";
import { snapshotOf } from "./snapshot";
import { inTurn, refreshAround } from "./store";
import type { PantryChange, PantrySnapshot } from "./types";

type Line = typeof shoppingItems.$inferSelect;

async function buy(tx: Db, line: Line, today: string): Promise<PantryChange> {
  // Bought food is never a prepped entry.
  const here = (await tx.select().from(pantryItems).where(mine(pantryItems)).for("update")).filter(
    (item) => !item.madeFrom && matchKey(item.name) === line.key,
  );
  const staples = here.filter((item) => item.kind === "staple");
  const tracked = here.some((item) => item.kind === "tracked");

  // A staple already listed is restocked rather than listed twice.
  if (staples.length && !tracked) {
    const restocked: PantrySnapshot[] = [];
    for (const item of staples) {
      if (item.status === "in") continue;
      restocked.push(snapshotOf(item));
      await tx
        .update(pantryItems)
        .set({
          status: "in",
          addedAt: new Date(),
          useBy: addDays(today, shelfLifeDays(item.name, item.category)),
          grams: line.grams ?? item.grams,
        })
        .where(mine(pantryItems, eq(pantryItems.id, item.id)));
    }
    return { added: null, restocked };
  }

  const [added] = await addItems(
    [
      {
        name: line.name,
        category: line.section,
        kind: !tracked && isStapleCategory(line.section) ? "staple" : "tracked",
        qty: line.qty,
        unit: line.unit,
        grams: line.grams,
        status: "in",
        useBy: addDays(today, shelfLifeDays(line.name, line.section)),
      },
    ],
    "shopping",
    tx,
  );
  return { added: snapshotOf(added), restocked: [] };
}

const SAME: (keyof PantrySnapshot)[] = ["name", "category", "kind", "qty", "unit", "grams", "status", "useBy"];

async function unbuy(tx: Db, change: PantryChange): Promise<void> {
  const current = async (id: number) => {
    const [row] = await tx.select().from(pantryItems).where(mine(pantryItems, eq(pantryItems.id, id))).for("update");
    return row ? snapshotOf(row) : null;
  };
  if (change.added) {
    const now = await current(change.added.id);
    if (now && SAME.some((key) => now[key] !== change.added![key])) {
      throw new UserError("It has been used or edited since, so it stays ticked. Change it in your pantry.");
    }
    if (now) await tx.delete(pantryItems).where(mine(pantryItems, eq(pantryItems.id, now.id)));
  }
  for (const before of change.restocked) {
    const now = await current(before.id);
    if (now?.kind !== "staple" || now.status !== "in") continue;
    const { status, useBy, grams, addedAt } = before;
    await tx
      .update(pantryItems)
      .set({ status, useBy, grams, addedAt: new Date(addedAt) })
      .where(mine(pantryItems, eq(pantryItems.id, before.id)));
  }
}

/** Ticks a shopping line off, or unticks it. Doing either twice changes nothing more. */
export const setChecked = (id: number, checked: boolean, today = localToday(), purchasedGrams?: number) =>
  inTurn(async () => {
    const db = await getDb();
    const [found] = await db
      .select({ week: plans.weekStart })
      .from(shoppingItems)
      .innerJoin(plans, eq(shoppingItems.planId, plans.id))
      .where(mine(shoppingItems, eq(shoppingItems.id, id)));
    if (!found) throw new UserError("That's no longer on the list.", 404);

    await db.transaction(async (tx) => {
      const [line] = await tx.select().from(shoppingItems).where(mine(shoppingItems, eq(shoppingItems.id, id))).for("update");
      if (!line || line.checked === checked) return;
      if (checked) {
        const amount = purchasedGrams ? { qty: purchasedGrams, unit: "g" as const, grams: purchasedGrams } : {};
        const pantryChange = await buy(tx, { ...line, ...amount }, today);
        await tx.update(shoppingItems).set({ checked, pantryChange, ...amount }).where(mine(shoppingItems, eq(shoppingItems.id, id)));
        return;
      }
      if (line.pantryChange) await unbuy(tx, line.pantryChange);
      // If more of this food is already on the list, the two become one line again.
      const [twin] = await tx
        .select({ id: shoppingItems.id })
        .from(shoppingItems)
        .where(mine(shoppingItems, 
          and(
            eq(shoppingItems.planId, line.planId),
            eq(shoppingItems.key, line.key),
            eq(shoppingItems.checked, false),
            ne(shoppingItems.id, id),
          ),
        ));
      if (twin) await tx.delete(shoppingItems).where(mine(shoppingItems, eq(shoppingItems.id, id)));
      else await tx.update(shoppingItems).set({ checked, pantryChange: null }).where(mine(shoppingItems, eq(shoppingItems.id, id)));
    });
    return refreshAround(found.week);
  });
