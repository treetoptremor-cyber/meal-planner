// Verifier (phase 4): recipe library. Written independently of the builder's tests.
// Uses its own fixture pages (written here, not copied from any website), added to the
// mock fetcher's table at run time, plus adversarial AI answers.
import http from "node:http";
import type { AddressInfo } from "node:net";
import { sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { mockAi } from "@/lib/adapters/ai";
import { callCounters, resetCallCounters } from "@/lib/adapters/counter";
import { PAGE_FIXTURES } from "@/lib/adapters/fetcher/fixtures";
import { createLiveTransport } from "@/lib/adapters/fetcher/live";
import { isPublicAddress, parseSafeUrl } from "@/lib/adapters/fetcher/safe-url";
import { mockNutritionTransport } from "@/lib/adapters/nutrition/mock";
import { getDb } from "@/lib/db";
import { aiCalls, apiCache, ingredientFoods, libraryCards } from "@/lib/db/schema";
import { addLinks, deleteCard, getLibraryState } from "@/lib/library/store";

const allCounts = () => ({
  ai: callCounters.ai.count(),
  fetch: callCounters.fetcher.count(),
  youtube: callCounters.youtube.count(),
  nutrition: callCounters.nutrition.count(),
  storage: callCounters.storage.count(),
});
const ZERO = { ai: 0, fetch: 0, youtube: 0, nutrition: 0, storage: 0 };

beforeEach(async () => {
  vi.unstubAllEnvs();
  resetCallCounters();
  mockAi.reset();
  const db = await getDb();
  for (const table of [apiCache, aiCalls, ingredientFoods, libraryCards]) await db.delete(table);
});
afterEach(() => vi.restoreAllMocks());

const cards = async () => (await getLibraryState()).cards;
const byUrl = async (url: string) => (await cards()).find((card) => card.sourceUrl === url)!;

/** Every row of every table in the database, as one string. */
async function wholeDatabase(): Promise<string> {
  const db = await getDb();
  const tables = (await db.execute(
    sql`select table_name from information_schema.tables where table_schema = 'public'`,
  )) as unknown as { rows: { table_name: string }[] };
  const dump: unknown[] = [];
  for (const { table_name } of tables.rows) {
    dump.push(table_name, await db.execute(sql.raw(`select * from "${table_name}"`)));
  }
  return JSON.stringify(dump);
}

// ---------- Fixture pages written for this test ----------
const V = "https://verifier.example.com";
const jsonLdPage = (data: unknown, body = "") =>
  `<!doctype html><html><head><title>Fixture</title><script type="application/ld+json">${JSON.stringify(data)}</script></head><body>${body}</body></html>`;

// Steps that must never be stored. Each is a typical recipe-step sentence.
const STEPS = [
  "Preheat the oven to 425 degrees and line a tray with parchment.",
  "Whisk the miso with the honey until smooth.",
  "Roast the squash for 25 minutes, turning halfway.",
  "Meanwhile, simmer the farro in salted water until tender.",
  "Toss everything together and serve warm.",
  "Step 6: Sprinkle with the toasted seeds.",
];
const STEP_MARKERS = ["parchment", "until smooth", "turning halfway", "salted water", "serve warm", "toasted seeds"];

PAGE_FIXTURES[`${V}/miso-squash`] = () =>
  jsonLdPage({
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "WebSite", name: "Verifier Eats" },
      {
        "@type": ["Recipe", "NewsArticle"],
        name: "Miso Squash Farro Bowl",
        author: [{ "@type": "Person", name: "Vera Fier" }],
        description: `A cozy grain bowl. ${STEPS[0]}`,
        recipeYield: ["6", "6 servings"],
        prepTime: "PT15M",
        cookTime: "PT40M",
        recipeCuisine: ["Japanese", "Fusion"],
        recipeCategory: ["Main Course", "Dinner"],
        keywords: ["weeknight", "vegetarian", STEPS[1]],
        recipeIngredient: ["900 g butternut squash", "300 g farro", "3 tbsp white miso", "1 tbsp honey", STEPS[2]],
        recipeInstructions: [
          {
            "@type": "HowToSection",
            name: "Squash",
            itemListElement: STEPS.map((text) => ({ "@type": "HowToStep", text })),
          },
        ],
      },
    ],
  }, `<h1>Miso Squash Farro Bowl</h1><div class="wprm-recipe-instructions-container"><ul>${STEPS.map((s) => `<li>${s}</li>`).join("")}</ul></div>`);

