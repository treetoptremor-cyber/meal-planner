// One library for everyone to browse and plan from, and only the owner to change. Also the
// owner's own sign-in (ADMIN_EMAIL), the week-plan allowance, and the local test sign-in.
import { readdirSync, readFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockAi, type AiPrompt } from "@/lib/adapters/ai";
import { aiAllowance, planAllowance, takeAiSlot } from "@/lib/adapters/ai/limit";
import { accountFor } from "@/lib/auth/accounts";
import { isOwner, runAs } from "@/lib/auth/current-user";
import { requireOwnerPage } from "@/lib/auth/server";
import { createSessionToken, SESSION_COOKIE, sessionTokenUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import * as t from "@/lib/db/schema";
import { addPerson, addRules, getHousehold, updateSettings } from "@/lib/household/store";
import { getBreakfasts } from "@/lib/breakfast/store";
import { deleteCard, getLibraryState } from "@/lib/library/store";
import { getFoodsState } from "@/lib/nutrition/store";
import { PLAN_MEALS_PURPOSE } from "@/lib/plan/purpose";
import { generatePlan } from "@/lib/plan/store";

const session = vi.hoisted(() => ({ token: undefined as string | undefined }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => (session.token ? { value: session.token } : undefined) }),
}));

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NOW = Date.parse("2027-03-10T12:00:00Z");
let sam: number;
let alex: number;
let cardId: number;

const join = async (at = Date.now() - 30 * DAY) => (await (await getDb()).insert(t.users).values({ createdAt: new Date(at) }).returning())[0].id;

beforeEach(async () => {
  vi.stubEnv("SESSION_SECRET", "unit-test-session-secret-value");
  vi.stubEnv("AI_LIMIT_EVERYONE_PER_MINUTE", "100000");
  session.token = undefined;
  mockAi.reset();
  const db = await getDb();
  for (const table of [t.planExtras, t.planMeals, t.plans, t.imports, t.ingredientFoods, t.libraryCards, t.deletedLinks, t.settings, t.identities, t.rateLimits]) {
    await db.delete(table);
  }
  await db.delete(t.users).where(eq(t.users.id, 2));
  sam = await join();
  alex = await join();
  [{ id: cardId }] = await db
    .insert(t.libraryCards)
    .values({ title: "Bean chili", sourceType: "blog", ingredients: [{ name: "black beans", qty: 100, unit: "g", grams: 100, query: "black beans" }], tags: [], mealTypes: ["breakfast"], sourceLines: [], sourceUrl: "https://example.test/chili", normalizedLink: "example.test/chili" })
    .returning();
});
afterEach(() => vi.unstubAllEnvs());

const as = (user: number) => {
  session.token = createSessionToken(user);
};
const request = (method: string, body?: unknown) =>
  new Request("http://localhost/api/x", {
    method,
    ...(body !== undefined && method !== "GET" && { body: JSON.stringify(body), headers: { "content-type": "application/json" } }),
  });
type Handler = (request: Request, context: { params: Promise<{ id: string }> }) => Promise<Response>;
const idContext = { params: Promise.resolve({ id: "1" }) };

