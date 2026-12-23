// How much AI each person can use on the owner's key.
import { z } from "zod";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AiAllowanceError, getAi, mockAi } from "@/lib/adapters/ai";
import { aiAllowance, takeAiSlot } from "@/lib/adapters/ai/limit";
import { resetCallCounters } from "@/lib/adapters/counter";
import { runAs } from "@/lib/auth/current-user";
import { getDb, type Db } from "@/lib/db";
import { apiCache, rateLimits, users } from "@/lib/db/schema";
import { RULE_TERMS_PURPOSE } from "@/lib/household/expand-purpose";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Noon UTC, so an hour either way is the same day. */
const NOW = Date.parse("2027-03-10T12:00:00Z");

let db: Db;
let sam: number;
let alex: number;

const join = async (at: number) => (await db.insert(users).values({ createdAt: new Date(at) }).returning())[0].id;
const ask = (user: number, now = NOW, purpose = "plan") => runAs(user, () => takeAiSlot(db, purpose, now));
async function allowed(user: number, times: number, now = NOW) {
  let count = 0;
  for (let i = 0; i < times; i++) if (!(await ask(user, now))) count++;
  return count;
}

beforeEach(async () => {
  for (const name of ["AI_LIMIT_PER_MINUTE", "AI_LIMIT_PER_DAY"]) vi.stubEnv(name, "");
  vi.stubEnv("AI_LIMIT_EVERYONE_PER_MINUTE", "100000");
  db = await getDb();
  await db.delete(rateLimits);
  await db.delete(apiCache);
  mockAi.reset();
  resetCallCounters();
  sam = await join(NOW - 30 * DAY);
  alex = await join(NOW - 30 * DAY);
});
afterEach(() => {
  vi.unstubAllEnvs();
  mockAi.reset();
});

describe("a person's daily allowance", () => {
  it("is 10 requests, then they are told when they get more", async () => {
    expect(await allowed(sam, 10)).toBe(10);
    expect(await ask(sam)).toEqual({
      message: "You've used today's 10 AI requests. You'll get more in about 12 hours.",
      retryAfterSeconds: 12 * 3600,
      allowance: true,
    });
  });

  it("comes back the next day", async () => {
    expect(await allowed(sam, 12)).toBe(10);
    expect(await allowed(sam, 12, NOW + DAY)).toBe(10);
  });

  it("is their own", async () => {
    expect(await allowed(sam, 12)).toBe(10);
    expect(await allowed(alex, 12)).toBe(10);
  });

  it("holds when the requests arrive together", async () => {
    const results = await Promise.all(Array.from({ length: 25 }, () => ask(sam)));
    expect(results.filter((refused) => refused === null)).toHaveLength(10);
  });

  it("can be changed with a setting", async () => {
    vi.stubEnv("AI_LIMIT_PERSON_PER_DAY", "3");
    expect(await allowed(sam, 12)).toBe(3);
  });
});

describe("the first day", () => {
  it("allows 30", async () => {
    const fresh = await join(NOW - HOUR);
    expect(await allowed(fresh, 35)).toBe(30);
    expect((await ask(fresh))?.message).toBe("You've used the 30 AI requests for your first day. You'll get 10 a day starting in about 23 hours.");
  });

  it("is the 24 hours from joining, so midnight doesn't give a second 30", async () => {
    const late = Date.parse("2027-03-10T23:30:00Z");
    const fresh = await join(late);
    expect(await allowed(fresh, 20, late + 10 * 60_000)).toBe(20);
    expect(await allowed(fresh, 20, late + 2 * HOUR)).toBe(10);
  });

  it("is followed by the ordinary 10", async () => {
    const fresh = await join(NOW - DAY - HOUR);
    expect(await allowed(fresh, 35)).toBe(10);
  });
});

describe("the owner", () => {
  it("has no personal allowance", async () => {
    expect(await allowed(1, 19)).toBe(19);
  });

  it("can still use AI when everyone else has used theirs up", async () => {
    vi.stubEnv("AI_LIMIT_EVERYONE_PER_DAY", "5");
    expect(await allowed(sam, 8)).toBe(5);
    expect(await ask(1)).toBeNull();
  });
});

