// Verifier (phase 4, recheck after fix round 2). The fix keeps a line without a clear
// amount and unit only if its words are known ingredient words. These tests use realistic
// layouts written for this test (not copied from any site): many ways of heading the steps,
// terse steps, notes that hide a step, and a long ordinary ingredient list that must survive.
import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockAi } from "@/lib/adapters/ai";
import { callCounters, resetCallCounters } from "@/lib/adapters/counter";
import { PAGE_FIXTURES } from "@/lib/adapters/fetcher/fixtures";
import { ingredientText } from "@/lib/adapters/fetcher/ingredient-text";
import { liveDataApiTransport } from "@/lib/adapters/youtube/live";
import { getDb } from "@/lib/db";
import { aiCalls, apiCache, ingredientFoods, libraryCards } from "@/lib/db/schema";
import { addLinks, getLibraryState } from "@/lib/library/store";

beforeEach(async () => {
  vi.unstubAllEnvs();
  resetCallCounters();
  mockAi.reset();
  const db = await getDb();
  for (const table of [apiCache, aiCalls, ingredientFoods, libraryCards]) await db.delete(table);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function wholeDatabase(): Promise<string> {
  const db = await getDb();
  const tables = (await db.execute(
    sql`select table_name from information_schema.tables where table_schema = 'public'`,
  )) as unknown as { rows: { table_name: string }[] };
  const dump: unknown[] = [];
  for (const { table_name } of tables.rows) dump.push(table_name, await db.execute(sql.raw(`select * from "${table_name}"`)));
  return JSON.stringify(dump);
}

const ING = ["200g spaghetti", "4 cloves garlic, sliced", "1 tsp chili flakes", "60ml olive oil", "30g parmesan, grated", "Handful of parsley"];
const HEADINGS = ["", "How I make it:", "Recipe 👇", "Steps 👇", "The process:", "Let's cook!", "Here's how:", "What to do:", "Directions 👇", "HOW TO", "Cooking:", "Prep:", "Assembly:", "To make:", "Make it:", "Process", "Procedure:", "Method 👇", "👨‍🍳 Steps"];
const STEP_SETS: Record<string, string[]> = {
  terse: ["Salt pasta water", "Spaghetti 1 min less than packet", "Garlic + chili in cold oil", "Low heat till golden", "Pasta water reserved", "Toss, toss, toss", "Parmesan + parsley to finish"],
  verbs: ["Halve cherry tomatoes", "Sweat onions", "Mushrooms browned hard", "Deglaze", "Wilt spinach", "Garnish", "Serve"],
  numbered: ["1. Salt pasta water", "2. Pasta 1 min under", "3. Garlic + chili, cold oil", "4. Pasta water reserved", "5. Parmesan to finish"],
};
const description = (heading: string, steps: string[]) =>
  `Easy garlic spaghetti!\n\nIngredients:\n${ING.join("\n")}\n\n${heading}\n${steps.join("\n")}\n\nSubscribe for more`;

describe("video descriptions: steps under any heading (or none) are not kept", () => {
  for (const [name, steps] of Object.entries(STEP_SETS)) {
    it.each(HEADINGS)(`${name} steps under heading %j`, (heading) => {
      const { text } = ingredientText(description(heading, steps));
      for (const line of ING) expect(text, line).toContain(line);
      expect(steps.map((s) => s.replace(/^\d\. /, "")).filter((s) => text.includes(s))).toEqual([]);
    });
  }
});

describe("ingredient lists", () => {
  const LONG = ["2 eggs", "1 onion, diced", "3 garlic cloves, minced", "1 (14 oz) can coconut milk", "Kosher salt and pepper", "Olive oil", "1 lb boneless skinless chicken thighs, cut into 1-inch pieces", "2 cups cooked jasmine rice", "1/2 cup chopped fresh cilantro", "Juice of 1 lime", "1 tablespoon fish sauce", "2 teaspoons brown sugar", "1 red bell pepper, seeded and thinly sliced", "4 green onions, sliced, whites and greens separated", "1 cup frozen peas, thawed", "2 tbsp unsalted butter, softened", "1 cup all-purpose flour, plus more for dusting", "3/4 cup whole milk, warmed", "1 large egg, at room temperature", "1 tsp vanilla extract", "Pinch of salt", "Cooking spray", "Sesame seeds, for garnish", "Lime wedges, for serving", "1 jalapeño, seeded and minced (optional)", "2 cups baby spinach", "1 cup shredded mozzarella", "8 oz cremini mushrooms, sliced", "1 shallot, finely chopped", "1/4 cup dry white wine", "1 cup chicken stock", "2 sprigs fresh thyme", "1 bay leaf", "Flaky sea salt", "Freshly cracked black pepper"];
  it("a 35-line ordinary list is kept whole and not marked partial", () => {
    const { text, partial } = ingredientText(`Ingredients\n${LONG.join("\n")}\n\nInstructions\nCook it.`);
    expect(LONG.filter((l) => !text.includes(l))).toEqual([]);
    expect(partial).toBe(false);
  });
  it("a step hidden in a note or bracket is cut and the food kept", () => {
    const lines = ["1 lb chicken, marinate overnight in yogurt", "2 tbsp oil, heated until shimmering", "1 onion (sweat it slowly in butter)", "2 lb potatoes, peel and boil"];
    const { text, partial } = ingredientText(`Ingredients\n${lines.join("\n")}`);
    for (const food of ["1 lb chicken", "2 tbsp oil", "1 onion", "2 lb potatoes"]) expect(text).toContain(food);
    for (const step of ["marinate overnight", "until shimmering", "sweat it", "peel and boil"]) expect(text).not.toContain(step);
    expect(partial).toBe(true);
  });
});

describe("end to end", () => {
  it("live Data API transport caches only ingredient lines (fetch stubbed, no network)", async () => {
    const desc = description("How I make it:", STEP_SETS.terse);
    vi.stubGlobal("fetch", async () =>
      new Response(JSON.stringify({ items: [{ id: "vidFix2abc", snippet: { title: "Garlic Spaghetti", channelTitle: "Fixture", description: desc } }] })),
    );
    const [video] = await liveDataApiTransport("not-a-key")(["vidFix2abc"]);
    expect(video!.description).toContain("200g spaghetti");
    expect(STEP_SETS.terse.filter((s) => video!.description!.includes(s))).toEqual([]);
  });

  it("a blog page with steps under an unrecognised heading: 1 AI call, no step text in the database or prompt", async () => {
    const url = "https://verifier-fix2.example.com/garlic-spaghetti";
    const steps = ["Salt the pasta water generously and bring to a boil.", "Warm the garlic and chili in cold oil over low heat.", "Toss the pasta with a splash of pasta water and the parmesan."];
    PAGE_FIXTURES[url] = () =>
      `<!doctype html><html><head><title>Garlic Spaghetti</title></head><body><article><h1>Garlic Spaghetti</h1><p>A pantry dinner.</p><h2>Ingredients</h2><ul>${ING.map((l) => `<li>${l}</li>`).join("")}</ul><h2>How I make it</h2><ul>${steps.map((s) => `<li>${s}</li>`).join("")}</ul><h2>Terse version</h2><p>${STEP_SETS.terse.join("<br>")}</p></article></body></html>`;
    await addLinks(url);
    expect(callCounters.ai.count()).toBe(1);
    const card = (await getLibraryState()).cards.find((c) => c.sourceUrl === url)!;
    expect(card.readProblem).toBeNull();
    expect(card.ingredients.length).toBeGreaterThan(0);
    const stored = await wholeDatabase();
    const prompt = mockAi.prompts.at(-1)!.input;
    for (const step of [...steps.map((s) => s.slice(0, 20)), ...STEP_SETS.terse]) {
      expect(stored, step).not.toContain(step);
      expect(prompt, step).not.toContain(step);
    }
    resetCallCounters();
    await addLinks(url);
    expect(callCounters.ai.count() + callCounters.fetcher.count() + callCounters.nutrition.count()).toBe(0);
  });
});