describe("the library is shared", () => {
  it("is the same cards for everyone, and only the owner can change it", async () => {
    const mine = await runAs(1, getLibraryState);
    const theirs = await runAs(sam, getLibraryState);
    expect(theirs.cards.map((card) => card.title)).toEqual(["Bean chili"]);
    expect(theirs.cards.map((card) => card.id)).toEqual(mine.cards.map((card) => card.id));
    expect([mine.canEdit, theirs.canEdit]).toEqual([true, false]);
    expect(isOwner(1)).toBe(true);
    expect(isOwner(sam)).toBe(false);
  });

  it("shows everyone the same food matches, and only the owner may change one", async () => {
    expect(await runAs(1, getFoodsState)).toMatchObject({ canChange: true });
    expect(await runAs(sam, getFoodsState)).toMatchObject({ canChange: false });
  });

  it("lets only the owner type in breakfasts, which become library cards", async () => {
    expect(await runAs(1, getBreakfasts)).toMatchObject({ canType: true });
    const theirs = await runAs(sam, getBreakfasts);
    expect(theirs.canType).toBe(false);
    // Anyone can still choose from the library.
    expect(theirs.library.map((choice) => choice.id)).toContain(cardId);
  });

  it("lets everyone plan with the cards, but their breakfast choices are their own", async () => {
    await runAs(sam, () => updateSettings({ myBreakfasts: [cardId] }));
    expect((await runAs(sam, getBreakfasts)).mine.map((choice) => choice.id)).toEqual([cardId]);
    expect((await runAs(alex, getBreakfasts)).mine).toEqual([]);
  });

  it("takes a deleted card out of everyone's breakfasts", async () => {
    await runAs(1, () => updateSettings({ myBreakfasts: [cardId] }));
    await runAs(sam, () => updateSettings({ myBreakfasts: [cardId] }));
    await runAs(1, () => deleteCard(cardId));
    for (const user of [1, sam]) {
      const [row] = await (await getDb()).select({ mine: t.settings.myBreakfasts }).from(t.settings).where(eq(t.settings.id, user));
      expect(row.mine).toEqual([]);
    }
    expect(await (await getDb()).select().from(t.libraryCards)).toEqual([]);
  });
});

describe("what only the owner can do to the shared library", () => {
  // [what, route file, method, whether it takes an id]
  const OWNER_ONLY: [string, string, string, boolean][] = [
    ["add links", "library", "POST", false],
    ["edit a recipe", "library/[id]", "PUT", true],
    ["delete a recipe", "library/[id]", "DELETE", true],
    ["read a recipe again", "library/[id]/read", "POST", true],
    ["check a recipe", "library/[id]/check", "POST", true],
    ["list imports", "import", "GET", false],
    ["start an import", "import", "POST", false],
    ["read an import", "import/[id]", "GET", true],
    ["add import lines", "import/[id]/lines", "POST", true],
    ["finish an import", "import/[id]/finish", "POST", true],
    ["run an import", "import/[id]/run", "POST", true],
    ["read an import again", "import/[id]/read-again", "POST", true],
    ["collect an import", "import/collect", "POST", false],
    ["get the save key", "save-key", "GET", false],
    ["make a new save key", "save-key", "POST", false],
    ["save from the button", "save", "POST", false],
    ["undo a save", "save/undo", "POST", false],
    ["change a food match", "foods/[id]", "PUT", true],
    ["read typed breakfasts", "breakfasts/parse", "POST", false],
    ["save typed breakfasts", "breakfasts/save", "POST", false],
  ];

  it.each(OWNER_ONLY)("is refused to anyone else: %s", async (_what, file, method) => {
    const routes = (await import(/* @vite-ignore */ `@/app/api/${file}/route`)) as Record<string, Handler>;
    const cards = await (await getDb()).select().from(t.libraryCards);
    as(sam);
    const response = await routes[method](request(method, {}), idContext);
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "Only the app's owner can change the shared library." });
    expect(await (await getDb()).select().from(t.libraryCards)).toEqual(cards);
    expect(await (await getDb()).select().from(t.imports)).toEqual([]);
    expect(mockAi.prompts).toHaveLength(0);
  });

  it("has every one of those routes wrapped for the owner, and nothing else in the library changed by others", () => {
    for (const [, file, method] of OWNER_ONLY) {
      const source = readFileSync(`src/app/api/${file}/route.ts`, "utf8");
      expect(source, `${method} ${file}`).toMatch(new RegExp(`export const ${method} = ownerRoute\\b`));
    }
  });

  it("still lets the owner through, and lets everyone read", async () => {
    const one = (await import("@/app/api/library/[id]/route")) as unknown as Record<string, Handler>;
    const all = (await import("@/app/api/library/route")) as unknown as Record<string, Handler>;
    const context = { params: Promise.resolve({ id: String(cardId) }) };
    as(sam);
    expect((await one.GET(request("GET"), context)).status).toBe(200);
    expect((await all.GET(request("GET"), context)).status).toBe(200);
    as(1);
    expect((await one.DELETE(request("DELETE"), context)).status).toBe(200);
    expect(await (await getDb()).select().from(t.libraryCards)).toEqual([]);
  });

  it("sends anyone else away from the import and save-button pages", async () => {
    as(sam);
    await expect(requireOwnerPage()).rejects.toMatchObject({ digest: expect.stringContaining("/library") });
    as(1);
    expect(await requireOwnerPage()).toBe(1);
    session.token = undefined;
    await expect(requireOwnerPage()).rejects.toMatchObject({ digest: expect.stringContaining("/login") });
  });
});