// No recipe data: steps in common blog layouts (heading + list, strong label + paragraphs,
// a class-named container, and loose "Step N" paragraphs).
PAGE_FIXTURES[`${V}/plain-chili`] = () => `<!doctype html><html><head><title>Plain Bean Chili | Verifier Eats</title>
  <meta property="og:site_name" content="Verifier Eats"></head><body><article>
  <h1>Plain Bean Chili</h1><p>A pantry chili for cold nights.</p>
  <h2>Ingredients</h2><ul><li>2 cans kidney beans</li><li>1 onion</li><li>1 can diced tomatoes</li><li>2 tsp chili powder</li></ul>
  <h2>Directions</h2><ul>${STEPS.slice(0, 3).map((s) => `<li>${s}</li>`).join("")}</ul>
  <p><strong>Instructions:</strong></p><p>${STEPS[3]}</p><p>${STEPS[4]}</p>
  <h2>Notes</h2><p>Freezes well.</p>
  <div class="recipe-method"><p>${STEPS[1]}</p></div>
  <p>${STEPS[5]}</p>
  </article></body></html>`;

const PIG = "https://verifier.example.com/compound";
PAGE_FIXTURES[PIG] = () =>
  jsonLdPage({
    "@context": "https://schema.org",
    "@type": "Recipe",
    name: "Green Noodle Bowl",
    recipeYield: "2",
    recipeIngredient: ["200 g noodles", "3 tbsp pesto", "1 tbsp fish sauce", "1 tsp Worcestershire sauce", "1 tbsp ghee", "2 tbsp tahini"],
  });

// ---------- Done when: blog with JSON-LD ----------
describe("blog with JSON-LD becomes a correct card", () => {
  it("the builder's 2-serving fixture: per-serving amounts, fields and link", async () => {
    const url = "https://recipes.example.com/lentil-apple-salad";
    expect(await addLinks(url)).toEqual([{ link: url, status: "added" }]);
    const card = await byUrl(url);
    expect(card).toMatchObject({
      title: "Lentil Apple Salad",
      sourceUrl: url,
      sourceType: "blog",
      creator: "Test Kitchen",
      cuisine: "French",
      cookMinutes: 25,
      readProblem: null,
    });
    expect(card.mealTypes).toContain("lunch");
    // Page yields 2 servings: 200 g lentils -> 100 g; 2 apples -> 1; 1 lemon -> 0.5.
    expect(card.ingredients.map(({ name, qty, unit, grams }) => [name, qty, unit, grams])).toEqual([
      ["lentils", 100, "g", 100],
      ["apples", 1, "item", 100],
      ["lemon", 0.5, "item", 50],
    ]);
    expect(card.summary.split(/(?<=[.!?])\s+/).length).toBeLessThanOrEqual(2);
    expect(card.macros?.totals.kcal).toBeGreaterThan(0);
  });

  it("page data wins over a lying AI: yield 6, title, cuisine, time, author; steps hidden everywhere are dropped", async () => {
    const url = `${V}/miso-squash`;
    mockAi.setResponse("library-extract", {
      links: [
        {
          index: 0, is_recipe: true, title: "WRONG TITLE", summary: "A sweet and savory squash and grain bowl.",
          servings: 1,
          ingredients: [
            { name: "butternut squash", qty: 900, unit: "g", grams: 900, query: "squash butternut raw" },
            { name: "farro", qty: 300, unit: "g", grams: 300, query: "farro raw" },
            { name: "white miso", qty: 3, unit: "tbsp", grams: 54, query: "miso" },
            { name: "honey", qty: 1, unit: "tbsp", grams: 21, query: "honey" },
          ],
          complete_list: true, cuisine: "Mexican", meal_types: ["dinner"], tags: ["cozy"], cook_minutes: 5,
        },
      ],
    });
    await addLinks(url);
    const card = await byUrl(url);
    expect(card).toMatchObject({ title: "Miso Squash Farro Bowl", cuisine: "Japanese", cookMinutes: 55, creator: "Vera Fier" });
    expect(card.mealTypes).toContain("dinner");
    expect(card.ingredients.map((i) => [i.name, i.grams])).toEqual([
      ["butternut squash", 150],
      ["farro", 50],
      ["white miso", 9],
      ["honey", 3.5],
    ]);
    // A step listed as an ingredient was dropped from the page data, so the list is flagged.
    expect(card.partial).toBe(true);
    const prompt = mockAi.prompts.at(-1)!.input;
    const stored = await wholeDatabase();
    for (const marker of STEP_MARKERS) {
      expect(stored, marker).not.toContain(marker);
      expect(prompt, `prompt: ${marker}`).not.toContain(marker);
    }
    expect(stored).not.toContain("recipeInstructions");
    expect(stored).not.toContain("HowTo");
  });
});

