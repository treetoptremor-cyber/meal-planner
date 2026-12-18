import { eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getDb } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { isOwner, OWNER_ID } from "./current-user";
import { SESSION_COOKIE, sessionTokenUser } from "./session";

// Second line of defense behind the proxy: pages and API handlers check again, and find out
// whose data the request is for.

/** The signed-in account, or null. An account that has been deleted is signed out. */
export async function sessionUserId(): Promise<number | null> {
  const id = sessionTokenUser((await cookies()).get(SESSION_COOKIE)?.value);
  if (id === null || id === OWNER_ID) return id;
  const [row] = await (await getDb()).select({ id: users.id }).from(users).where(eq(users.id, id));
  return row ? row.id : null;
}

export async function hasSession(): Promise<boolean> {
  return (await sessionUserId()) !== null;
}

/** For pages: the signed-in account, or off to the login page. */
export async function requireSession(): Promise<number> {
  const id = await sessionUserId();
  if (id === null) redirect("/login");
  return id;
}

/** For pages that change the shared library: anyone else is sent to the library itself. */
export async function requireOwnerPage(): Promise<number> {
  const id = await requireSession();
  if (!isOwner(id)) redirect("/library");
  return id;
}

export const unauthorized = () => Response.json({ error: "Unauthorized" }, { status: 401 });
