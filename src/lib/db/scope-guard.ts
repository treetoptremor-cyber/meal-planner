// Tests only: refuses any query the app makes against a private table without saying whose
// rows it wants. It turns a forgotten `mine(...)` into a failing test instead of a leak.
import type { Logger } from "drizzle-orm";

const PRIVATE = [
  "people", "pantry_items", "ingredient_foods", "library_cards", "imports", "deleted_links",
  "plans", "plan_meals", "shopping_items", "cook_events", "plan_extras", "intake_logs",
  "prep_recipes", "prep_seed", "prep_batches",
];

export function unscopedTable(query: string): string | null {
  if (/^\s*insert\b/i.test(query)) return null;
  const main = /\b(?:from|update)\s+"(\w+)"/i.exec(query)?.[1];
  if (!main) return null;
  if (main === "settings") return /"settings"\."id" = \$/.test(query) ? null : main;
  if (!PRIVATE.includes(main)) return null;
  return new RegExp(`"${main}"\\."user_id" = \\$`).test(query) ? null : main;
}

export const scopeGuard: Logger = {
  logQuery(query) {
    const table = unscopedTable(query);
    if (!table) return;
    // A test may look at every row to check what happened. App code may not.
    const limit = Error.stackTraceLimit;
    Error.stackTraceLimit = 60;
    const frames = (new Error().stack ?? "").split("\n");
    Error.stackTraceLimit = limit;
    if (!frames.some((frame) => /\/src\/(lib|app)\//.test(frame) && !/\/src\/lib\/db\//.test(frame))) return;
    throw new Error(`Query on "${table}" is not limited to the signed-in user: ${query}`);
  },
};
