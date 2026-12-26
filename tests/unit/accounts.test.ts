// Accounts: one person must not be able to see or change anything of another's.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { count, eq } from "drizzle-orm";
import { generateKeyPair, SignJWT, type JWTVerifyGetKey } from "jose";
import { NextRequest } from "next/server";
import ts from "typescript";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as oauthCallback } from "@/app/api/auth/[provider]/callback/route";
import { GET as oauthStart } from "@/app/api/auth/[provider]/route";
import * as foodRoute from "@/app/api/foods/[id]/route";
import * as barcodeRoute from "@/app/api/intake/barcode/route";
import * as skippedRoute from "@/app/api/import/[id]/skipped/route";
import * as importRoute from "@/app/api/import/[id]/route";
import * as intakeRoute from "@/app/api/intake/[id]/route";
import * as libraryRoute from "@/app/api/library/[id]/route";
import * as pantryRoute from "@/app/api/pantry/[id]/route";
import * as personRoute from "@/app/api/people/[id]/route";
import * as rulesRoute from "@/app/api/people/[id]/rules/route";
import * as extraRoute from "@/app/api/plan/extras/[id]/route";
import * as eatRoute from "@/app/api/plan/meals/[id]/eat/route";
import * as mealRoute from "@/app/api/plan/meals/[id]/route";
import * as ateRoute from "@/app/api/plan/meals/[id]/ate/route";
import * as cookRoute from "@/app/api/plan/meals/[id]/cook/route";
import * as newRoute from "@/app/api/plan/meals/[id]/new/route";
import * as portionRoute from "@/app/api/plan/meals/[id]/portion/route";
import * as typedRoute from "@/app/api/plan/typed/route";
import * as swapRoute from "@/app/api/plan/meals/[id]/swap/route";
import * as basicsRoute from "@/app/api/pantry/basics/route";
import * as makeRoute from "@/app/api/prep/batches/[id]/make/route";
import * as shoppingRoute from "@/app/api/plan/shopping/[id]/route";
import * as batchRoute from "@/app/api/prep/batches/[id]/route";
import * as copyRoute from "@/app/api/prep/templates/[id]/copy/route";
import * as templateRoute from "@/app/api/prep/templates/[id]/route";
import { accountFor } from "@/lib/auth/accounts";
import { runAs } from "@/lib/auth/current-user";
import { finishFlow, FLOW_COOKIE, newFlow, openFlow, provider, sealFlow } from "@/lib/auth/oauth";
import { createSessionToken, sessionTokenUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import * as t from "@/lib/db/schema";
import { unscopedTable } from "@/lib/db/scope-guard";
import { getHousehold, addPerson, updateSettings } from "@/lib/household/store";
import { getDiary } from "@/lib/intake/store";
import { getSaveKey } from "@/lib/library/save";
import { getLibraryState } from "@/lib/library/store";
import { getFoodsState } from "@/lib/nutrition/store";
import { getPantry } from "@/lib/pantry/store";
import { generatePlan, getPlanState, loadContext } from "@/lib/plan/store";
import { saveTyped } from "@/lib/plan/typed";
import { proxy } from "@/proxy";

const session = vi.hoisted(() => ({ token: undefined as string | undefined }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => (session.token ? { value: session.token } : undefined) }),
}));

const WEEK = "2026-12-14";
const SECRET = "zanzibar";
let sam: number;
let ids: Record<string, number>;

/** The owner's own rows, and the library and food matches everyone shares. */
async function ownersRows() {
  const db = await getDb();
  const out: Record<string, unknown[]> = {};
  for (const [name, table] of Object.entries({
    people: t.people, pantry: t.pantryItems,
    imports: t.imports, plans: t.plans, meals: t.planMeals, shopping: t.shoppingItems,
    extras: t.planExtras, intake: t.intakeLogs, templates: t.prepRecipes, batches: t.prepBatches,
  })) {
    out[name] = await db.select().from(table).where(eq(table.userId, 1));
  }
  for (const [name, table] of Object.entries({ foods: t.ingredientFoods, cards: t.libraryCards, deleted: t.deletedLinks })) {
    out[name] = await db.select().from(table);
  }
  return JSON.parse(JSON.stringify(out));
}

