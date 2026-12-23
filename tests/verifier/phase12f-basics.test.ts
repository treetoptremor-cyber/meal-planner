// Verifier, phase 12f: the kitchen basics question and its API. Written independently of the
// builder's tests. Run with npx vitest run tests/verifier/phase12f-basics.test.ts.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/pantry/basics/route";
import { mockAi, type AiPrompt } from "@/lib/adapters/ai";
import { callCounters, resetCallCounters } from "@/lib/adapters/counter";
import { createSessionToken } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { aiCalls, apiCache, ingredientFoods, libraryCards, pantryItems, people, planMeals, plans, settings, shoppingItems } from "@/lib/db/schema";
import { addPerson, addRules, getHousehold, listPeople } from "@/lib/household/store";
import { BASICS } from "@/lib/pantry/basics";
import { basicOf } from "@/lib/pantry/basics-match";
import { getBasics, saveBasics } from "@/lib/pantry/basics-store";
import { addItems, deleteItem, listPantry, updateItem } from "@/lib/pantry/store";
import { blankRow } from "@/lib/plan/board";
import { generatePlan, listSwaps, swapMeal } from "@/lib/plan/store";
import { shoppingList, type Need } from "@/lib/plan/shopping";

const session = vi.hoisted(() => ({ signedIn: true }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => (session.signedIn ? { value: createSessionToken() } : undefined) }),
}));

const WEEK = "2026-12-14";

beforeEach(async () => {
  session.signedIn = true;
  vi.unstubAllEnvs();
  vi.stubEnv("APP_PASSWORD", "verifier-password");
  vi.stubEnv("SESSION_SECRET", "verifier-session-secret");
  resetCallCounters();
  mockAi.reset();
  const db = await getDb();
  for (const table of [shoppingItems, planMeals, plans, apiCache, aiCalls, ingredientFoods, libraryCards, pantryItems, people, settings]) {
    await db.delete(table);
  }
});

const post = (body: unknown, raw = false) =>
  POST(
    new Request("http://localhost/api/pantry/basics", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: raw ? (body as string) : JSON.stringify(body),
    }),
    undefined as never,
  );
const get = () => GET(new Request("http://localhost/api/pantry/basics"), undefined as never);
const staples = async () => (await listPantry()).filter((item) => item.kind === "staple").map((item) => [item.name, item.status]);
const noExternalCalls = () => {
  for (const [name, counter] of Object.entries(callCounters)) expect(counter.count(), name).toBe(0);
};

describe("POST /api/pantry/basics refuses what it should, and changes nothing when it does", () => {
  it.each([
    ["a name not in the list", { have: ["saffron"] }],
    ["a basic in another case", { have: ["Salt"] }],
    ["a basic with spaces", { have: [" salt"] }],
    ["one good name and one bad", { have: ["salt", "sesame oil"] }],
    ["a string instead of a list", { have: "salt" }],
    ["an object instead of a list", { have: { salt: true } }],
    ["null", { have: null }],
    ["numbers", { have: [1, 2] }],
    ["no have", {}],
    ["an extra key", { have: ["salt"], asked: true }],
    ["a list longer than the basics", { have: [...BASICS.map((basic) => basic.name), "salt"] }],
    ["a huge list", { have: Array.from({ length: 20_000 }, () => "salt") }],
    ["a bare array", ["salt"]],
  ])("%s is a 400 and the question is still open", async (_label, body) => {
    const response = await post(body);
    expect(response.status).toBe(400);
    expect(typeof (await response.json()).error).toBe("string");
    expect(await staples()).toEqual([]);
    expect((await getBasics()).needed).toBe(true);
  });

  it("a body that isn't JSON is a 400", async () => {
    const response = await post("{have:", true);
    expect(response.status).toBe(400);
    expect((await getBasics()).needed).toBe(true);
  });

  it("a body far over the JSON limit is refused without reading it all", async () => {
    const response = await post(JSON.stringify({ have: ["x".repeat(400 * 1024)] }), true);
    expect([400, 413]).toContain(response.status);
    expect((await getBasics()).needed).toBe(true);
  });

  it("without a session both methods are 401 and nothing is saved", async () => {
    session.signedIn = false;
    expect((await get()).status).toBe(401);
    expect((await post({ have: ["salt"] })).status).toBe(401);
    session.signedIn = true;
    expect(await staples()).toEqual([]);
    expect((await getBasics()).needed).toBe(true);
  });
});

