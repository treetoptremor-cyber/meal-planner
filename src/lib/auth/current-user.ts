// Whose data the running code may touch. API handlers and pages enter it with `runAs`; every
// query on a private table is filtered with `mine`, and every insert takes its owner from here.
import { AsyncLocalStorage } from "node:async_hooks";
import { and, eq, type SQL } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";

/** The account that existed before there were accounts. It owns all earlier data. */
export const OWNER_ID = 1;

// On globalThis so every Next.js route bundle shares one store.
const globals = globalThis as typeof globalThis & { __mealPlannerUser?: AsyncLocalStorage<number> };
const store = (globals.__mealPlannerUser ??= new AsyncLocalStorage<number>());

export function runAs<T>(userId: number, work: () => T): T {
  return store.run(userId, work);
}

export function currentUserId(): number {
  const id = store.getStore();
  if (id !== undefined) return id;
  // Unit tests call the stores directly, as the owner.
  if (process.env.VITEST) return OWNER_ID;
  throw new Error("No signed-in user for this work");
}

export const currentUserIdOrNull = (): number | null => store.getStore() ?? (process.env.VITEST ? OWNER_ID : null);

/** A `where` for the signed-in user's own rows, narrowed by any further conditions. */
export function mine(table: { userId: AnyPgColumn }, ...conditions: (SQL | undefined)[]): SQL {
  return and(eq(table.userId, currentUserId()), ...conditions)!;
}