beforeEach(async () => {
  vi.stubEnv("SESSION_SECRET", "unit-test-session-secret-value");
  const db = await getDb();
  for (const table of [t.intakeLogs, t.planExtras, t.shoppingItems, t.planMeals, t.plans, t.imports, t.prepBatches, t.prepRecipes, t.prepSeed, t.ingredientFoods, t.libraryCards, t.deletedLinks, t.pantryItems, t.people, t.settings, t.identities]) {
    await db.delete(table);
  }
  [{ id: sam }] = await db.insert(t.users).values({}).returning();

  const one = async (rows: Promise<{ id: number }[]>) => (await rows)[0].id;
  const person = await one(db.insert(t.people).values({ name: SECRET, isPrimary: true, hardRules: [], preferences: {} as never }).returning());
  const plan = await one(db.insert(t.plans).values({ weekStart: WEEK }).returning());
  ids = {
    person,
    plan,
    pantry: await one(db.insert(t.pantryItems).values({ name: SECRET, normalizedName: SECRET, category: "other", kind: "staple", source: "typed" }).returning()),
    food: await one(db.insert(t.ingredientFoods).values({ name: SECRET, normalizedName: SECRET, query: SECRET, fdcId: 999_001, source: "mock", matchedAt: new Date() }).returning()),
    card: await one(db.insert(t.libraryCards).values({ title: SECRET, sourceType: "blog", ingredients: [], tags: [], mealTypes: ["dinner"], sourceLines: [], sourceUrl: "https://example.test/chili", normalizedLink: "example.test/chili" }).returning()),
    import: await one(db.insert(t.imports).values({ fileName: SECRET, counts: { lines: 0, new: 0, already: 0, filled: 0, skipped: 0 }, skipped: [] }).returning()),
    meal: await one(db.insert(t.planMeals).values({ planId: plan, date: WEEK, slot: "dinner", kind: "idea", idea: { title: SECRET, ingredients: [], counted: [], tags: [] } as never, alternates: [], seen: [] }).returning()),
    shopping: await one(db.insert(t.shoppingItems).values({ planId: plan, key: SECRET, name: SECRET, section: "other" }).returning()),
    template: await one(db.insert(t.prepRecipes).values({ name: SECRET, kind: "other" as never, inputs: [], yieldGrams: 100, minutes: 5, fridgeDays: 3 }).returning()),
    batch: await one(db.insert(t.prepBatches).values({ recipe: template as never, scale: 1, weekStart: WEEK }).returning()),
  };
  ids.extra = await one(db.insert(t.planExtras).values({ planId: plan, cardId: ids.card, dish: { title: SECRET, ingredients: [], counted: [], tags: [] } as never }).returning());
  ids.swap = await one(db.insert(t.mealSwaps).values({ planMealId: ids.meal, dish: { title: SECRET, ingredients: [], counted: [], tags: [] } as never }).returning());
  ids.intake = await one(db.insert(t.intakeLogs).values({ personId: person, date: WEEK, text: SECRET, servings: 1, macros: {} as never, parts: [] }).returning());
  session.token = createSessionToken(sam);
});
afterEach(() => vi.unstubAllEnvs());

type Handler = (request: Request, context: { params: Promise<{ id: string }> }) => Promise<Response>;
const call = (handler: unknown, method: string, id: number, body?: unknown) =>
  (handler as Handler)(
    new Request(`http://localhost/api/x?week=${WEEK}`, {
      method,
      ...(body !== undefined && { body: JSON.stringify(body), headers: { "content-type": "application/json" } }),
    }),
    { params: Promise.resolve({ id: String(id) }) },
  );

const template = {
  name: "mine now", kind: "grain", method: "none", mainInput: "rice", inputs: [{ name: "rice", grams: 100 }],
  yieldGrams: 100, minutes: 5, readyDays: 0, fridgeDays: 3, freezerDays: null, note: "",
};

