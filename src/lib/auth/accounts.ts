// Which account a Google or Apple login opens.
import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { identities, users } from "@/lib/db/schema";
import { readEnv } from "@/lib/env";
import type { ProviderId } from "./oauth";

export type SignIn = { ok: true; userId: number } | { ok: false; reason: "closed" | "taken" };

/** New accounts are made only while SIGNUPS_OPEN is 1. Existing ones can always sign in. */
export const signupsOpen = () => readEnv("SIGNUPS_OPEN") === "1";

/**
 * The account for this login. `link` is the signed-in account that asked to connect it.
 * Logins are matched on the provider's own id only, never on email, so nobody gets into an
 * account by controlling an address.
 */
export async function accountFor(
  who: { provider: ProviderId; subject: string; email: string | null },
  link: number | null,
): Promise<SignIn> {
  const db = await getDb();
  return db.transaction(async (tx) => {
    const same = and(eq(identities.provider, who.provider), eq(identities.subject, who.subject));
    const [known] = await tx.select().from(identities).where(same);
    if (known) {
      return link !== null && known.userId !== link ? { ok: false, reason: "taken" } : { ok: true, userId: known.userId };
    }
    let userId = link;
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
