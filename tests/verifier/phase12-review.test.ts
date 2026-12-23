// Verifier: Phase 12 production review (fix list at commit 0da9de8). Independent of the builder's tests.
// Run with npx vitest run tests/verifier/phase12-review.test.ts.
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/plan/meals/[id]/swap/route";
import { mockAi } from "@/lib/adapters/ai";
import { createSessionToken } from "@/lib/auth/session";
import { callCounters, resetCallCounters } from "@/lib/adapters/counter";
import { getDb } from "@/lib/db";
import { aiCalls, apiCache, ingredientFoods, libraryCards, mealSwaps, pantryItems, people, planMeals, plans, settings, shoppingItems } from "@/lib/db/schema";
import { addPerson, updateSettings } from "@/lib/household/store";
import { readNumber } from "@/lib/number-input";
import { formatAmount } from "@/lib/pantry/amounts";
import type { Unit } from "@/lib/pantry/types";
import { blankRow } from "@/lib/plan/board";
import { shoppingList, type Stocked } from "@/lib/plan/shopping";
import { getPlanState, listSwaps } from "@/lib/plan/store";
import type { Dish } from "@/lib/plan/types";
import { newRequestId } from "@/lib/request-id";

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => ({ value: createSessionToken() }) }) }));

// ---------------------------------------------------------------- item 1 and 10: reading numbers

describe("item 1: thousands written with a comma are refused, decimal commas still read", () => {
  const amount = { what: "an amount" };
  const value = (text: string, rules = amount) => {
    const read = readNumber(text, rules);
    return "value" in read ? read.value : read.error;
  };

  it.each([
    ["1,000", "Write 1000 without the comma, or 1.5 with a point."],
    ["12,500", "Write 12500 without the comma, or 12.5 with a point."],
    ["2,500", "Write 2500 without the comma, or 2.5 with a point."],
    ["100,000", "Write 100000 without the comma, or 1.5 with a point."],
    [" 1,000 ", "Write 1000 without the comma, or 1.5 with a point."],
  ])("%j is refused as ambiguous", (text, message) => {
    expect(value(text)).toBe(message);
  });

  it.each([
    ["1,5", 1.5], ["1,25", 1.25], ["0,500", 0.5], ["1.000", 1], ["1.5", 1.5], [",5", 0.5], ["1000", 1000], ["1,0000", 1],
  ])("%j reads as %d", (text, expected) => {
    expect(value(text)).toBe(expected);
  });

  it.each(["1,000.5", "1.000,5", "1,000,000", "1.000.000", "1,2.5", "1 000", "-1,000", "−5", "abc", "1e3", "Infinity", ""])(
    "%j is refused, never read as a number", (text) => {
      expect(typeof value(text)).toBe("string");
    });

  it("item 10: whole-number fields give whole-number examples in every message", () => {
    const minutes = { what: "cooking time in minutes", whole: true, min: 5, max: 480 };
    for (const text of ["1,000", "1,2.5", "abc", "1.5", "1,5", "30 min", "1,000.5"]) {
      const read = readNumber(text, minutes);
      expect("error" in read, text).toBe(true);
      const message = (read as { error: string }).error;
      expect(message, text).not.toMatch(/\d[.,]\d/);
    }
    expect((readNumber("1,000", minutes) as { error: string }).error).toBe("Write 1000 without the comma.");
    // Decimal fields still suggest decimals.
    expect((readNumber("1,2.5", amount) as { error: string }).error).toMatch(/1\.5 or 1,5/);
  });
});

// ---------------------------------------------------------------- item 11: request ids without randomUUID

it("item 11: a request id is a v4 UUID with or without crypto.randomUUID, and never repeats", () => {
  const shape = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
  expect(newRequestId()).toMatch(shape);
  const original = crypto.randomUUID;
  Object.defineProperty(crypto, "randomUUID", { value: undefined, configurable: true, writable: true });
  try {
    const ids = Array.from({ length: 500 }, () => newRequestId());
    for (const id of ids) expect(id).toMatch(shape);
    expect(new Set(ids).size).toBe(500);
  } finally {
    Object.defineProperty(crypto, "randomUUID", { value: original, configurable: true, writable: true });
  }
});

// ---------------------------------------------------------------- item 7: shopping units

const need = (name: string, qty: number | null, unit: Unit | null, grams: number | null, query = name) =>
  ({ name, qty, unit, grams, query });
const stocked = (name: string, qty: number, unit: Unit, grams: number | null): Stocked =>
  ({ name, category: "other", kind: "tracked", status: "in", qty, unit, grams });
