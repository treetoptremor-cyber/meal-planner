// Which pantry entry, if any, a kitchen basic is. Matched the way the shopping list matches, so
// the two never disagree: a staple listed as "kosher salt" is the salt. Browser-safe.
import { matchKey } from "@/lib/plan/foods";
import { STOCK_LEVELS, type PantryItem } from "./types";

/**
 * For each basic named, the entry to show, or null when it isn't in the pantry. A staple comes
 * before a measured amount of the same food. Of several staples, the best stocked is shown,
 * because one that is in already covers the week. Batch-prepped food is never a basic.
 */
export function basicEntries(names: readonly string[], items: readonly PantryItem[]): (PantryItem | null)[] {
  const keyed = items.filter((item) => !item.madeFrom).map((item) => ({ item, key: matchKey(item.name) }));
  return names.map((name) => {
    const wanted = matchKey(name);
    const rank = (item: PantryItem) =>
      (item.kind === "staple" ? 0 : 100) + STOCK_LEVELS.indexOf(item.status) * 2 + (item.name === name ? 0 : 1);
    const found = keyed.filter((entry) => entry.key === wanted).map((entry) => entry.item);
    return found.sort((a, b) => rank(a) - rank(b))[0] ?? null;
  });
}