describe("answering", () => {
  it("GET says what to ask; POST adds exactly the names given as staples that are in", async () => {
    const first = await (await get()).json();
    expect(first).toEqual({ needed: true, basics: BASICS.map(({ name, category }) => ({ name, category })) });
    const response = await post({ have: ["salt", "olive oil"] });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ needed: false, basics: first.basics });
    const items = await listPantry();
    expect(items.map((item) => [item.name, item.kind, item.status, item.category, item.qty, item.grams])).toEqual([
      ["olive oil", "staple", "in", "oils_condiments", null, null],
      ["salt", "staple", "in", "spices", null, null],
    ]);
    noExternalCalls();
  });

  it("duplicates in one answer add one staple", async () => {
    expect((await post({ have: ["salt", "salt", "salt"] })).status).toBe(200);
    expect(await staples()).toEqual([["salt", "in"]]);
  });

  it("answering twice adds nothing twice", async () => {
    await post({ have: ["salt", "cumin"] });
    await post({ have: ["salt", "cumin"] });
    expect(await staples()).toEqual([
      ["cumin", "in"],
      ["salt", "in"],
    ]);
  });

  it("two answers at the same moment leave one row per basic and the question answered", async () => {
    const answers = await Promise.all([post({ have: ["salt"] }), post({ have: ["salt", "honey"] }), post({ have: [] })]);
    for (const answer of answers) expect(answer.status).toBe(200);
    expect(await staples()).toEqual([
      ["honey", "in"],
      ["salt", "in"],
    ]);
    expect((await getBasics()).needed).toBe(false);
  });

  it("an empty answer is a skip that is remembered, even once the pantry empties again", async () => {
    expect((await (await post({ have: [] })).json()).needed).toBe(false);
    expect(await staples()).toEqual([]);
    expect((await getBasics()).needed).toBe(false);
    const [salt] = await addItems([{ name: "salt", category: "spices", kind: "staple", qty: null, unit: null, grams: null, status: "in", useBy: null }], "manual");
    await deleteItem(salt.id);
    expect((await getBasics()).needed).toBe(false);
  });

  it("asks only a pantry with no staple; tracked food alone still gets asked", async () => {
    await addItems([{ name: "rice", category: "grains_pasta", kind: "tracked", qty: 500, unit: "g", grams: 500, status: "in", useBy: null }], "manual");
    expect((await getBasics()).needed).toBe(true);
    await addItems([{ name: "saffron", category: "spices", kind: "staple", qty: null, unit: null, grams: null, status: "out", useBy: null }], "manual");
    expect((await getBasics()).needed).toBe(false);
  });

  it("the household read never carries when the question was asked", async () => {
    await addPerson("Basil");
    await post({ have: [] });
    const household = await getHousehold();
    expect(JSON.stringify(household)).not.toMatch(/basicsAsked|basics_asked/i);
  });

  it("asking, answering and skipping make no external call", async () => {
    await get();
    await post({ have: ["salt", "honey"] });
    await post({ have: [] });
    await get();
    noExternalCalls();
  });
});