describe("someone else's rows, asked for by id", () => {
  const attempts: [string, () => Promise<Response>][] = [
    ["edit a recipe", () => call(libraryRoute.PUT, "PUT", ids.card, { title: "mine now", ingredients: [], tags: [], cuisine: null, cookMinutes: null, mealTypes: ["dinner"], note: "", summary: "" })],
    ["delete a recipe", () => call(libraryRoute.DELETE, "DELETE", ids.card)],
    ["edit a pantry item", () => call(pantryRoute.PATCH, "PATCH", ids.pantry, { name: "mine now" })],
    ["delete a pantry item", () => call(pantryRoute.DELETE, "DELETE", ids.pantry)],
    ["rename a person", () => call(personRoute.PATCH, "PATCH", ids.person, { name: "mine now" })],
    ["remove a person", () => call(personRoute.DELETE, "DELETE", ids.person)],
    ["add a food rule", () => call(rulesRoute.POST, "POST", ids.person, { text: "peanuts", kind: "allergy" })],
    ["edit a food rule", () => call(rulesRoute.PATCH, "PATCH", ids.person, { key: "peanut", add: ["x"] })],
    ["remove a food rule", () => call(rulesRoute.DELETE, "DELETE", ids.person, { key: "peanut" })],
    ["change a diary entry", () => call(intakeRoute.PATCH, "PATCH", ids.intake, { servings: 9 })],
    ["delete a diary entry", () => call(intakeRoute.DELETE, "DELETE", ids.intake)],
    ["change a nutrition match", () => call(foodRoute.PUT, "PUT", ids.food, { fdcId: null })],
    ["log a barcode for a person", () => call(barcodeRoute.POST, "POST", 0, { person: ids.person, date: WEEK, code: "036000291452", grams: 50 })],
    ["edit a prep template", () => call(templateRoute.PUT, "PUT", ids.template, template)],
    ["delete a prep template", () => call(templateRoute.DELETE, "DELETE", ids.template)],
    ["copy a prep template", () => call(copyRoute.POST, "POST", ids.template)],
    ["resize a batch", () => call(batchRoute.PATCH, "PATCH", ids.batch, { scale: 2 })],
    ["delete a batch", () => call(batchRoute.DELETE, "DELETE", ids.batch)],
    ["tick a shopping line", () => call(shoppingRoute.PATCH, "PATCH", ids.shopping, { checked: true })],
    ["lock a meal", () => call(mealRoute.PATCH, "PATCH", ids.meal, { locked: true })],
    ["mark a meal eaten", () => call(eatRoute.POST, "POST", ids.meal)],
    ["undo a meal eaten", () => call(eatRoute.DELETE, "DELETE", ids.meal)],
    ["set a meal's portion", () => call(portionRoute.PATCH, "PATCH", ids.meal, { action: "set", amount: 200, unit: "g", measured: { grams: 400, cups: null } })],
    ["remove a meal's portion", () => call(portionRoute.PATCH, "PATCH", ids.meal, { action: "remove" })],
    ["undo a meal's portion", () => call(portionRoute.PATCH, "PATCH", ids.meal, { action: "undo" })],
    ["see a meal's swaps", () => call(swapRoute.GET, "GET", ids.meal)],
    ["swap a meal", () => call(swapRoute.POST, "POST", ids.meal, { cardId: ids.card })],
    ["ask for a new meal", () => call(newRoute.POST, "POST", ids.meal)],
    ["cook a meal", () => call(cookRoute.POST, "POST", ids.meal, {})],
    ["undo a cooked meal", () => call(cookRoute.DELETE, "DELETE", ids.meal)],
    ["say who ate a meal", () => call(ateRoute.PUT, "PUT", ids.meal, { people: [{ personId: ids.person, servings: 1 }] })],
    ["make a batch", () => call(makeRoute.POST, "POST", ids.batch, { storage: "fridge", today: WEEK })],
    ["resize an extra", () => call(extraRoute.PATCH, "PATCH", ids.extra, { servings: 9 })],
    ["remove an extra", () => call(extraRoute.DELETE, "DELETE", ids.extra)],
    ["read an import", () => call(importRoute.GET, "GET", ids.import)],
    ["download an import's report", () => call(skippedRoute.GET, "GET", ids.import)],
  ];

  it.each(attempts)("can't %s", async (_name, attempt) => {
    const before = await ownersRows();
    const response = await attempt();
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(response.status).toBeLessThan(500);
    expect(await response.text()).not.toContain(SECRET);
    expect(await ownersRows()).toEqual(before);
  });
});

