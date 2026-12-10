// Slows password guessing (deferred from phase 0). Each address gets a few tries, and all
// addresses together have a ceiling, in case the address is disguised. A successful login
// doesn't count. On Vercel, x-forwarded-for is set by Vercel and can't be forged; elsewhere
// it can, and then the shared ceiling is what holds.
import { createHash } from "node:crypto";
import type { Db } from "@/lib/db";
import { clearBucket, releaseSlot, takeSlot, type Limit } from "@/lib/rate-limit";

export const LOGIN_PER_ADDRESS = { max: 10, windowMs: 15 * 60_000 };
export const LOGIN_OVERALL = { bucket: "login:all", max: 100, windowMs: 60 * 60_000 };

const addressLimit = (headers: Headers): Limit => {
  const address = headers.get("x-forwarded-for")?.split(",")[0].trim() || "unknown";
  // Hashed, so addresses aren't kept.
  return { bucket: `login:${createHash("sha256").update(address).digest("hex")}`, ...LOGIN_PER_ADDRESS };
};

/** Counts an attempt. False if there have been too many; then the password isn't looked at. */
export async function takeLoginAttempt(db: Db, headers: Headers): Promise<boolean> {
  // In this order, so one address that keeps trying doesn't use up everyone's allowance.
  return (await takeSlot(db, addressLimit(headers))).ok && (await takeSlot(db, LOGIN_OVERALL)).ok;
}

export async function loginSucceeded(db: Db, headers: Headers): Promise<void> {
  await clearBucket(db, addressLimit(headers).bucket);
  await releaseSlot(db, LOGIN_OVERALL);
}
