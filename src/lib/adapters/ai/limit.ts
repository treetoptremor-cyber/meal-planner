// The limit on real AI calls, so a stuck button, a bug or a stolen session can't run up a
// bill. Cache hits cost nothing and aren't counted.
import type { Db } from "@/lib/db";
import { readEnv } from "@/lib/env";
import { takeSlot } from "@/lib/rate-limit";

export const AI_LIMITS = [
  {
    bucket: "ai:minute",
    env: "AI_LIMIT_PER_MINUTE",
    max: 20,
    windowMs: 60_000,
    message: "That's a lot of AI requests at once. Wait a minute, then try again.",
  },
  {
    bucket: "ai:day",
    env: "AI_LIMIT_PER_DAY",
    max: 300,
    windowMs: 24 * 60 * 60_000,
    message: "Today's AI limit is used up. It starts again at midnight UTC.",
  },
] as const;

/** The setting if it is a whole number of at least 1, else the default. */
const maximum = (env: string, fallback: number) => {
  const value = Number(readEnv(env));
  return Number.isInteger(value) && value >= 1 ? value : fallback;
};

/** Counts one AI request. Returns why not, if a limit is already reached. */
export async function takeAiSlot(db: Db): Promise<{ message: string; retryAfterSeconds: number } | null> {
  for (const { bucket, env, max, windowMs, message } of AI_LIMITS) {
    const { ok, retryAfterSeconds } = await takeSlot(db, { bucket, max: maximum(env, max), windowMs });
    if (!ok) return { message, retryAfterSeconds };
  }
  return null;
}