const only = (needs: ReturnType<typeof need>[], pantry: Stocked[] = []) => {
  const list = shoppingList(needs, pantry);
  expect(list).toHaveLength(1);
  return list[0];
};

describe("item 7: counted foods by count, solids never by volume", () => {
  it("mixes counts and weights using the recipe's own weight per item", () => {
    // 2 avocados weighing 300 g, so one weighs 150 g; plus half a cup (75 g) is half of one: 2.5 rounds up to 3.
    expect(only([need("avocado", 2, "item", 300), need("avocado", 0.5, "cup", 75)])).toMatchObject({ qty: 3, unit: "item" });
    // Lemons: 1 counted (no weight) plus 150 g at the built-in 100 g each is 2.5, so 3.
    expect(only([need("lemon", 1, "item", null), need("lemon", 150, "g", 150)])).toMatchObject({ qty: 3, unit: "item" });
    // Garlic: cloves plus grams at the recipe's weight per clove (4 g): 3 + 8/4 = 5 cloves.
    expect(only([need("garlic", 3, "clove", 12), need("garlic", 8, "g", 8)])).toMatchObject({ qty: 5, unit: "clove" });
    // Zucchini measured in cups only, with a weight, is still counted.
    expect(only([need("zucchini", 2, "cup", 250)])).toMatchObject({ qty: 2, unit: "item" });
  });

  it("refuses to count when a need has neither a count nor a weight", () => {
    const line = only([need("tomato", 2, "item", null), need("tomato", 1, "cup", null)]);
    expect(line.unit).not.toBe("item");
  });

  it("counts against the pantry's cover only, rounded up to whole items", () => {
    // 4 eggs at 50 g needed, 1 egg in: 3 more.
    expect(only([need("eggs", 4, "item", 200)], [stocked("eggs", 1, "item", 50)])).toMatchObject({ qty: 3, unit: "item" });
    // Pantry eggs weighed, not counted: 100 g of 200 g covered leaves 2.
    expect(only([need("eggs", 4, "item", 200)], [stocked("eggs", 100, "g", 100)])).toMatchObject({ qty: 2, unit: "item" });
    // Fully covered by weight: nothing listed.
    expect(shoppingList([need("onion", 2, "item", 220)], [stocked("onion", 300, "g", 300)])).toEqual([]);
  });

  it("does not count canned, frozen, dried, baby or jarred forms", () => {
    for (const [name, query] of [["canned tomatoes", "tomatoes canned"], ["frozen peaches", "peaches frozen"], ["baby potatoes", "potatoes"], ["dried apples", "apples dried"], ["jarred roasted bell peppers", "peppers jarred"]]) {
      expect(only([need(name, 400, "g", 400, query)]).unit, name).not.toBe("item");
    }
  });

  it("lists solids measured by volume in weight, in both unit systems, and keeps liquids in volume", () => {
    const spinach = only([need("spinach", 3, "cup", 90)]);
    expect(spinach).toMatchObject({ unit: "g", qty: 90 });
    expect(formatAmount(spinach.qty!, spinach.unit!, "us")).toMatch(/oz$/);
    expect(formatAmount(spinach.qty!, spinach.unit!, "metric")).toBe("90 g");
    for (const name of ["sour cream", "frozen peas", "shredded cheese", "rolled oats"]) {
      expect(only([need(name, 1, "cup", 120)]).unit, name).toBe("g");
    }
    for (const name of ["whole milk", "vegetable stock", "maple syrup", "red wine vinegar", "tomato sauce"]) {
      expect(only([need(name, 1, "cup", 240)]).unit, name).toBe("cup");
    }
  });

  it("buying exactly what is listed covers the week, for mixed counts and weights", () => {
    const needs = [
      need("avocado", 2, "item", 300), need("avocado", 0.5, "cup", 75),
      need("eggs", 3, "item", null), need("eggs", 70, "g", 70),
      need("spinach", 3, "cup", 90), need("potatoes", 1, "lb", 453.59237),
    ];
    const list = shoppingList(needs, []);
    const bought = list.map((line) => stocked(line.name, line.qty!, line.unit!, line.grams));
    expect(shoppingList(needs, bought)).toEqual([]);
  });
});

// ---------------------------------------------------------------- items 4, 5, 6: swap

