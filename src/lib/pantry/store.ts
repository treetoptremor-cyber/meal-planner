import { mine } from "@/lib/auth/current-user";
import { and, asc, eq, sql } from "drizzle-orm";
import { normalizeIngredientName } from "@/lib/cache/normalize";
import { getDb, type Db } from "@/lib/db";
import { pantryItems, prepBatches } from "@/lib/db/schema";
import { UserError } from "@/lib/errors";
import { getHousehold } from "@/lib/household/store";
import { gramsFor, normalizeDraft } from "./amounts";
import type { ItemDraft, ItemSource, PantryItem, PantryState } from "./types";

export type PantryRow = typeof pantryItems.$inferSelect;

export const toItem = (row: PantryRow): PantryItem => ({
  id: row.id,
  name: row.name,
  category: row.category,
  kind: row.kind,
  qty: row.qty,
  unit: row.unit,
  grams: row.grams,
  status: row.status,
  useBy: row.useBy,
  source: row.source,
  addedAt: row.addedAt.toISOString(),
  madeFrom: row.madeFrom,
});

/** Earliest use-by first; items without a date last. */
export async function listPantry(): Promise<PantryItem[]> {
  const rows = await (await getDb())
    .select()
    .from(pantryItems).where(mine(pantryItems))
    .orderBy(sql`${pantryItems.useBy} asc nulls last`, asc(pantryItems.name), asc(pantryItems.id));
  return rows.map(toItem);
}

export async function getPantry(): Promise<PantryState> {
  const [items, { settings }] = await Promise.all([listPantry(), getHousehold()]);
  return { items, units: settings.units };
}

const columns = (draft: ItemDraft) => ({ ...draft, normalizedName: normalizeIngredientName(draft.name) });

/**
 * Saves confirmed items. Tracked items are added as separate entries, so each keeps its
 * own use-by date. A staple already in the pantry is updated instead of listed twice.
 */
export async function addItems(drafts: ItemDraft[], source: ItemSource, within?: Db): Promise<PantryRow[]> {
  const db = within ?? (await getDb());
  return db.transaction(async (tx) => {
    const saved: PantryRow[] = [];
    for (const draft of drafts) {
      const values = columns(normalizeDraft(draft));
      if (values.kind === "staple") {
        const [existing] = await tx
          .select({ id: pantryItems.id })
          .from(pantryItems)
          .where(mine(pantryItems, and(eq(pantryItems.kind, "staple"), eq(pantryItems.normalizedName, values.normalizedName))));
        if (existing) {
          saved.push(
            ...(await tx
              .update(pantryItems)
              .set({ ...values, source, addedAt: new Date() })
              .where(mine(pantryItems, eq(pantryItems.id, existing.id)))
              .returning()),
          );
          continue;
        }
      }
      saved.push(...(await tx.insert(pantryItems).values({ ...values, source }).returning()));
    }
    return saved;
  });
}

async function rememberName(tx: Db, batchId: number, names: string[]): Promise<void> {
  const [batch] = await tx.select({ names: prepBatches.names }).from(prepBatches).where(mine(prepBatches, eq(prepBatches.id, batchId)));
  if (!batch) return;
  await tx
    .update(prepBatches)
    .set({ names: [...new Set([...batch.names, ...names])] })
    .where(mine(prepBatches, eq(prepBatches.id, batchId)));
}

const notFound = () => new UserError("That item is no longer in the pantry.", 404);

export async function updateItem(id: number, patch: Partial<ItemDraft>): Promise<void> {
  const db = await getDb();
  await db.transaction(async (tx) => {
    const [row] = await tx.select().from(pantryItems).where(mine(pantryItems, eq(pantryItems.id, id))).for("update");
    if (!row) throw notFound();
    const current = toItem(row);
    const next: ItemDraft = {
      name: patch.name ?? current.name,
      category: patch.category ?? current.category,
      kind: patch.kind ?? current.kind,
      qty: patch.qty === undefined ? current.qty : patch.qty,
      unit: patch.unit === undefined ? current.unit : patch.unit,
      grams: current.grams,
      status: patch.status ?? current.status,
      useBy: patch.useBy === undefined ? current.useBy : patch.useBy,
    };
    // A staple that becomes tracked has no earlier amount, so keep its weight estimate.
    const previous = current.kind === "staple" ? { ...current, qty: next.qty, unit: next.unit } : current;
    next.grams = next.kind === "staple" && patch.grams === undefined ? current.grams : gramsFor(next, previous, patch.grams);
    await tx.update(pantryItems).set(columns(normalizeDraft(next))).where(mine(pantryItems, eq(pantryItems.id, id)));
    // A new name for something prepped is remembered, so renaming it can't hide what's in it.
    if (row.madeFrom && next.name !== row.name) await rememberName(tx, row.madeFrom.batchId, [row.name, next.name]);
  });
}

export async function deleteItem(id: number): Promise<void> {
  const deleted = await (await getDb())
    .delete(pantryItems)
    .where(mine(pantryItems, eq(pantryItems.id, id)))
    .returning({ id: pantryItems.id });
  if (!deleted.length) throw notFound();
}