describe("what a new account sees", () => {
  it.each([
    ["household", () => getHousehold()],
    ["pantry", () => getPantry()],
    ["week", () => getPlanState(WEEK)],
    ["diary", () => getDiary(WEEK)],
  ] as [string, () => Promise<unknown>][])("nothing of the owner's in the %s", async (_name, read) => {
    expect(JSON.stringify(await runAs(1, read))).toBeTruthy();
    expect(JSON.stringify(await runAs(sam, read))).not.toContain(SECRET);
  });

  it("has its own settings and its own save button key", async () => {
    await runAs(1, () => updateSettings({ weekStart: "sunday" }));
    expect((await runAs(sam, getHousehold)).settings.weekStart).toBe("monday");
    expect(await runAs(sam, getSaveKey)).not.toBe(await runAs(1, getSaveKey));
  });

  it("is asked about kitchen basics for itself, whatever the owner answered", async () => {
    const db = await getDb();
    await db.delete(t.pantryItems);
    const asked = async (user: number) =>
      (await db.select({ at: t.settings.basicsAskedAt }).from(t.settings).where(eq(t.settings.id, user)))[0]?.at ?? null;
    const needed = async (user: number) => {
      session.token = createSessionToken(user);
      return (await (await call(basicsRoute.GET, "GET", 0)).json()).needed;
    };
    expect([await needed(1), await needed(sam)]).toEqual([true, true]);

    // Sam answers: the owner is still asked, and gets none of Sam's basics.
    expect((await call(basicsRoute.POST, "POST", 0, { have: ["salt"] })).status).toBe(200);
    expect(await asked(sam)).toBeInstanceOf(Date);
    expect(await asked(1)).toBeNull();
    expect((await runAs(1, getPantry)).items).toEqual([]);
    expect((await runAs(sam, getPantry)).items.map((item) => item.name)).toEqual(["salt"]);
    expect([await needed(1), await needed(sam)]).toEqual([true, false]);

    // And the other way round: the owner's answer leaves Sam's as it was.
    const before = await asked(sam);
    session.token = createSessionToken(1);
    expect((await call(basicsRoute.POST, "POST", 0, { have: [] })).status).toBe(200);
    expect(await asked(1)).toBeInstanceOf(Date);
    expect(await asked(sam)).toEqual(before);
  });

  it("has its own first person, who is primary", async () => {
    await runAs(sam, () => addPerson("Sam"));
    expect((await runAs(sam, getHousehold)).people).toMatchObject([{ name: "Sam", isPrimary: true }]);
  });

  it("can plan a week the owner already planned", async () => {
    const db = await getDb();
    await db.insert(t.plans).values({ userId: sam, weekStart: WEEK });
  });

  it("can't type a dish in, since that adds a recipe to the library everyone shares", async () => {
    const db = await getDb();
    await runAs(sam, () => addPerson("Sam"));
    const plan = await runAs(sam, () => generatePlan(WEEK));
    expect(plan.canType).toBe(false);
    expect((await getPlanState(WEEK)).canType).toBe(true);
    const before = await ownersRows();
    const [{ calls }] = await db.select({ calls: count() }).from(t.aiCalls);
    const body = { week: WEEK, dishes: [{ meal: plan.days[2].meals[2].id, text: "Leek and butter bean stew" }] };
    expect((await call(typedRoute.POST, "POST", 0, body)).status).toBe(403);
    expect(await ownersRows()).toEqual(before);
    expect((await runAs(sam, () => getPlanState(WEEK))).days).toEqual(plan.days);
    expect(await db.select({ calls: count() }).from(t.aiCalls)).toEqual([{ calls }]);
  });

  it("can't have a dish typed into its plan by someone else, the owner included", async () => {
    await runAs(sam, () => addPerson("Sam"));
    const plan = await runAs(sam, () => generatePlan(WEEK));
    await expect(saveTyped(WEEK, [{ meal: plan.days[2].meals[2].id, text: "Leek and butter bean stew" }])).rejects.toThrow("no longer planned");
    expect((await runAs(sam, () => getPlanState(WEEK))).days).toEqual(plan.days);
  });

  it("learns nothing from the owner's meals or swaps", async () => {
    const owners = (await runAs(1, loadContext)).history;
    expect(owners?.meals.length).toBeGreaterThan(0);
    expect(owners?.swaps.length).toBeGreaterThan(0);
    expect((await runAs(sam, loadContext)).history).toEqual({ meals: [], swaps: [] });
  });

  it("sees the shared library and food matches, which are the same for everyone", async () => {
    expect(JSON.stringify(await runAs(sam, getLibraryState))).toContain(SECRET);
    expect(JSON.stringify(await runAs(sam, getFoodsState))).toContain(SECRET);
    expect((await runAs(sam, getLibraryState)).cards.map((card) => card.id)).toEqual((await runAs(1, getLibraryState)).cards.map((card) => card.id));
  });
});

