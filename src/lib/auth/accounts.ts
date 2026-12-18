// Which account a Google or Apple login opens.
import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { identities, users } from "@/lib/db/schema";
import { readEnv } from "@/lib/env";
import { OWNER_ID } from "./current-user";
import type { ProviderId } from "./oauth";

export type SignIn = { ok: true; userId: number } | { ok: false; reason: "closed" | "taken" };

/** New accounts are made only while SIGNUPS_OPEN is 1. Existing ones can always sign in. */
export const signupsOpen = () => readEnv("SIGNUPS_OPEN") === "1";

/** The owner's email. A login the provider has verified for this address opens the owner's account. */
export const adminEmail = () => readEnv("ADMIN_EMAIL")?.trim().toLowerCase() || null;

/**
 * The account for this login. `link` is the signed-in account that asked to connect it.
 * Logins are matched on the provider's own id only, never on email, so nobody gets into an
 * account by controlling an address. The one exception is ADMIN_EMAIL: `who.email` is set only
 * when the provider has verified it, and that address opens the owner's account, even before
 * signups are open and even if the same login made an ordinary account earlier.
 */
export async function accountFor(
  who: { provider: ProviderId; subject: string; email: string | null },
  link: number | null,
): Promise<SignIn> {
  const db = await getDb();
  const admin = adminEmail();
  const claimsOwner = link === null && admin !== null && who.email?.toLowerCase() === admin;
  return db.transaction(async (tx) => {
    const same = and(eq(identities.provider, who.provider), eq(identities.subject, who.subject));
    const [known] = await tx.select().from(identities).where(same);
    if (known && claimsOwner && known.userId !== OWNER_ID) {
      await tx.update(identities).set({ userId: OWNER_ID }).where(same);
      return { ok: true, userId: OWNER_ID };
    }
    if (known) {
      return link !== null && known.userId !== link ? { ok: false, reason: "taken" } : { ok: true, userId: known.userId };
    }
    let userId = claimsOwner ? OWNER_ID : link;
    if (userId === null) {
      if (!signupsOpen()) return { ok: false, reason: "closed" };
      [{ id: userId }] = await tx.insert(users).values({ email: who.email }).returning({ id: users.id });
    }
    await tx.insert(identities).values({ provider: who.provider, subject: who.subject, userId });
    return { ok: true, userId };
  });
}

export async function connectedProviders(userId: number): Promise<ProviderId[]> {
  const rows = await (await getDb()).select().from(identities).where(eq(identities.userId, userId));
  return rows.map((row) => row.provider);
}
