// The limits on real AI calls. Cache hits cost nothing and aren't counted.
//
// The owner has a ceiling a minute and a day, so a stuck button, a bug or a stolen session
// can't run up a bill. Everyone else has an allowance a day (a bigger one for their first 24
// hours), and all of them together share a ceiling of their own, apart from the owner's.
import { and, eq } from "drizzle-orm";
import { currentUserId, OWNER_ID } from "@/lib/auth/current-user";
import type { Db } from "@/lib/db";
import { rateLimits, users } from "@/lib/db/schema";
import { readEnv } from "@/lib/env";
import { RULE_TERMS_PURPOSE } from "@/lib/household/expand-purpose";
import { PLAN_MEALS_PURPOSE, WEEK_SECOND_ROUND } from "@/lib/plan/purpose";
import { releaseSlot, takeSlot, windowStartOf, type Limit } from "@/lib/rate-limit";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

export const AI_LIMITS = [
  {
    bucket: "ai:minute",
    env: "AI_LIMIT_PER_MINUTE",
    max: 20,
    windowMs: MINUTE,
    message: "That's a lot of AI requests at once. Wait a minute, then try again.",
  },
  {
    bucket: "ai:day",
    env: "AI_LIMIT_PER_DAY",
    max: 300,
    windowMs: DAY,
    message: "Today's AI limit is used up. It starts again at midnight UTC.",
  },
] as const;

/** For everyone but the owner. */
export const PERSON_LIMITS = {
  perDay: { env: "AI_LIMIT_PERSON_PER_DAY", max: 10 },
  firstDay: { env: "AI_LIMIT_PERSON_FIRST_DAY", max: 30 },
  everyonePerMinute: { env: "AI_LIMIT_EVERYONE_PER_MINUTE", max: 20 },
  everyonePerDay: { env: "AI_LIMIT_EVERYONE_PER_DAY", max: 1000 },
  /**
   * Planning a week is the biggest request and the one people try a few ways, so it has an
   * allowance of its own, apart from the rest. It still counts toward the shared ceilings.
   * One new meal (Something new) is an ordinary request. The app's own second round for a week is
   * part of that week's plan, so it costs the person nothing, even after their last plan.
   */
  plansPerDay: { env: "AI_LIMIT_PERSON_PLANS_PER_DAY", max: 3 },
  /**
   * Looking up what else a food rule should catch (what "lupin" hides in) is part of keeping
   * someone's allergies safe, so it never waits on the allowance or the shared daily ceiling.
   */
  rulesPerDay: { env: "AI_LIMIT_PERSON_RULES_PER_DAY", max: 20 },
};

/** The setting if it is a whole number of at least 1, else the default. */
const maximum = (env: string, fallback: number) => {
  const value = Number(readEnv(env));
  return Number.isInteger(value) && value >= 1 ? value : fallback;
};
const maxOf = (limit: { env: string; max: number }) => maximum(limit.env, limit.max);

export interface Refusal {
  message: string;
  retryAfterSeconds: number;
  /** A daily limit on someone other than the owner: waiting a moment won't help. */
  allowance: boolean;
}

const wait = (seconds: number) => {
  const hours = Math.round(seconds / 3600);
  if (hours >= 2) return `in about ${hours} hours`;
  if (seconds > 45 * 60) return "in about an hour";
  return `in about ${Math.max(1, Math.ceil(seconds / 60))} minutes`;
};

const planLimit = (userId: number): Limit => ({ bucket: `ai:user:${userId}:plans`, max: maxOf(PERSON_LIMITS.plansPerDay), windowMs: DAY });

/** The limit on one person's own requests right now. */
function personLimit(userId: number, joined: Date, now: number): Limit & { first: boolean } {
  // The first 24 hours are one window from the moment they joined, so midnight doesn't double it.
  if (now < joined.getTime() + DAY) {
    return { bucket: `ai:user:${userId}:first`, max: maxOf(PERSON_LIMITS.firstDay), windowMs: DAY, start: joined, first: true };
  }
  return { bucket: `ai:user:${userId}:day`, max: maxOf(PERSON_LIMITS.perDay), windowMs: DAY, first: false };
}

const everyoneToday = (): Limit => ({ bucket: "ai:everyone:day", max: maxOf(PERSON_LIMITS.everyonePerDay), windowMs: DAY });

async function usedOf(db: Db, limit: Limit, now: number): Promise<number> {
  const [row] = await db
    .select({ count: rateLimits.count })
    .from(rateLimits)
    .where(and(eq(rateLimits.bucket, limit.bucket), eq(rateLimits.windowStart, windowStartOf(limit, now))));
  return row?.count ?? 0;
}