describe("the owner's own login (ADMIN_EMAIL)", () => {
  const owner = { provider: "google" as const, subject: "g-owner", email: "Owner@Example.test" };

  it("opens the owner's account, even with signups closed, and the same one next time", async () => {
    vi.stubEnv("ADMIN_EMAIL", " owner@example.test ");
    expect(await accountFor(owner, null)).toEqual({ ok: true, userId: 1 });
    expect(await accountFor(owner, null)).toEqual({ ok: true, userId: 1 });
    expect(await (await getDb()).select().from(t.identities)).toMatchObject([{ provider: "google", subject: "g-owner", userId: 1 }]);
  });

  it("needs the provider to have verified the address", async () => {
    vi.stubEnv("ADMIN_EMAIL", "owner@example.test");
    // A login whose email wasn't verified arrives with no email at all.
    expect(await accountFor({ ...owner, email: null }, null)).toEqual({ ok: false, reason: "closed" });
  });

  it("is for no one else, and for no one at all while ADMIN_EMAIL is unset", async () => {
    vi.stubEnv("ADMIN_EMAIL", "owner@example.test");
    expect(await accountFor({ ...owner, subject: "g-other", email: "someone@example.test" }, null)).toEqual({ ok: false, reason: "closed" });
    vi.stubEnv("ADMIN_EMAIL", "");
    expect(await accountFor(owner, null)).toEqual({ ok: false, reason: "closed" });
  });

  it("moves a login that made an ordinary account before ADMIN_EMAIL was set", async () => {
    vi.stubEnv("SIGNUPS_OPEN", "1");
    const early = await accountFor(owner, null);
    expect(early).toMatchObject({ ok: true });
    expect(early).not.toEqual({ ok: true, userId: 1 });
    vi.stubEnv("ADMIN_EMAIL", "owner@example.test");
    expect(await accountFor(owner, null)).toEqual({ ok: true, userId: 1 });
  });

  it("doesn't take over when someone connects it to their own account", async () => {
    vi.stubEnv("ADMIN_EMAIL", "owner@example.test");
    expect(await accountFor(owner, sam)).toEqual({ ok: true, userId: sam });
  });
});

describe("week plans have their own allowance", () => {
  let db: Awaited<ReturnType<typeof getDb>>;
  beforeEach(async () => {
    db = await getDb();
    await db.update(t.users).set({ createdAt: new Date(NOW - 30 * DAY) });
  });
  const ask = (user: number, purpose: string, now = NOW) => runAs(user, () => takeAiSlot(db, purpose, now));
  async function allowed(user: number, times: number, purpose: string, now = NOW) {
    let count = 0;
    for (let i = 0; i < times; i++) if (!(await ask(user, purpose, now))) count++;
    return count;
  }

  it("is 3 a day, then they are told when they can plan again", async () => {
    expect(await allowed(sam, 5, PLAN_MEALS_PURPOSE)).toBe(3);
    expect(await ask(sam, PLAN_MEALS_PURPOSE)).toEqual({
      message: "You've planned 3 weeks today. You can plan another in about 12 hours.",
      retryAfterSeconds: 12 * 3600,
      allowance: true,
    });
  });

  it("doesn't use up the other 10, and they don't use it up", async () => {
    expect(await allowed(sam, 12, "pantry-photo")).toBe(10);
    expect(await allowed(sam, 5, PLAN_MEALS_PURPOSE)).toBe(3);
    const other = await join(NOW - 30 * DAY);
    expect(await allowed(other, 3, PLAN_MEALS_PURPOSE)).toBe(3);
    expect(await allowed(other, 12, "pantry-photo")).toBe(10);
  });

  it("comes back the next day, and can be changed with a setting", async () => {
    expect(await allowed(sam, 5, PLAN_MEALS_PURPOSE)).toBe(3);
    expect(await allowed(sam, 5, PLAN_MEALS_PURPOSE, NOW + DAY)).toBe(3);
    vi.stubEnv("AI_LIMIT_PERSON_PLANS_PER_DAY", "1");
    expect(await allowed(alex, 5, PLAN_MEALS_PURPOSE)).toBe(1);
  });

  it("still counts toward the ceiling everyone shares", async () => {
    vi.stubEnv("AI_LIMIT_EVERYONE_PER_DAY", "4");
    expect(await allowed(sam, 3, PLAN_MEALS_PURPOSE)).toBe(3);
    expect(await allowed(alex, 3, "pantry-photo")).toBe(1);
    expect(await ask(alex, "pantry-photo")).toMatchObject({ message: expect.stringContaining("all its AI requests") });
  });

  it("doesn't limit the owner's planning beyond the owner's own ceiling", async () => {
    expect(await allowed(1, 10, PLAN_MEALS_PURPOSE)).toBe(10);
  });

  it("is shown to people, apart from the rest, and not to the owner", async () => {
    await allowed(sam, 2, PLAN_MEALS_PURPOSE);
    await allowed(sam, 1, "pantry-photo");
    expect(await planAllowance(db, sam, NOW)).toEqual({ left: 1, of: 3 });
    expect(await aiAllowance(db, sam, NOW)).toMatchObject({ left: 9, of: 10 });
    expect(await planAllowance(db, 1, NOW)).toBeNull();
  });
});