describe("the test-time query guard", () => {
  it("flags a private query with no owner, and passes one with", () => {
    expect(unscopedTable('select "id" from "people" where "people"."id" = $1')).toBe("people");
    expect(unscopedTable('delete from "imports"')).toBe("imports");
    // The library is shared, so a query on it needs no owner.
    expect(unscopedTable('delete from "library_cards"')).toBeNull();
    expect(unscopedTable('select "id" from "settings"')).toBe("settings");
    expect(unscopedTable('select "id" from "people" where ("people"."user_id" = $1 and "people"."id" = $2)')).toBeNull();
    expect(unscopedTable('select "key" from "api_cache"')).toBeNull();
  });
});

describe("session tokens for accounts", () => {
  it("name their account, and can't be edited to name another", () => {
    const token = createSessionToken(sam);
    expect(sessionTokenUser(token)).toBe(sam);
    expect(sessionTokenUser(token.replace(`v3.${sam}.`, "v3.1."))).toBeNull();
    expect(sessionTokenUser(createSessionToken(1))).toBe(1);
  });

  it("stop working when the account is deleted", async () => {
    expect((await call(libraryRoute.DELETE, "DELETE", 999_999)).status).not.toBe(401);
    await (await getDb()).delete(t.users).where(eq(t.users.id, sam));
    expect((await call(libraryRoute.GET, "GET", ids.card)).status).toBe(401);
  });
});

describe("which account a Google or Apple login opens", () => {
  const who = { provider: "google" as const, subject: "g-123", email: "sam@example.test" };

  it("makes no account while signups are closed", async () => {
    expect(await accountFor(who, null)).toEqual({ ok: false, reason: "closed" });
  });

  it("makes one when they are open, and the same one next time", async () => {
    vi.stubEnv("SIGNUPS_OPEN", "1");
    const first = await accountFor(who, null);
    expect(first.ok).toBe(true);
    vi.stubEnv("SIGNUPS_OPEN", "");
    expect(await accountFor(who, null)).toEqual(first);
  });

  it("never matches on email", async () => {
    vi.stubEnv("SIGNUPS_OPEN", "1");
    const google = await accountFor(who, null);
    const apple = await accountFor({ ...who, provider: "apple" }, null);
    expect(apple).not.toEqual(google);
  });

  it("connects to the signed-in account, even with signups closed, but not to a second one", async () => {
    expect(await accountFor(who, 1)).toEqual({ ok: true, userId: 1 });
    expect(await accountFor(who, null)).toEqual({ ok: true, userId: 1 });
    expect(await accountFor(who, sam)).toEqual({ ok: false, reason: "taken" });
  });
});