describe("no stored record contains instruction text: JSON-LD keywords", () => {
  it("a step inside a comma-separated keywords string (the usual schema.org form) is not stored", async () => {
    const url = `${V}/keywords-string`;
    PAGE_FIXTURES[url] = () =>
      jsonLdPage({
        "@type": "Recipe",
        name: "Keyword Soup",
        recipeYield: "2",
        keywords: "soup, easy, Whisk the miso with the honey until smooth.",
        recipeIngredient: ["1 l water", "2 tbsp white miso"],
      });
    await addLinks(url);
    expect(await wholeDatabase()).not.toContain("until smooth");
  });
});

// Typical small-blog layouts with no recipe data. Every step sentence here is a cooking
// direction; none may be stored (api_cache keeps the fetched page's text for 30 days).
const MASH_STEPS = [
  "Peel and dice the potatoes.",
  "Put them in a pot of cold water and bring to a boil.",
  "Cook until tender, about 15 minutes.",
  "Drain and mash with the butter and milk.",
  "Squeeze over the lemon juice.",
  "Crack the eggs into a bowl and beat well.",
];
const MASH_LAYOUTS: Record<string, string> = {
  "h2 'Cooking Instructions' + ul": `<h2>Cooking Instructions</h2><ul>${MASH_STEPS.map((s) => `<li>${s}</li>`).join("")}</ul>`,
  "h2 'Recipe Instructions' + p": `<h2>Recipe Instructions</h2>${MASH_STEPS.map((s) => `<p>${s}</p>`).join("")}`,
  "h2 'The Method' + p": `<h2>The Method</h2>${MASH_STEPS.map((s) => `<p>${s}</p>`).join("")}`,
  "numbered '1.' paragraphs, no heading": MASH_STEPS.map((s, i) => `<p>${i + 1}. ${s}</p>`).join(""),
  "one paragraph, no heading": `<p>${MASH_STEPS.join(" ")}</p>`,
};
describe("no stored record contains instruction text: common page-text layouts", () => {
  it.each(Object.entries(MASH_LAYOUTS))("%s", async (name, body) => {
    const url = `${V}/mash-${name.replace(/\W+/g, "-")}`;
    PAGE_FIXTURES[url] = () =>
      `<!doctype html><html><head><title>Mash</title></head><body><h1>Mash</h1><h2>Ingredients</h2><ul><li>2 lb potatoes</li><li>2 eggs</li><li>1 lemon</li></ul>${body}<h2>Notes</h2><p>Keeps well.</p></body></html>`;
    await addLinks(url);
    const stored = await wholeDatabase();
    const leaked = MASH_STEPS.filter((step) => stored.includes(step.slice(0, 20)));
    expect(leaked).toEqual([]);
  });
});

