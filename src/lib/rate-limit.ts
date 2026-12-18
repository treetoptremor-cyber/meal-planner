// A basic limit on how often something may happen, counted in the database so that it holds
// across server instances. Fixed windows: up to `max` in each `windowMs` of the clock.
import { and, eq, lt, or, sql } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { rateLimits } from "@/lib/db/schema";

/** Longer than any window used, so a row this old counts for nothing. */
const STALE_MS = 2 * 24 * 60 * 60_000;

export interface Limit {
  bucket: string;
  max: number;
  windowMs: number;
  /** For a single window that begins at a moment of its own, rather than on the clock. */
  start?: Date;
}

export const windowStartOf = ({ windowMs, start }: Limit, now: number) => start ?? new Date(Math.floor(now / windowMs) * windowMs);

/**
 * Counts one use, in one statement so that requests arriving together can't all slip under.
 * `retryAfterSeconds` is 0 when the use is allowed.
 */
export async function takeSlot(db: Db, limit: Limit, now = Date.now()): Promise<{ ok: boolean; retryAfterSeconds: number }> {
  const start = windowStartOf(limit, now);
  const [row] = await db
    .insert(rateLimits)
    .values({ bucket: limit.bucket, windowStart: start, count: 1 })
    .onConflictDoUpdate({
      target: [rateLimits.bucket, rateLimits.windowStart],
      set: { count: sql`${rateLimits.count} + 1` },
    })
    .returning({ count: rateLimits.count });
  // A new window starts: clear this bucket's old ones, and anything long dead, such as
  // the rows of an address that never came back.
  if (row.count === 1) {
    await db
      .delete(rateLimits)
      .where(
        or(
          and(eq(rateLimits.bucket, limit.bucket), lt(rateLimits.windowStart, start)),
          lt(rateLimits.windowStart, new Date(now - STALE_MS)),
        ),
      );
  }
  const ok = row.count <= limit.max;
  return { ok, retryAfterSeconds: ok ? 0 : Math.max(1, Math.ceil((start.getTime() + limit.windowMs - now) / 1000)) };
}

/** Gives back one use taken in the current window. */
export async function releaseSlot(db: Db, limit: Limit, now = Date.now()): Promise<void> {
  await db
    .update(rateLimits)
    .set({ count: sql`greatest(${rateLimits.count} - 1, 0)` })
    .where(and(eq(rateLimits.bucket, limit.bucket), eq(rateLimits.windowStart, windowStartOf(limit, now))));
}

export async function clearBucket(db: Db, bucket: string): Promise<void> {
  await db.delete(rateLimits).where(eq(rateLimits.bucket, bucket));
}