describe("the sign-in flow", () => {
  beforeEach(() => {
    vi.stubEnv("GOOGLE_CLIENT_ID", "client-id");
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "client-secret");
  });

  async function finish(claims: Record<string, unknown> = {}, options: { issuer?: string; audience?: string; wrongKey?: boolean } = {}) {
    const real = await generateKeyPair("RS256");
    const signer = options.wrongKey ? await generateKeyPair("RS256") : real;
    const flow = newFlow("google", "/", null);
    const token = await new SignJWT({ nonce: flow.nonce, email: "sam@example.test", email_verified: true, ...claims })
      .setProtectedHeader({ alg: "RS256" })
      .setSubject("g-123")
      .setIssuer(options.issuer ?? "https://accounts.google.com")
      .setAudience(options.audience ?? "client-id")
      .setExpirationTime("5m")
      .sign(signer.privateKey);
    return finishFlow(provider("google")!, flow, "code", "http://localhost/cb", {
      fetch: (async () => Response.json({ id_token: token })) as typeof fetch,
      keys: (async () => real.publicKey) as JWTVerifyGetKey,
    });
  }

  it("accepts a properly signed answer", async () => {
    expect(await finish()).toEqual({ subject: "g-123", email: "sam@example.test" });
  });
  it("drops an email the provider hasn't verified", async () => {
    expect((await finish({ email_verified: false })).email).toBeNull();
  });
  it.each([
    ["a different sign-in's nonce", () => finish({ nonce: "other" })],
    ["another app's audience", () => finish({}, { audience: "someone-else" })],
    ["another issuer", () => finish({}, { issuer: "https://evil.test" })],
    ["a signature from another key", () => finish({}, { wrongKey: true })],
  ])("refuses %s", async (_name, attempt) => {
    await expect(attempt()).rejects.toThrow();
  });

  it("refuses a flow cookie that was altered or has expired", () => {
    const sealed = sealFlow(newFlow("google", "/", null));
    expect(openFlow(sealed)).not.toBeNull();
    const forged = Buffer.from(JSON.stringify(newFlow("google", "/", 1))).toString("base64url");
    expect(openFlow(`${forged}.${sealed.split(".")[1]}`)).toBeNull();
    expect(openFlow(sealFlow(newFlow("google", "/", null, 0)))).toBeNull();
  });

  it("starts at the provider with state in a signed cookie", async () => {
    const response = await oauthStart(new NextRequest("http://localhost/api/auth/google"), { params: Promise.resolve({ provider: "google" }) });
    const location = new URL(response.headers.get("location")!);
    expect(location.origin).toBe("https://accounts.google.com");
    expect(openFlow(response.cookies.get(FLOW_COOKIE)?.value)?.state).toBe(location.searchParams.get("state"));
  });

  it.each([
    ["no cookie", undefined, "x"],
    ["the wrong state", "sealed", "x"],
  ])("sends a callback with %s back to the login page", async (_name, cookie, state) => {
    const headers: Record<string, string> = cookie ? { cookie: `${FLOW_COOKIE}=${sealFlow(newFlow("google", "/", null))}` } : {};
    const response = await oauthCallback(new NextRequest(`http://localhost/api/auth/google/callback?code=abc&state=${state}`, { headers }), { params: Promise.resolve({ provider: "google" }) });
    expect(response.headers.get("location")).toBe("/login?error=oauth");
  });

  it("keeps a recipe waiting to be saved through a sign-in that didn't finish", async () => {
    const cookie = `${FLOW_COOKIE}=${sealFlow(newFlow("google", "/save", null))}`;
    const back = await oauthCallback(new NextRequest("http://localhost/api/auth/google/callback?error=access_denied", { headers: { cookie } }), { params: Promise.resolve({ provider: "google" }) });
    expect(back.headers.get("location")).toBe("/login?error=oauth&next=%2Fsave");
    const unknown = (next: string) => oauthStart(new NextRequest(`http://localhost/api/auth/nobody?next=${encodeURIComponent(next)}`), { params: Promise.resolve({ provider: "nobody" }) });
    expect((await unknown("/save")).headers.get("location")).toBe("/login?error=provider&next=%2Fsave");
    expect((await unknown("https://elsewhere.example")).headers.get("location")).toBe("/login?error=provider");
  });

  it("is reachable signed out, and nothing next to it is", () => {
    for (const path of ["/api/auth/google", "/api/auth/google/callback", "/api/auth/apple", "/api/auth/apple/callback", "/api/auth/test"]) {
      expect(proxy(new NextRequest(`http://localhost${path}`)).status).toBe(200);
    }
    expect(proxy(new NextRequest("http://localhost/api/auth/google/anything")).status).toBe(401);
  });
});