describe("the ceiling for everyone together", () => {
  beforeEach(() => vi.stubEnv("AI_LIMIT_EVERYONE_PER_DAY", "12"));

  it("stops people who still have some of their own left", async () => {
    expect(await allowed(sam, 10)).toBe(10);
    expect(await allowed(alex, 10)).toBe(2);
    expect((await ask(alex))?.message).toBe("The app has used all its AI requests for today. They come back in about 12 hours.");
  });

  it("doesn't take from a person's allowance when it refuses them", async () => {
    expect(await allowed(sam, 10)).toBe(10);
    expect(await allowed(alex, 10)).toBe(2);
    expect(await aiAllowance(db, alex, NOW)).toMatchObject({ left: 8, of: 10 });
  });

  it("isn't used up by someone retrying after they have run out", async () => {
    vi.stubEnv("AI_LIMIT_PERSON_PER_DAY", "2");
    expect(await allowed(sam, 50)).toBe(2);
    expect(await allowed(alex, 2)).toBe(2);
  });
});

it("everyone but the owner shares 1,000 requests a day unless a setting says otherwise", async () => {
  vi.stubEnv("AI_LIMIT_EVERYONE_PER_DAY", "");
  await db.insert(rateLimits).values({ bucket: "ai:everyone:day", windowStart: new Date(Math.floor(NOW / DAY) * DAY), count: 998 });
  expect(await allowed(sam, 5)).toBe(2);
  expect((await ask(alex))?.message).toMatch(/^The app has used all its AI requests for today\./);
  // The owner's own ceiling is still 300.
  vi.stubEnv("AI_LIMIT_PER_MINUTE", "100000");
  await db.insert(rateLimits).values({ bucket: "ai:day", windowStart: new Date(Math.floor(NOW / DAY) * DAY), count: 299 });
  expect(await allowed(1, 3)).toBe(1);
});

describe("food rules", () => {
  const rules = (user: number) => ask(user, NOW, RULE_TERMS_PURPOSE);

  it("can still be looked up by someone with nothing left, on a day with nothing left", async () => {
    vi.stubEnv("AI_LIMIT_EVERYONE_PER_DAY", "10");
    expect(await allowed(sam, 12)).toBe(10);
    expect(await rules(sam)).toBeNull();
  });

  it("have a limit of their own", async () => {
    vi.stubEnv("AI_LIMIT_PERSON_RULES_PER_DAY", "3");
    for (let i = 0; i < 3; i++) expect(await rules(sam)).toBeNull();
    expect(await rules(sam)).not.toBeNull();
    expect(await ask(sam)).toBeNull();
  });
});

describe("through the AI adapter", () => {
  const request = (input: string) => ({ purpose: "caps-test", promptVersion: "1", instructions: "x", input, schema: z.any() });

  it("an answer already stored costs nothing, even with nothing left", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: NOW });
    try {
      mockAi.setResponse("caps-test", { ok: true });
      await runAs(sam, () => getAi().generate(request("same")));
      vi.stubEnv("AI_LIMIT_PERSON_PER_DAY", "1");
      await expect(runAs(sam, () => getAi().generate(request("different")))).rejects.toThrow(AiAllowanceError);
      await expect(runAs(sam, () => getAi().generate(request("same")))).resolves.toBeDefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it("batch jobs are offered to the owner and nobody else", () => {
    mockAi.setBatchMode(true);
    expect(runAs(1, () => getAi().batch)).not.toBeNull();
    expect(runAs(sam, () => getAi().batch)).toBeNull();
  });
});

describe("what someone is shown", () => {
  it("counts down, and is nothing for the owner", async () => {
    expect(await aiAllowance(db, sam, NOW)).toEqual({ left: 10, of: 10, resets: "in about 12 hours", first: false, appResets: null });
    await allowed(sam, 4);
    expect(await aiAllowance(db, sam, NOW)).toMatchObject({ left: 6 });
    expect(await aiAllowance(db, 1, NOW)).toBeNull();
  });

  it("says when it is their first day, and when the whole app has run out", async () => {
    const newcomer = await join(NOW - 20 * HOUR);
    expect(await aiAllowance(db, newcomer, NOW)).toMatchObject({ of: 30, first: true, resets: "in about 4 hours", appResets: null });
    vi.stubEnv("AI_LIMIT_EVERYONE_PER_DAY", "2");
    await allowed(alex, 2);
    expect(await aiAllowance(db, sam, NOW)).toMatchObject({ left: 10, appResets: "in about 12 hours" });
  });
});