// ---------- Done when: blog without JSON-LD ----------
describe("blog without JSON-LD becomes a card through AI extraction", () => {
  it("one AI call, ingredients from the text, no step text stored or sent", async () => {
    const url = `${V}/plain-chili`;
    await addLinks(url);
    expect(allCounts().ai).toBe(1);
    const card = await byUrl(url);
    expect(card).toMatchObject({ title: "Plain Bean Chili | Verifier Eats", creator: "Verifier Eats", readProblem: null });
    expect(card.ingredients.map((i) => i.name)).toEqual(["kidney beans", "onion", "diced tomatoes", "chili powder"]);
    const prompt = mockAi.prompts.at(-1)!.input;
    expect(prompt).toContain("2 cans kidney beans");
    const stored = await wholeDatabase();
    for (const marker of STEP_MARKERS) {
      expect(stored, marker).not.toContain(marker);
      expect(prompt, `prompt: ${marker}`).not.toContain(marker);
    }
  });
});

// ---------- Done when: YouTube in both modes ----------
describe("YouTube fixture becomes a card in both modes", () => {
  const VIDEO = "https://youtu.be/fixtureVid2";
  it("Data API: title, channel, ingredients from the description; 1 videos.list", async () => {
    vi.stubEnv("YOUTUBE_API_KEY", "verifier-not-a-key");
    await addLinks(VIDEO);
    const card = await byUrl("https://www.youtube.com/watch?v=fixtureVid2");
    expect(card).toMatchObject({ title: "Ten Minute Garlic Noodles", creator: "Fixture Kitchen", sourceType: "youtube" });
    expect(card.ingredients.map((i) => i.name)).toEqual(["noodles", "garlic", "butter"]);
    expect([callCounters.youtube.count("videos.list"), callCounters.youtube.count("oembed"), allCounts().ai]).toEqual([1, 0, 1]);
  });
  it("oEmbed: title and channel only, marked partial; 1 oembed request", async () => {
    await addLinks(VIDEO);
    const card = await byUrl("https://www.youtube.com/watch?v=fixtureVid2");
    expect(card).toMatchObject({ title: "Ten Minute Garlic Noodles", creator: "Fixture Kitchen", partial: true, readProblem: null });
    expect([callCounters.youtube.count("videos.list"), callCounters.youtube.count("oembed")]).toEqual([0, 1]);
    expect(mockAi.prompts.at(-1)!.input).not.toContain("8 oz noodles");
  });
});