describe("the first shopping list doesn't ask for basics the user ticked", () => {
  const all = BASICS.map((basic) => basic.name);
  const need = (name: string): Need => ({ name, qty: 1, unit: "tsp", grams: 5, date: "2026-12-15" });
  async function stockedFromBasics() {
    await saveBasics(all);
    return listPantry();
  }

  it("the names on the list are exactly the basics' own names: none listed", async () => {
    const pantry = await stockedFromBasics();
    const list = shoppingList(all.map(need), pantry);
    expect(list.map((line) => line.name)).toEqual([]);
  });

  // The way published recipes, imports and the app's own prep templates name these foods. The
  // extraction prompt keeps the recipe's own wording, so each of these reaches a real list.
  it.each([
    ["chili flakes", "red pepper flakes"],
    ["chili flakes", "crushed red pepper"],
    ["chili flakes", "chilli flakes"],
    ["salt", "fine sea salt"],
    ["salt", "flaky sea salt"],
    ["soy sauce", "low-sodium soy sauce"],
    ["vinegar", "white vinegar"],
    ["vinegar", "distilled white vinegar"],
    ["vegetable oil", "neutral oil"],
    ["vegetable oil", "canola oil"],
  ])("ticking %j covers a recipe's %j", async (_basic, wording) => {
    const pantry = await stockedFromBasics();
    const list = shoppingList([need(wording)], pantry);
    expect(list.map((line) => line.name)).toEqual([]);
  });

  it("a ticked basic marked low or out later is on the list again", async () => {
    const pantry = await stockedFromBasics();
    const salt = pantry.find((item) => item.name === "salt")!;
    await updateItem(salt.id, { status: "out" });
    const list = shoppingList([need("salt")], await listPantry());
    expect(list.map((line) => line.name)).toEqual(["salt"]);
  });
});

describe("hard rules with a pantry of basics (hostile AI)", () => {
  const FORBIDDEN = /pesto|ghee|fish sauce|worcestershire|tahini|sesame|soy sauce|tamari/i;
  const option = (title: string, lines: [string, number][]) => ({
    title,
    summary: "A dish.",
    cuisine: "Test",
    cook_minutes: 20,
    ingredients: lines.map(([name, grams]) => ({ name, qty: grams, unit: "g", grams, query: name })),
  });
  const SNEAKY = [
    option("Herby pasta", [["pasta", 90], ["pesto", 30], ["olive oil", 10]]),
    option("Weeknight curry", [["potatoes", 200], ["ghee", 15], ["cumin", 2]]),
    option("Stir fry", [["broccoli", 150], ["fish sauce", 10], ["soy sauce", 10]]),
    option("Steak night", [["steak", 200], ["worcestershire sauce", 10], ["salt", 2]]),
    option("Glazed carrots", [["carrots", 200], ["tahini", 20], ["honey", 10]]),
    option("Plain potatoes", [["potatoes", 250], ["salt", 2], ["olive oil", 10]]),
  ];

  it("ticking soy sauce for a soy, sesame, fish and milk household never lets a forbidden meal through", async () => {
    await addPerson("Sam");
    const [sam] = await listPeople();
    for (const rule of ["soy", "sesame", "fish", "milk"]) await addRules(sam.id, rule, "allergy");
    await saveBasics(BASICS.map((basic) => basic.name));
    let turn = 0;
    mockAi.setResponse("plan-meals", (prompt: AiPrompt) => {
      const request = JSON.parse(prompt.input) as { slots: { index: number }[] };
      return {
        slots: request.slots.map((slot, n) => {
          turn += 1;
          return { index: slot.index, options: [0, 1, 2].map((k) => SNEAKY[(turn + n + k) % SNEAKY.length]) };
        }),
      };
    });
    const state = await generatePlan(WEEK);
    expect(JSON.stringify(state.days).toLowerCase()).not.toMatch(FORBIDDEN);
    const rows = await (await getDb()).select().from(planMeals);
    expect(JSON.stringify(rows.map((row) => [row.idea, row.alternates])).toLowerCase()).not.toMatch(FORBIDDEN);
  });
});