describe("pages that read someone's data", () => {
  // Outside tests there is no default user, so a page that forgets `runAs` breaks when opened.
  it("do it as the signed-in user", () => {
    const root = "src/app/(app)";
    const pages = readdirSync(root, { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith("page.tsx"));
    expect(pages.length).toBeGreaterThanOrEqual(9);
    for (const file of pages) {
      const source = readFileSync(path.join(root, file), "utf8");
      const imports = source.matchAll(/import \{ ([^}]+) \} from "@\/lib\/(?:household|pantry|library|nutrition|plan|prep|intake)\/(?:store|save|import)";/g);
      for (const name of [...imports].flatMap((match) => match[1].split(", "))) {
        expect(source, `${file} calls ${name}`).toContain(`runAs(user, ${name})`);
        expect(source, `${file} calls ${name}`).not.toMatch(new RegExp(`\\b${name}\\(`));
      }
    }
  });
});

describe("queries on private tables", () => {
  // The guard in lib/db sees only queries a test happens to run, and passes any that name an owner
  // somewhere. This reads every query in the source instead.
  const PRIVATE = ["people", "pantryItems", "imports", "plans", "planMeals", "shoppingItems", "cookEvents", "planExtras", "intakeLogs", "prepRecipes", "prepSeed", "prepBatches", "shoppingShares"];
  // These have no owner column, so a query on one is limited through its meal, or by the account's id.
  const THROUGH: Record<string, RegExp> = { mealSwaps: /mine\(\s*planMeals\b/, settings: /eq\(settings\.id, currentUserId\(\)\)/ };
  // Deleting a card takes it out of everyone's breakfasts.
  // A shared list's link is how someone with no account says whose list they want.
  const ACROSS = ["src/lib/library/store.ts: settings", "src/lib/library/store.ts: settings", "src/lib/plan/share.ts: shoppingShares"];

  it("cover every table that holds something of a person's", () => {
    const owned = Object.entries(t).flatMap(([name, table]) => ("userId" in table ? [name] : []));
    expect(owned.filter((name) => !["identities", "aiCalls"].includes(name)).sort()).toEqual([...PRIVATE].sort());
  });

  it("all say whose rows they want", () => {
    const files = readdirSync("src", { recursive: true, encoding: "utf8" }).filter((file) => /\.tsx?$/.test(file));
    const unscoped: string[] = [];
    let seen = 0;
    for (const file of files) {
      const source = ts.createSourceFile(file, readFileSync(path.join("src", file), "utf8"), ts.ScriptTarget.Latest, true);
      const visit = (node: ts.Node): void => {
        if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && ["from", "update", "delete"].includes(node.expression.name.text)) {
          const table = node.arguments[0]?.getText();
          const scoped = PRIVATE.includes(table) ? new RegExp(`mine\\(\\s*${table}\\b`) : THROUGH[table];
          if (scoped) {
            seen++;
            let whole: ts.Node = node;
            while (ts.isPropertyAccessExpression(whole.parent) || (ts.isCallExpression(whole.parent) && whole.parent.expression === whole)) whole = whole.parent;
            if (!scoped.test(whole.getText())) unscoped.push(`src/${file}: ${table}`);
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(source);
    }
    expect(seen).toBeGreaterThan(100);
    expect(unscoped).toEqual(ACROSS);
  });
});

describe("API routes", () => {
  // These find out who is asking themselves, or are how someone signs in.
  const BY_HAND = ["auth/[provider]/callback", "auth/[provider]", "auth/login", "auth/logout", "auth/test", "import/[id]/skipped", "status"];

  it("all run as the signed-in user", () => {
    const root = "src/app/api";
    const routes = readdirSync(root, { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith("route.ts"));
    expect(routes.length).toBeGreaterThan(50);
    for (const file of routes) {
      if (BY_HAND.includes(path.dirname(file))) continue;
      const source = readFileSync(path.join(root, file), "utf8");
      const methods = [...source.matchAll(/export (?:const|async function|function) (GET|POST|PUT|PATCH|DELETE)\b([^\n]*)/g)];
      expect(methods.length, file).toBeGreaterThan(0);
      for (const [, method, rest] of methods) expect(rest, `${method} ${file}`).toMatch(/^ = (apiRoute|ownerRoute|progressRoute|sharedRoute)\b/);
    }
  });
});