const week = "2033-01-03"; // a Monday
const line = (name: string) => ({ name, query: name, qty: 100, grams: 100, unit: "g" as const });
const plate: Dish = {
  title: "House plate", ingredients: [line("radish")], extra: [], cuisine: null, cookMinutes: 10,
  partial: false, sourceType: null, sourceUrl: null, summary: "",
};
async function card(title: string, food: string, cookMinutes = 10, extra: Partial<typeof libraryCards.$inferInsert> = {}) {
  const [row] = await (await getDb()).insert(libraryCards).values({
    title, cookMinutes, sourceType: "manual", sourceLines: [], tags: [], ingredients: [line(food)], mealTypes: ["dinner"], ...extra,
  }).returning();
  return row;
}
const day = (offset: number) => new Date(Date.parse(`${week}T00:00:00Z`) + offset * 86_400_000).toISOString().slice(0, 10);
async function dinner(id: number, offset: number, cardId: number | null, status: "planned" | "skipped" = "planned") {
  const db = await getDb();
  const [plan] = await db.select().from(plans);
  await db.insert(planMeals).values({
    ...blankRow(id, day(offset), "dinner", "idea"), planId: plan.id, status,
    ...(cardId === null ? { idea: plate, source: "ai" } : { cardId, source: "library" }),
  });
}

describe("swap order, reasons, de-duplication and Choose for me", () => {
  beforeEach(async () => {
    const db = await getDb();
    mockAi.reset();
    for (const table of [apiCache, aiCalls, ingredientFoods, mealSwaps, shoppingItems, planMeals, plans, libraryCards, pantryItems, people, settings]) await db.delete(table);
    await addPerson("Vera");
    await updateSettings({ maxCookMinutesWeekday: 30 });
    await db.insert(plans).values({ weekStart: week });
    await dinner(1, 1, null); // Tuesday, the meal being swapped
    vi.stubEnv("APP_PASSWORD", "verifier-password");
    vi.stubEnv("SESSION_SECRET", "verifier-session-secret");
    resetCallCounters();
  });

  it("item 4: on a week with repeats, recipes not yet planned come first and planned ones say where", async () => {
    const quick = await card("Alpha quick bowl", "potatoes", 5);
    const fast = await card("Beta fast pan", "leeks", 6);
    const fresh1 = await card("Gamma slow soup", "beans", 25);
    const fresh2 = await card("Delta slow bake", "carrots", 28);
    await dinner(10, 0, quick.id); // Monday
    await dinner(11, 3, quick.id); // Thursday
    await dinner(12, 4, quick.id); // Friday
    await dinner(13, 6, fast.id); // Sunday
    const list = (await listSwaps(1)).eligible;
    // Within each group the existing order holds: variety puts the recipe planned once before the one planned three times.
    expect(list.map((entry) => entry.title)).toEqual(["Gamma slow soup", "Delta slow bake", "Beta fast pan", "Alpha quick bowl"]);
    expect(list.map((entry) => entry.key).slice(0, 2)).toEqual([`card:${fresh1.id}`, `card:${fresh2.id}`]);
    expect(list[2].reason).toBe("Also on Sunday");
    expect(list[3].reason).toBe("Also on 3 other days");
    for (const entry of list.slice(0, 2)) expect(entry.reason).not.toMatch(/^Also on/);
    // Deterministic: the same input gives the same order every time.
    for (let i = 0; i < 5; i++) expect((await listSwaps(1)).eligible).toEqual(list);
    expect(callCounters.ai.count()).toBe(0);
  });

  it("item 4: a skipped dinner is not counted as planned, and two days are named in week order", async () => {
    const stew = await card("Stew", "potatoes", 5);
    const other = await card("Other", "beans", 20);
    await dinner(10, 5, stew.id); // Saturday
    await dinner(11, 2, stew.id); // Wednesday
    await dinner(12, 0, other.id, "skipped"); // Monday, skipped
    const list = (await listSwaps(1)).eligible;
    expect(list.map((entry) => entry.title)).toEqual(["Other", "Stew"]);
    expect(list[0].reason).not.toMatch(/Also on/);
    expect(list[1].reason).toBe("Also on Wednesday and Saturday");
  });

  it("item 5: an excluded copy ranked first never hides an eligible copy with the same title and ingredients", async () => {
    // The excluded copies are quicker, so they rank above the eligible one.
    const slow = await card("Twin pot", "potatoes", 90); // over the 30 min weekday limit
    const unread = await card("Twin pot", "potatoes", 2, { aiRead: false, sourceLines: ["potatoes"] });
    const flagged = await card("Twin pot", "potatoes", 3, { course: "side" });
    const good = await card("Twin pot", "potatoes", 25);
    void slow; void unread; void flagged;
    const list = await listSwaps(1);
    expect(list.eligible.map((entry) => entry.key)).toEqual([`card:${good.id}`]);
    expect(list.excluded).toEqual([]);
  });

  it("item 6: a bodyless POST is Choose for me; an empty or whitespace body too; nonsense is refused", async () => {
    await card("First pick", "leeks", 5);
    await card("Second pick", "beans", 10);
    const url = "http://localhost/api/plan/meals/1/swap";
    const context = { params: Promise.resolve({ id: "1" }) };
    const first = (await listSwaps(1)).eligible[0];
    expect(first.title).toBe("First pick");
    const response = await POST(new Request(url, { method: "POST" }), context);
    expect(response.status, await response.clone().text()).toBe(200);
    const state = await response.json();
    expect(state.days[1].meals.find((meal: { id: number }) => meal.id === 1).title).toBe("First pick");
    // Again with a zero-length body.
    const next = (await listSwaps(1)).eligible[0];
    const again = await POST(new Request(url, { method: "POST", body: "", headers: { "content-type": "application/json" } }), context);
    expect(again.status).toBe(200);
    expect((await getPlanState(week)).days[1].meals.find((meal) => meal.id === 1)!.title).toBe(next.title);
    // A body that is there must still be valid.
    expect((await POST(new Request(url, { method: "POST", body: "nonsense" }), context)).status).toBe(400);
    expect((await POST(new Request(url, { method: "POST", body: "{}" }), context)).status).toBe(400);
    expect((await POST(new Request(url, { method: "POST", body: JSON.stringify({ cardId: 999999 }) }), context)).status).toBe(409);
    expect(callCounters.ai.count()).toBe(0);
  });

  it("item 6: with nothing eligible, a bodyless POST says so and changes nothing", async () => {
    await card("Too slow", "beans", 120);
    const before = await getPlanState(week);
    const response = await POST(new Request("http://localhost/api/plan/meals/1/swap", { method: "POST" }), { params: Promise.resolve({ id: "1" }) });
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(response.status).toBeLessThan(500);
    expect(await getPlanState(week)).toEqual(before);
    const db = await getDb();
    expect((await db.select().from(planMeals).where(eq(planMeals.id, 1)))[0].cardId).toBeNull();
  });
});