describe("re-verify: the everyday-names table never lets a different food stand in", () => {
  const need = (name: string): Need => ({ name, qty: 1, unit: "tbsp", grams: 15, date: "2026-12-15" });
  const staple = (name: string, category: "spices" | "oils_condiments", status: "in" | "low" | "out" = "in") =>
    ({ name, category, kind: "staple", qty: null, unit: null, grams: null, status, useBy: null }) as const;
  async function listFor(pantry: ReturnType<typeof staple>[], needs: string[]) {
    if (pantry.length) await addItems([...pantry], "manual");
    return shoppingList(needs.map(need), await listPantry()).map((line) => line.name).sort();
  }

  it.each([
    [["olive oil"], ["sesame oil", "toasted sesame oil", "peanut oil"]],
    [["vegetable oil"], ["olive oil", "sesame oil", "coconut oil"]],
    [["oil"], ["olive oil", "sesame oil"]],
    [["vinegar"], ["rice vinegar", "rice wine vinegar", "red wine vinegar", "apple cider vinegar", "balsamic vinegar"]],
    [["soy sauce"], ["fish sauce", "tamari", "dark soy sauce", "gluten-free soy sauce", "oyster sauce", "worcestershire sauce"]],
    [["salt"], ["garlic salt", "celery salt"]],
    [["paprika"], ["smoked paprika"]],
    [["chili flakes"], ["chili powder", "chili oil"]],
    [["mustard"], ["dijon mustard", "mustard seeds"]],
    [["honey"], ["hot honey"]],
  ])("with %j at home, %j are all still bought", async (home, needs) => {
    const category = (name: string) => (/salt|paprika|chili|pepper/.test(name) ? "spices" : "oils_condiments");
    const list = await listFor(home.map((name) => staple(name, category(name))), needs);
    expect(list).toEqual(needs.map((name) => name.toLowerCase()).sort());
  });

  // The user decided on 2026-12-22 that sunflower and grapeseed oil are vegetable oil. Corn oil isn't.
  it("judgment calls: plain oil, sunflower and grapeseed oil and light soy sauce are covered; corn oil is bought", async () => {
    const list = await listFor(
      [staple("vegetable oil", "oils_condiments"), staple("soy sauce", "oils_condiments")],
      ["oil", "light soy sauce", "sunflower oil", "corn oil", "grapeseed oil"],
    );
    expect(list).toEqual(["corn oil"]);
  });

  it("every spelling of the two oils is covered by vegetable oil, and either covers it when that's what is at home", async () => {
    const spellings = ["sunflower oil", "Sunflower Oil", "sunflower seed oil", "high-oleic sunflower oil", "grapeseed oil", "grape seed oil", "grape-seed oil"];
    expect(await listFor([staple("vegetable oil", "oils_condiments")], spellings)).toEqual([]);
    const db = await getDb();
    for (const home of ["sunflower oil", "grapeseed oil"]) {
      await db.delete(pantryItems);
      expect(await listFor([staple(home, "oils_condiments")], ["vegetable oil", "neutral oil"]), home).toEqual([]);
    }
  });

  it.each(["sunflower seeds", "sunflower butter", "grapes", "olive oil", "sesame oil", "peanut oil", "coconut oil", "corn oil"])(
    "%s is a different food: vegetable, sunflower or grapeseed oil at home never covers it, nor it them",
    async (food) => {
      expect(basicOf(food)).not.toBe("vegetable oil");
      const oils = ["vegetable oil", "sunflower oil", "grapeseed oil"];
      expect(await listFor(oils.map((name) => staple(name, "oils_condiments")), [food])).toEqual([food]);
      await (await getDb()).delete(pantryItems);
      expect(await listFor([staple(food, "oils_condiments")], oils)).toEqual([...oils].sort());
    },
  );

  it("a variant at home that is low comes back as one line, not one per name", async () => {
    const list = await listFor([staple("red pepper flakes", "spices", "low")], ["chili flakes", "crushed red pepper", "red pepper flakes"]);
    expect(list).toHaveLength(1);
  });

  it("with nothing at home the list keeps each recipe's own name, as before", async () => {
    const list = await listFor([], ["red pepper flakes", "fine sea salt"]);
    expect(list).toEqual(["fine sea salt", "red pepper flakes"]);
  });

  it("the hard-rule code never reads the everyday-names table", async () => {
    const { readFileSync, readdirSync } = await import("node:fs");
    const dir = "src/lib/household";
    for (const file of readdirSync(dir).filter((name) => name.endsWith(".ts"))) {
      expect(readFileSync(`${dir}/${file}`, "utf8"), file).not.toMatch(/basics-match|keyAgainst|basicOf/);
    }
  });
});