// ---------- Done when: refused addresses ----------
describe("refused links save nothing and make no calls", () => {
  it.each([
    "file:///etc/passwd",
    "FILE:///etc/hosts",
    "http://localhost",
    "http://localhost./x",
    "http://LOCALHOST:8080/",
    "http://127.0.0.1/",
    "http://127.1/",
    "http://0x7f000001/",
    "http://2130706433/",
    "http://0.0.0.0/",
    "http://169.254.169.254",
    "169.254.169.254/latest/meta-data/",
    "http://169.254.169.254./latest",
    "http://2852039166/latest",
    "http://0xa9fea9fe/",
    "http://[::ffff:169.254.169.254]/",
    "http://[::ffff:a9fe:a9fe]/",
    "http://[fd00:ec2::254]/",
    "http://[fe80::1]/",
    "http://[::1]:3000/",
    "http://metadata.google.internal/computeMetadata/v1/",
    "http://10.0.0.1/",
    "http://192.168.1.1/",
    "http://user:pw@recipes.example.com/x",
    "javascript:alert(1)",
    "data:text/html,hi",
    "ftp://recipes.example.com/x",
  ])("%s", async (link) => {
    const results = await addLinks(link);
    expect(results.map((r) => r.status)).toEqual(["rejected"]);
    expect(results[0].message).toBeTruthy();
    expect(await cards()).toHaveLength(0);
    expect(allCounts()).toEqual(ZERO);
  });

  it("a 10 MB page: refused, nothing stored, and a repeat makes no download", async () => {
    const huge = "https://big.example.com/huge";
    expect((await addLinks(huge))[0].status).toBe("rejected");
    expect(allCounts()).toMatchObject({ ai: 0, fetch: 1 });
    expect(await cards()).toHaveLength(0);
    expect((await wholeDatabase()).length).toBeLessThan(100_000);
    resetCallCounters();
    expect((await addLinks(huge))[0].status).toBe("rejected");
    expect(allCounts()).toEqual(ZERO);
  });

  it("parseSafeUrl and isPublicAddress agree with the plan for the metadata address", () => {
    expect(() => parseSafeUrl("http://169.254.169.254/")).toThrow();
    expect(isPublicAddress("169.254.169.254")).toBe(false);
    expect(isPublicAddress("fd00:ec2::254")).toBe(false);
    expect(isPublicAddress("::ffff:169.254.169.254")).toBe(false);
    expect(isPublicAddress("93.184.215.14")).toBe(true);
  });
});

