// A shopping list shared by link. Whoever has the link can read the list and tick things off,
// with no account: the link itself is the key. Ticks go into the sharer's pantry, as their own do.
import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { mine } from "@/lib/auth/current-user";
import { getDb } from "@/lib/db";
import { shoppingShares } from "@/lib/db/schema";
import type { PlanState } from "./types";

/** 32 random bytes, so a link can't be guessed. */
export const shareToken = z.string().regex(/^[A-Za-z0-9_-]{43}$/, "That link isn't right.");

/** The account's link, if its list is shared. */
export async function getShare(): Promise<{ token: string | null }> {
  const [row] = await (await getDb()).select({ token: shoppingShares.token }).from(shoppingShares).where(mine(shoppingShares));
  return { token: row?.token ?? null };
}

/** Shares the list. Already shared, it keeps the link it has. */
export async function startSharing(): Promise<{ token: string }> {
  const db = await getDb();
  await db.insert(shoppingShares).values({ token: randomBytes(32).toString("base64url") }).onConflictDoNothing({ target: shoppingShares.userId });
  const { token } = await getShare();
  return { token: token! };
}

/** The link stops working, for everyone who has it. */
export async function stopSharing(): Promise<{ token: null }> {
  await (await getDb()).delete(shoppingShares).where(mine(shoppingShares));
  return { token: null };
}

/** Whose list a link opens, or null if it opens none. */
export async function shareOwner(token: string): Promise<number | null> {
  if (!shareToken.safeParse(token).success) return null;
  // The link is how someone with no account says whose list they want.
  const [row] = await (await getDb()).select({ userId: shoppingShares.userId }).from(shoppingShares).where(eq(shoppingShares.token, token));
  return row?.userId ?? null;
}

/** What someone with the link sees: the list and nothing else of the week or the household. */
export interface SharedList {
  week: string;
  planned: boolean;
  units: PlanState["units"];
  shopping: PlanState["shopping"];
}

export const sharedList = ({ week, planned, units, shopping }: PlanState): SharedList => ({ week, planned, units, shopping });