// ---------------------------------------------------------------- hard rules through the new ranking and de-duplication

describe("hard rules: compound ingredients never reach the Swap list, planned or not, copy or not", () => {
  beforeEach(async () => {
    const db = await getDb();
    mockAi.reset();
    for (const table of [apiCache, aiCalls, ingredientFoods, mealSwaps, shoppingItems, planMeals, plans, libraryCards, pantryItems, people, settings]) await db.delete(table);
    await addPerson("Rhea");
    await db.insert(plans).values({ weekStart: week });
    await dinner(1, 1, null);
    vi.stubEnv("APP_PASSWORD", "verifier-password");
    vi.stubEnv("SESSION_SECRET", "verifier-session-secret");
    resetCallCounters();
  });

  it("pesto, fish sauce, Worcestershire, ghee and tahini are excluded with reasons, even when an unsafe copy outranks a safe one", async () => {
    const [rhea] = await (await getDb()).select().from(people);
    for (const allergy of ["milk", "fish", "sesame", "tree nut"]) await (await import("@/lib/household/store")).addRules(rhea.id, allergy, "allergy");
    const unsafe = [["Basil pasta", "pesto"], ["Nuoc cham noodles", "fish sauce"], ["Steak marinade", "worcestershire"], ["Butter dal", "ghee"], ["Hummus plate", "tahini"]] as const;
    for (const [title, food] of unsafe) {
      const made = await card(title, food, 5);
      // A planned copy elsewhere in the week, so the "Also on" path is exercised too.
      if (title === "Basil pasta") await dinner(20, 4, made.id);
    }
    // A safe recipe with the same title and ingredients as nothing unsafe, plus a same-titled unsafe copy that ranks first.
    await card("Lemon rice", "ghee", 1);
    const safe = await card("Lemon rice", "rice", 20);
    const list = await listSwaps(1);
    const titles = list.eligible.map((entry) => entry.title);
    for (const [title] of unsafe) expect(titles, title).not.toContain(title);
    expect(list.eligible.map((entry) => entry.key)).toContain(`card:${safe.id}`);
    expect(list.excluded.map((entry) => entry.title).sort()).toEqual(["Basil pasta", "Butter dal", "Hummus plate", "Lemon rice", "Nuoc cham noodles", "Steak marinade"]);
    for (const entry of list.excluded) expect(entry.reason, entry.title).toMatch(/^Contains .+ · .*allergy/i);
    // And none can be chosen through the API either.
    const all = await (await getDb()).select().from(libraryCards);
    for (const row of all.filter((r) => r.id !== safe.id)) {
      const response = await POST(new Request("http://localhost/api/plan/meals/1/swap", { method: "POST", body: JSON.stringify({ cardId: row.id }) }), { params: Promise.resolve({ id: "1" }) });
      expect(response.status, row.title).toBe(409);
    }
  });
});