describe("live fetcher (local server) against the default address checks", () => {
  let server: http.Server;
  let port: number;
  beforeAll(async () => {
    server = http.createServer((request, response) => {
      const to = (location: string) => response.writeHead(302, { location }).end();
      if (request.url === "/to-file") return to("file:///etc/passwd");
      if (request.url === "/to-localhost") return to("http://localhost:1/");
      if (request.url === "/to-metadata-decimal") return to("http://2852039166/latest");
      if (request.url === "/ten-mb") {
        response.writeHead(200, { "content-type": "text/html", "content-length": String(10 * 1024 * 1024) });
        return response.end();
      }
      response.writeHead(200, { "content-type": "text/html" }).end("<p>ok</p>");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    port = (server.address() as AddressInfo).port;
  });
  afterAll(() => {
    server.closeAllConnections();
    server.close();
  });

  // Only the very first hop to this test server is allowed; everything else uses the real checks.
  const transport = () =>
    createLiveTransport({
      timeoutMs: 2000,
      checkUrl: (raw) => (raw.startsWith(`http://pub.example.com:${port}/`) ? new URL(raw) : parseSafeUrl(raw)),
      isAllowedAddress: (address) => address === "127.0.0.1" || isPublicAddress(address),
      resolve: async (host) =>
        host === "pub.example.com" ? [{ address: "127.0.0.1", family: 4 }] : [{ address: "169.254.169.254", family: 4 }],
    });

  it.each(["/to-file", "/to-localhost", "/to-metadata-decimal"])("redirect %s is blocked", async (path) => {
    await expect(transport()(new URL(`http://pub.example.com:${port}${path}`))).rejects.toMatchObject({ reason: "blocked" });
  });
  it("a host that resolves to the metadata address is blocked at connect", async () => {
    await expect(transport()(new URL(`http://evil.example.com:${port}/`))).rejects.toMatchObject({ reason: "blocked" });
  });
  it("a declared 10 MB body is refused as too large", async () => {
    await expect(transport()(new URL(`http://pub.example.com:${port}/ten-mb`))).rejects.toMatchObject({ reason: "too_large" });
  });
});

// ---------- Done when: call budgets ----------
const NAMES = [
  "carrots", "kale", "ground turkey", "chicken thighs", "chicken breast", "ground beef", "salmon", "eggs",
  "whole milk", "greek yogurt", "cheddar cheese", "salted butter", "olive oil", "white rice", "pasta",
  "whole wheat bread", "rolled oats", "potatoes", "sweet potato", "onions", "garlic", "tomatoes",
  "spinach", "broccoli", "tofu",
];
const FIVE_BLOGS = [0, 1, 2, 3, 4].map((n) => `${V}/budget-${n}`);
FIVE_BLOGS.forEach((url, n) => {
  PAGE_FIXTURES[url] = () =>
    jsonLdPage({
      "@context": "https://schema.org",
      "@type": "Recipe",
      name: `Budget Dish ${n}`,
      recipeYield: "4",
      recipeIngredient: NAMES.slice(n * 5, n * 5 + 5).map((name) => `200 g ${name}`),
    });
});
// Large pages with no recipe data, each near the 20,000-character text cap.
const BIG_TEXT = [0, 1, 2, 3, 4].map((n) => `${V}/long-${n}`);
BIG_TEXT.forEach((url, n) => {
  PAGE_FIXTURES[url] = () =>
    `<!doctype html><html><head><title>Long ${n}</title></head><body><h2>Ingredients</h2><ul><li>2 eggs</li><li>1 cup rolled oats</li></ul><h2>Notes</h2>${"<p>A long story about the farm and the weather this year.</p>".repeat(500)}</body></html>`;
});

describe("call budgets", () => {
  it("5 blog links: 1 AI call, 1 fetch each, one search per unique ingredient, details in batches of 20 or fewer", async () => {
    const foodsSpy = vi.spyOn(mockNutritionTransport, "foods");
    const results = await addLinks(FIVE_BLOGS.join("\n"));
    expect(results.map((r) => r.status)).toEqual(Array(5).fill("added"));
    expect(allCounts()).toMatchObject({ ai: 1, fetch: 5, youtube: 0 });
    expect(callCounters.nutrition.count("search")).toBe(25);
    expect(foodsSpy.mock.calls.map(([ids]) => ids.length)).toEqual([20, 5]);
    const prompt = JSON.parse(mockAi.prompts.at(-1)!.input) as { links: unknown[] };
    expect(prompt.links).toHaveLength(5);

    // Exact repeat: zero calls of any kind, also with re-spelled links.
    resetCallCounters();
    expect((await addLinks(FIVE_BLOGS.join(" "))).every((r) => r.status === "already")).toBe(true);
    expect((await addLinks(FIVE_BLOGS.map((u) => `${u}?utm_source=x#top`).join(" "))).every((r) => r.status === "already")).toBe(true);
    expect(allCounts()).toEqual(ZERO);

    // Delete everything and paste again: all from the cache.
    for (const card of await cards()) await deleteCard(card.id);
    await addLinks(FIVE_BLOGS.join("\n"));
    expect(await cards()).toHaveLength(5);
    expect(allCounts()).toEqual(ZERO);
  });

  it("a later link only looks up its new ingredients", async () => {
    await addLinks(FIVE_BLOGS[0]);
    resetCallCounters();
    PAGE_FIXTURES[`${V}/overlap`] = () =>
      jsonLdPage({ "@type": "Recipe", name: "Overlap", recipeYield: "2", recipeIngredient: ["100 g carrots", "100 g kale", "100 g tofu"] });
    await addLinks(`${V}/overlap`);
    expect([allCounts().ai, callCounters.nutrition.count("search"), callCounters.nutrition.count("foods")]).toEqual([1, 1, 1]);
  });

  it("5 near-cap text pages still go in 1 AI call", async () => {
    await addLinks(BIG_TEXT.join(" "));
    expect(allCounts().ai).toBe(1);
    expect(await cards()).toHaveLength(5);
  });

  it("3 YouTube links: 1 videos.list request; repeat 0", async () => {
    vi.stubEnv("YOUTUBE_API_KEY", "verifier-not-a-key");
    await addLinks("https://youtu.be/fixtureVid1 https://www.youtube.com/watch?v=fixtureVid2 https://m.youtube.com/shorts/fixtureVid3");
    expect(callCounters.youtube.count()).toBe(1);
    expect(callCounters.youtube.count("videos.list")).toBe(1);
    expect(allCounts().ai).toBe(1);
    resetCallCounters();
    await addLinks("https://www.youtube.com/watch?v=fixtureVid1&t=3s https://youtu.be/fixtureVid2 https://youtu.be/fixtureVid3");
    expect(allCounts()).toEqual(ZERO);
  });

  it("5 identical pastes at once: 1 AI call, 1 fetch, 1 card", async () => {
    await Promise.all([1, 2, 3, 4, 5].map(() => addLinks(`${V}/plain-chili`)));
    expect(await cards()).toHaveLength(1);
    expect([allCounts().ai, allCounts().fetch]).toEqual([1, 1]);
  });

  it("a blank card (404) re-pasted makes 0 calls", async () => {
    expect((await addLinks(`${V}/missing`))[0].status).toBe("unread");
    resetCallCounters();
    expect((await addLinks(`${V}/missing`))[0].status).toBe("already");
    expect(allCounts()).toEqual(ZERO);
  });
});

// ---------- Invariant 4: AI answers validated; one retry, then a clear state ----------
describe("invalid AI answers", () => {
  const ok = (index: number) => ({
    index, is_recipe: true, title: "T", summary: "S.", servings: 2, ingredients: [], complete_list: true,
    cuisine: null, meal_types: [], tags: [], cook_minutes: null,
  });
  it.each([
    ["too few answers", { links: [ok(0)] }],
    ["duplicate index", { links: [ok(0), ok(0)] }],
    ["index out of range", { links: [ok(0), ok(5)] }],
    ["negative grams", { links: [ok(0), { ...ok(1), ingredients: [{ name: "x", qty: 1, unit: "g", grams: -1, query: "x" }] }] }],
    ["servings 0", { links: [ok(0), { ...ok(1), servings: 0 }] }],
    ["unknown unit", { links: [ok(0), { ...ok(1), ingredients: [{ name: "x", qty: 1, unit: "bucket", grams: 1, query: "x" }] }] }],
    ["not an object", "nonsense"],
  ])("%s: 2 calls, blank cards keeping the link, no crash", async (_label, answer) => {
    mockAi.setResponse("library-extract", answer);
    const results = await addLinks(`${V}/plain-chili ${V}/miso-squash`);
    expect(results.map((r) => r.status)).toEqual(["unread", "unread"]);
    expect(results[0].message).toMatch(/AI/);
    expect(allCounts().ai).toBe(2);
    const rows = await (await getDb()).select().from(aiCalls);
    expect(rows.map((r) => r.success)).toEqual([false, false]);
    expect((await cards()).every((c) => c.sourceUrl && c.ingredients.length === 0 && c.readProblem)).toBe(true);
  });
  it("AI service down: 1 call, blank cards", async () => {
    mockAi.setResponse("library-extract", () => {
      throw new Error("boom");
    });
    const results = await addLinks(`${V}/plain-chili`);
    expect(results[0].status).toBe("unread");
    expect(allCounts().ai).toBe(1);
  });
});

// ---------- Hard-rule groundwork for phase 5 ----------
describe("compound ingredients stay visible for the planner", () => {
  it("an AI that quietly drops pesto, fish sauce, Worcestershire, ghee and tahini cannot hide them", async () => {
    mockAi.setResponse("library-extract", {
      links: [
        {
          index: 0, is_recipe: true, title: "Green Noodle Bowl", summary: "Noodles.", servings: 2,
          ingredients: [{ name: "noodles", qty: 200, unit: "g", grams: 200, query: "noodles" }],
          complete_list: true, cuisine: null, meal_types: ["dinner"], tags: [], cook_minutes: null,
        },
      ],
    });
    await addLinks(PIG);
    const [row] = await (await getDb()).select().from(libraryCards);
    const lines = row.sourceLines.join("\n").toLowerCase();
    for (const term of ["pesto", "fish sauce", "worcestershire", "ghee", "tahini"]) expect(lines).toContain(term);
  });
});