async function joinedAt(db: Db, userId: number): Promise<Date | null> {
  const [row] = await db.select({ at: users.createdAt }).from(users).where(eq(users.id, userId));
  return row?.at ?? null;
}

/** Counts one AI request. Returns why not, if a limit is already reached. */
export async function takeAiSlot(db: Db, purpose = "", now = Date.now()): Promise<Refusal | null> {
  const userId = currentUserId();
  if (userId === OWNER_ID) {
    for (const { bucket, env, max, windowMs, message } of AI_LIMITS) {
      const { ok, retryAfterSeconds } = await takeSlot(db, { bucket, max: maximum(env, max), windowMs }, now);
      if (!ok) return { message, retryAfterSeconds, allowance: false };
    }
    return null;
  }

  const joined = await joinedAt(db, userId);
  if (!joined) return { message: "This account no longer exists.", retryAfterSeconds: 60, allowance: true };
  const rules = purpose === RULE_TERMS_PURPOSE;
  const plan = purpose === PLAN_MEALS_PURPOSE;
  // Null for a week's second round, which nobody can ask for by itself: `fillWeek` alone names it.
  const own =
    purpose === WEEK_SECOND_ROUND
      ? null
      : rules
        ? { bucket: `ai:user:${userId}:rules`, max: maxOf(PERSON_LIMITS.rulesPerDay), windowMs: DAY, first: false }
        : plan
          ? { ...planLimit(userId), first: false }
          : personLimit(userId, joined, now);

  // Their own limit first, so someone who is out can't use up the shared one by retrying.
  const mine = own && (await takeSlot(db, own, now));
  if (own && mine && !mine.ok) {
    const when = wait(mine.retryAfterSeconds);
    const message = plan
      ? `You've planned ${own.max} weeks today. You can plan another ${when}.`
      : own.first
        ? `You've used the ${own.max} AI requests for your first day. You'll get ${maxOf(PERSON_LIMITS.perDay)} a day starting ${when}.`
        : `You've used today's ${own.max} AI requests. You'll get more ${when}.`;
    return { message, retryAfterSeconds: mine.retryAfterSeconds, allowance: true };
  }

  const minute = { bucket: "ai:everyone:minute", max: maxOf(PERSON_LIMITS.everyonePerMinute), windowMs: MINUTE };
  const busy = await takeSlot(db, minute, now);
  if (!busy.ok) {
    if (own) await releaseSlot(db, own, now);
    return { message: AI_LIMITS[0].message, retryAfterSeconds: busy.retryAfterSeconds, allowance: false };
  }
  if (rules) return null;

  const all = await takeSlot(db, everyoneToday(), now);
  if (!all.ok) {
    if (own) await releaseSlot(db, own, now);
    return {
      message: `The app has used all its AI requests for today. They come back ${wait(all.retryAfterSeconds)}.`,
      retryAfterSeconds: all.retryAfterSeconds,
      allowance: true,
    };
  }
  return null;
}

export interface AiAllowance {
  left: number;
  of: number;
  /** When they get more: "in about 3 hours". */
  resets: string;
  /** Their first 24 hours, which have a bigger allowance. */
  first: boolean;
  /** When the whole app gets more, if everyone together has used it up for the day. */
  appResets: string | null;
}

/** What someone has left of their own allowance, for showing them. Null for the owner. */
export async function aiAllowance(db: Db, userId: number, now = Date.now()): Promise<AiAllowance | null> {
  if (userId === OWNER_ID) return null;
  const joined = await joinedAt(db, userId);
  if (!joined) return null;
  const limit = personLimit(userId, joined, now);
  const everyone = everyoneToday();
  const [mine, all] = await Promise.all([usedOf(db, limit, now), usedOf(db, everyone, now)]);
  const resets = ({ windowMs, ...rest }: Limit) =>
    wait(Math.ceil((windowStartOf({ windowMs, ...rest }, now).getTime() + windowMs - now) / 1000));
  return {
    left: Math.max(0, limit.max - mine),
    of: limit.max,
    resets: resets(limit),
    first: limit.first,
    appResets: all >= everyone.max ? resets(everyone) : null,
  };
}

/** What someone has left of their week plans for the day, for showing them. Null for the owner. */
export async function planAllowance(db: Db, userId: number, now = Date.now()): Promise<{ left: number; of: number } | null> {
  if (userId === OWNER_ID || !(await joinedAt(db, userId))) return null;
  const limit = planLimit(userId);
  return { left: Math.max(0, limit.max - (await usedOf(db, limit, now))), of: limit.max };
}
