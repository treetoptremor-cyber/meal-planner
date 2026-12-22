// The one-time question before a first shopping list: which kitchen basics are already at
// home? Planning never waits for the answer. A cook who skips it, or has none of them, gets a
// list that includes the basics the week's meals use.
import { getDb } from "@/lib/db";
import { basicsAsked, markBasicsAsked } from "@/lib/household/store";
import { BASICS, type BasicsState } from "./basics";
import { addItems, listPantry } from "./store";
import type { ItemDraft } from "./types";

/**
 * Whether to ask. Only a cook with no staples at all is asked, and only once: someone who
 * already keeps oils or spices in the pantry has told us what they have.
 */
export async function getBasics(): Promise<BasicsState> {
  const [asked, items] = await Promise.all([basicsAsked(), listPantry()]);
  return { needed: !asked && !items.some((item) => item.kind === "staple"), basics: BASICS };
}

const stapleDraft = (name: string, category: ItemDraft["category"]): ItemDraft => ({
  name,
  category,
  kind: "staple",
  qty: null,
  unit: null,
  grams: null,
  status: "in",
  useBy: null,
});

/**
 * Puts the basics the user has into the pantry as staples that are in, and remembers the
 * question was answered. An empty list means "none of these", or "skip": nothing is added and
 * the question is not asked again. Answering twice adds nothing twice.
 */
export async function saveBasics(have: readonly string[]): Promise<BasicsState> {
  const wanted = new Set(have);
  const drafts = BASICS.filter((basic) => wanted.has(basic.name)).map((basic) => stapleDraft(basic.name, basic.category));
  // Reading it here also creates the settings row, which can't be done from inside the transaction.
  await basicsAsked();
  const db = await getDb();
  await db.transaction(async (tx) => {
    if (drafts.length) await addItems(drafts, "manual", tx);
    await markBasicsAsked(tx);
  });
  return getBasics();
}