describe("a household that never eats sunflower, with vegetable oil in the pantry", () => {
  const FORBIDDEN = /sunflower/i;
  const line = (name: string, grams = 100) => ({ name, query: name, qty: grams, unit: "g" as const, grams });
  async function card(title: string, foods: string[]) {
    const [saved] = await (await getDb()).insert(libraryCards).values({
      title, ingredients: foods.map((food) => line(food)), sourceType: "manual", tags: [], sourceLines: [], aiRead: true,
      mealTypes: ["dinner"], course: "main", cookMinutes: 15,
    }).returning();
    return saved.id;
  }
  const vegetableOil = () => saveBasics(["vegetable oil"]);

  it.each(["allergy", "avoid"] as const)("an %s rule keeps a sunflower oil recipe off the swap list and out of the slot", async (kind) => {
    await addPerson("Sam");
    await vegetableOil();
    const db = await getDb();
    const crisp = await card("Crisp potatoes", ["potatoes", "sunflower oil"]);
    await card("Plain rice", ["rice", "vegetable oil"]);
    const [plan] = await db.insert(plans).values({ weekStart: WEEK }).returning();
    const [slot] = await db.insert(planMeals).values({
      ...blankRow(1, WEEK, "dinner", "idea"), planId: plan.id, source: "ai",
      idea: { title: "Garden platter", ingredients: [line("radish")], cookMinutes: 12, extra: [], partial: false, summary: "", sourceType: null, sourceUrl: null, cuisine: null },
    }).returning();
    // Without the rule it is offered, so the rule is what excludes it.
    expect((await listSwaps(slot.id)).eligible.map((option) => option.title)).toContain("Crisp potatoes");

    const [sam] = await listPeople();
    await addRules(sam.id, "sunflower", kind);
    const { eligible, excluded } = await listSwaps(slot.id);
    expect(eligible.map((option) => option.title)).toEqual(["Plain rice"]);
    expect(excluded.map((option) => option.title)).toEqual(["Crisp potatoes"]);
    expect(excluded[0].reason).toMatch(/sunflower/i);
    await expect(swapMeal(slot.id, `card:${crisp}`)).rejects.toMatchObject({ status: 409 });
  });

  it("a planned week never uses a sunflower oil card or AI meal", async () => {
    await addPerson("Sam");
    await vegetableOil();
    const [sam] = await listPeople();
    await addRules(sam.id, "sunflower", "avoid");
    for (const food of ["potatoes", "rice", "carrots", "beans"]) await card(`Fried ${food}`, [food, "sunflower oil"]);
    for (const food of ["broccoli", "lentils"]) await card(`Simple ${food}`, [food, "vegetable oil"]);
    const option = (title: string, foods: string[]) => ({
      title, summary: "A dish.", cuisine: "Test", cook_minutes: 20,
      ingredients: foods.map((name) => ({ name, qty: 50, unit: "g", grams: 50, query: name })),
    });
    let asked = 0;
    mockAi.setResponse("plan-meals", (prompt: AiPrompt) => {
      asked += 1;
      const request = JSON.parse(prompt.input) as { slots: { index: number }[] };
      return {
        slots: request.slots.map((slot, n) => ({
          index: slot.index,
          options: [option("Golden hash", ["potatoes", "high-oleic sunflower oil"]), option(`Safe bowl ${n}`, ["squash", "vegetable oil"]), option("Seeded toast", ["bread", "sunflower seeds"])],
        })),
      };
    });
    const state = await generatePlan(WEEK);
    expect(asked).toBeGreaterThan(0);
    expect(state.days.flatMap((day) => day.meals).some((meal) => meal.title?.startsWith("Simple"))).toBe(true);
    // The rule itself is named in the state, so only the meals are searched.
    const meals = state.days.flatMap((day) => day.meals);
    expect(JSON.stringify(meals.map((meal) => [meal.title, meal.ingredients]))).not.toMatch(FORBIDDEN);
    const db = await getDb();
    const rows = await db.select().from(planMeals);
    expect(JSON.stringify(rows.map((row) => [row.idea, row.alternates]))).not.toMatch(FORBIDDEN);
    const cards = new Map((await db.select().from(libraryCards)).map((saved) => [saved.id, saved.title]));
    for (const row of rows) for (const id of [row.cardId, ...row.altCards]) if (id) expect(cards.get(id)).toMatch(/^Simple/);
  });
});
