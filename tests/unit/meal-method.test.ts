// The brief method on library cards and AI-written meals (plan §3, invariant 6, as revised
// 2026-12-17): written in the same AI call as the rest, cleaned, shown on meal cards, and checked
// against hard rules like any other wording.
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { mockAi } from "@/lib/adapters/ai";
import { callCounters, resetCallCounters } from "@/lib/adapters/counter";
import { getDb } from "@/lib/db";
import {
  aiCalls,
  apiCache,
  cookEvents,
  ingredientFoods,
  libraryCards,
  pantryItems,
  people,
  planMeals,
  plans,
  settings,
  shoppingItems,
} from "@/lib/db/schema";
import { addPerson, addRules, listPeople } from "@/lib/household/store";
import { cleanMethod } from "@/lib/library/extract";
import { addLinks, readStoredCards } from "@/lib/library/store";
import { LIBRARY_LIMITS, type MealType } from "@/lib/library/types";
import { dishFromCard, isSafe } from "@/lib/plan/dish";
import { generatePlan } from "@/lib/plan/store";
import type { PlanState } from "@/lib/plan/types";
import { emptyBook } from "@/lib/prep/book";

const WEEK = "2026-12-14";
const TOFU = "https://blog.example.com/weeknight-tofu";

beforeEach(async () => {
  mockAi.reset();
  const db = await getDb();
  for (const table of [cookEvents, shoppingItems, planMeals, plans, apiCache, aiCalls, ingredientFoods, libraryCards, pantryItems, people, settings]) {
    await db.delete(table);
  }
  resetCallCounters();
});

async function card(title: string, foods: string[], method: string, mealTypes: MealType[] = ["dinner"]) {
  const [row] = await (await getDb())
    .insert(libraryCards)
    .values({
      title,
      summary: "",
      method,
      sourceUrl: `https://cards.example.com/${title.replace(/\W+/g, "-").toLowerCase()}`,
      sourceType: "blog",
      ingredients: foods.map((name) => ({ name, qty: 100, unit: "g" as const, grams: 100, query: name })),
      tags: [],
      cuisine: null,
      cookMinutes: 25,
      mealTypes,
      sourceLines: [],
      partial: false,
      aiRead: true,
      course: "main",
    })
    .returning();
  return row;
}

const meals = (state: PlanState) => state.days.flatMap((entry) => entry.meals);

describe("cleaning a method", () => {
  it("keeps at most two whole sentences that fit the limit", () => {
    expect(cleanMethod("Slice the radishes. Toss with herbs. Serve cold.", "")).toBe("Slice the radishes. Toss with herbs.");
    expect(cleanMethod("  Roast the squash,\n then  blend with stock. ", "")).toBe("Roast the squash, then blend with stock.");
    // A second sentence that would run over the limit is left off, never cut in the middle.
    const long = `Simmer the lentils with the onions. ${"Then keep stirring ".repeat(20)}until thick.`;
    expect(cleanMethod(long, "")).toBe("Simmer the lentils with the onions.");
    expect(cleanMethod("x".repeat(LIBRARY_LIMITS.method + 1), "")).toBe("");
  });

  it("drops links, empty answers and anything lifted from the source", () => {
    expect(cleanMethod("See https://example.com for the steps.", "")).toBe("");
    expect(cleanMethod("1. 2.", "")).toBe("");
    const source = "In a large skillet heat the oil then add the chickpeas and cook until golden and crisp all over";
    expect(cleanMethod("Heat the oil then add the chickpeas and cook until golden and crisp all over.", source)).toBe("");
    expect(cleanMethod("Crisp the chickpeas in oil, then fold in the greens.", source)).toBe(
      "Crisp the chickpeas in oil, then fold in the greens.",
    );
  });
});

describe("reading a recipe", () => {
  it("stores the method from the same single AI call", async () => {
    await addLinks(TOFU);
    expect(callCounters.ai.count()).toBe(1);
    const [row] = await (await getDb()).select().from(libraryCards).where(eq(libraryCards.sourceUrl, TOFU));
    expect(row.method).toMatch(/^Get the .+ ready, then put the dish together and serve\.$/);
    expect(row.method.length).toBeLessThanOrEqual(LIBRARY_LIMITS.method);
  });

  it("fills in the method of a card edited before it was read, and keeps one it already has", async () => {
    const db = await getDb();
    const unread = (title: string, method: string) => ({
      title,
      summary: "My own words.",
      method,
      sourceUrl: `https://cards.example.com/${title.toLowerCase()}`,
      sourceType: "import" as const,
      ingredients: [],
      tags: [],
      mealTypes: ["dinner" as const],
      sourceLines: ["200 g black beans", "1 onion"],
      partial: false,
      aiRead: false,
      edited: true,
    });
    const rows = await db.insert(libraryCards).values([unread("Beans", ""), unread("Chili", "Simmer the beans.")]).returning();
    await readStoredCards(rows);

    const read = await db.select().from(libraryCards);
    const [beans, chili] = ["Beans", "Chili"].map((title) => read.find((row) => row.title === title)!);
    expect(beans).toMatchObject({ aiRead: true, summary: "My own words." });
    expect(beans.method).toMatch(/^Get the .+ ready, then put the dish together and serve\.$/);
    expect(chili).toMatchObject({ aiRead: true, method: "Simmer the beans." });
  });
});

describe("the week's meal cards", () => {
  it("show each library meal's method, and none on leftovers", async () => {
    await addPerson("Ana");
    const methods = new Map<string, string>();
    for (let index = 0; index < 8; index++) {
      const method = `Brown the beans ${index}, then stir in the onions.`;
      await card(`Dinner ${index}`, ["black beans", "onions"], method);
      methods.set(`Dinner ${index}`, method);
    }
    for (const title of ["Oats", "Toast", "Yogurt"]) await card(title, ["rolled oats"], "Stir the oats with milk.", ["breakfast"]);

    const state = await generatePlan(WEEK);
    const dinners = meals(state).filter((meal) => meal.slot === "dinner" && meal.source === "library");
    expect(dinners.length).toBeGreaterThan(0);
    for (const meal of dinners) expect(meal.method).toBe(methods.get(meal.title!));
    const leftovers = meals(state).filter((meal) => meal.kind === "leftover");
    expect(leftovers.length).toBeGreaterThan(0);
    expect(leftovers.every((meal) => meal.method === null)).toBe(true);
  });

  it("show a method on meals the AI writes", async () => {
    await addPerson("Ana");
    const state = await generatePlan(WEEK);
    const written = meals(state).filter((meal) => meal.source === "ai" && meal.kind === "idea");
    expect(written.length).toBeGreaterThan(0);
    for (const meal of written) {
      expect(meal.method).toMatch(/^Cook the /);
      expect(meal.method!.length).toBeLessThanOrEqual(LIBRARY_LIMITS.method);
    }
  });
});

describe("hard rules", () => {
  it("treat a food named in the method as used", async () => {
    await addPerson("Bo");
    const [bo] = await listPeople();
    await addRules(bo.id, "peanut", "allergy");
    const [person] = await listPeople();
    const plain = await card("Chicken and onions", ["chicken thighs", "onions"], "Brown the chicken, then add the onions.");
    const nutty = await card("Nutty chicken", ["chicken thighs", "onions"], "Brown the chicken, then toss with crushed peanuts.");
    expect(isSafe(dishFromCard(plain), person.hardRules, emptyBook())).toBe(true);
    expect(isSafe(dishFromCard(nutty), person.hardRules, emptyBook())).toBe(false);
  });
});