describe("a week's second round, which the app asks for by itself", () => {
  const today = Math.floor(Date.now() / DAY) * DAY;
  const at = async (bucket: string) => {
    const rows = await (await getDb()).select().from(t.rateLimits).where(eq(t.rateLimits.bucket, bucket));
    return rows.reduce((sum, row) => sum + row.count, 0);
  };
  const plans = () => at(`ai:user:${sam}:plans`);
  const requests = () => at(`ai:user:${sam}:day`);
  const title = (state: Awaited<ReturnType<typeof generatePlan>>, day: number) => state.days[day].meals[2].title;

  beforeEach(async () => {
    const db = await getDb();
    await db.delete(t.apiCache);
    await db.delete(t.libraryCards);
    // Yesterday's or tomorrow's window would do as well: only that it is one window matters.
    vi.useFakeTimers({ toFake: ["Date"], now: today + 12 * HOUR });
    await runAs(sam, async () => {
      await addPerson("Sam");
      await addRules((await getHousehold()).people[0].id, "peanut", "allergy");
    });
    await db.delete(t.rateLimits);
    // Wednesday's dinner is only safe the second time it is asked for.
    mockAi.setResponse(PLAN_MEALS_PURPOSE, (prompt: AiPrompt) => {
      const { slots, round } = JSON.parse(prompt.input) as { slots: { index: number; day: string }[]; round: number };
      return {
        slots: slots.map(({ index, day }) => ({
          index,
          options: [0, 1, 2].map((option) => {
            const name = day === "Wednesday" && round === 1 ? "peanut butter" : "rice";
            return { title: `${day} ${option} ${round}`, summary: "A dish.", cuisine: null, cook_minutes: 20, ingredients: [{ name, qty: 100, unit: "g", grams: 100, query: name }] };
          }),
        })),
      };
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    mockAi.reset();
  });
  const rounds = () => mockAi.prompts.map((prompt) => (JSON.parse(prompt.input) as { round: number }).round);

  it("runs on someone's last plan, and costs them nothing", async () => {
    vi.stubEnv("AI_LIMIT_PERSON_PLANS_PER_DAY", "1");
    const state = await runAs(sam, () => generatePlan("2027-03-08"));
    expect(rounds()).toEqual([1, 2]);
    expect(title(state, 2)).toBe("Wednesday 0 2");
    expect([await plans(), await requests()]).toEqual([1, 0]);
    expect(await runAs(sam, async () => planAllowance(await getDb(), sam))).toEqual({ left: 0, of: 1 });
    // It is a paid call all the same.
    expect([await at("ai:everyone:day"), await at("ai:everyone:minute")]).toEqual([2, 2]);
  });

  it("doesn't make the next week free: that is a new plan", async () => {
    vi.stubEnv("AI_LIMIT_PERSON_PLANS_PER_DAY", "1");
    await runAs(sam, () => generatePlan("2027-03-08"));
    await expect(runAs(sam, () => generatePlan("2027-03-15"))).rejects.toThrow("You've planned 1 weeks today.");
    expect(rounds()).toEqual([1, 2]);
  });

  it("is stopped by the ceiling everyone shares, and what the first round got right is kept", async () => {
    vi.stubEnv("AI_LIMIT_EVERYONE_PER_DAY", "1");
    const state = await runAs(sam, () => generatePlan("2027-03-08"));
    expect(rounds()).toEqual([1]);
    expect(title(state, 0)).toBe("Monday 0 1");
    expect(state.days[2].meals[2]).toMatchObject({ state: "needs_pick", title: null });
    expect([await plans(), await requests()]).toEqual([1, 0]);
  });

  it("is named nowhere but where the app fills a week", () => {
    const named = readdirSync("src", { recursive: true, encoding: "utf8" })
      .filter((file) => /\.tsx?$/.test(file) && readFileSync(`src/${file}`, "utf8").includes("WEEK_SECOND_ROUND"));
    expect(named.sort()).toEqual(["lib/adapters/ai/limit.ts", "lib/plan/fill.ts", "lib/plan/purpose.ts"]);
  });
});

describe("the local test sign-in", () => {
  const form = (email: string) =>
    new NextRequest("http://localhost/api/auth/test", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ email }).toString(),
    });
  const cookieOf = (response: Response) => new RegExp(`${SESSION_COOKIE}=([^;]+)`).exec(response.headers.get("set-cookie") ?? "")?.[1];

  it("signs in as any email while signups are open, and as the owner for ADMIN_EMAIL", async () => {
    const { POST } = await import("@/app/api/auth/test/route");
    vi.stubEnv("SIGNUPS_OPEN", "1");
    vi.stubEnv("ADMIN_EMAIL", "owner@example.test");
    const someone = await POST(form("someone@example.test"));
    expect(someone.status).toBe(303);
    expect(sessionTokenUser(cookieOf(someone))).toBeGreaterThan(1);
    expect(sessionTokenUser(cookieOf(await POST(form("owner@example.test"))))).toBe(1);
  });

  it("makes no account while signups are closed", async () => {
    const { POST } = await import("@/app/api/auth/test/route");
    const response = await POST(form("someone@example.test"));
    expect(response.headers.get("location")).toBe("/login?error=closed");
    expect(cookieOf(response)).toBeUndefined();
  });

  it("can't open anything on the live site: not without MOCK_EXTERNAL=1, on Vercel, with a real database or without a secret", async () => {
    const { POST } = await import("@/app/api/auth/test/route");
    const { testSignInEnabled } = await import("@/lib/auth/test-sign-in");
    const local = { MOCK_EXTERNAL: "1", VERCEL: "", DATABASE_URL: "", SESSION_SECRET: "unit-test-session-secret-value" };
    const set = (settings: Record<string, string>) => Object.entries(settings).forEach(([name, value]) => vi.stubEnv(name, value));
    vi.stubEnv("SIGNUPS_OPEN", "1");
    vi.stubEnv("ADMIN_EMAIL", "owner@example.test");
    // Each of these is enough by itself, whatever the others say.
    for (const live of [
      { MOCK_EXTERNAL: "" },
      { MOCK_EXTERNAL: "true" },
      { VERCEL: "1" },
      { DATABASE_URL: "postgres://made-up.example.test/db" },
      { SESSION_SECRET: "" },
    ] as Record<string, string>[]) {
      set({ ...local, ...live });
      expect(testSignInEnabled(), JSON.stringify(live)).toBe(false);
      for (const email of ["owner@example.test", "someone@example.test"]) {
        const response = await POST(form(email));
        expect(response.status, JSON.stringify(live)).toBe(404);
        expect(cookieOf(response)).toBeUndefined();
      }
    }
    set(local);
    expect(testSignInEnabled()).toBe(true);
  });
});
