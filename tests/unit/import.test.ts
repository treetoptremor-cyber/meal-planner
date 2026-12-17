// Phase 11: importing a recipe file. Every line is accounted for, nothing is fetched, and the AI
// reads what is new in one batch job (or as ordinary calls where there is no batch mode).
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AiError, getAi, mockAi, type AiAdapter, type AiPrompt } from "@/lib/adapters/ai";
import { mockLibraryExtract } from "@/lib/adapters/ai/mock-library";
import { callCounters, resetCallCounters } from "@/lib/adapters/counter";
import { getDb } from "@/lib/db";
import { aiCalls, apiCache, deletedLinks, imports, ingredientFoods, libraryCards, rateLimits } from "@/lib/db/schema";
import {
  addLines,
  advanceImport,
  chunkBody,
  collectImports,
  finishImport,
  getImport,
  IMPORT_LIMITS,
  NO_INGREDIENTS,
  readImportAgain,
  skippedReport,
  startImport,
} from "@/lib/library/import";
import { chunksOf, FILE_LIMITS, linesOf } from "@/lib/library/import-file";
import { getSaveKey, saveRecipe } from "@/lib/library/save";
import { deleteCard, getLibraryState, lookUpCard, resolveCheck, updateCard } from "@/lib/library/store";
import type { ImportView } from "@/lib/library/types";

const recipe = (n: number, extra: Record<string, unknown> = {}) => ({
  url: `https://kitchen.example.org/recipes/dish-${n}`,
  title: `Dish number ${n}`,
  ingredients: [`2 cups dish ${n} beans`, "1 lemon", "2 tbsp olive oil"],
  yield: "4 servings",
  total_time: "PT30M",
  keywords: ["Main", "Dinner"],
  ...extra,
});

const fileOf = (entries: unknown[]) => entries.map((entry) => (typeof entry === "string" ? entry : JSON.stringify(entry))).join("\n");

/** Uploads a file the way the import screen does, without starting the AI read. */
async function upload(text: string, options: { bringBack?: boolean; name?: string } = {}): Promise<ImportView> {
  let view = await startImport({ fileName: options.name ?? "recipes.jsonl", bringBack: options.bringBack });
  for (const [chunk, lines] of chunksOf(linesOf(text)).entries()) {
    view = await addLines(view.id, chunkBody.parse({ chunk, lines }));
  }
  return view;
}

/** Uploads a file and starts its AI read. */
async function run(text: string, options: { bringBack?: boolean } = {}): Promise<ImportView> {
  return finishImport((await upload(text, options)).id);
}

/** Uploads a file and lets its AI read finish. */
async function importAll(text: string, options: { bringBack?: boolean } = {}): Promise<ImportView> {
  return advanceImport((await run(text, options)).id);
}

const cards = async () => (await getLibraryState()).cards.toSorted((a, b) => a.id - b.id);
const linksOf = (prompt: Pick<AiPrompt, "input">) => (JSON.parse(prompt.input) as { links: { index: number; title: string }[] }).links;

beforeEach(async () => {
  const db = await getDb();
  for (const table of [libraryCards, imports, deletedLinks, apiCache, aiCalls, ingredientFoods, rateLimits]) await db.delete(table);
  mockAi.reset();
  resetCallCounters();
});

describe("reading the file", () => {
  it("takes JSON Lines, with blank lines and Windows line ends, or a JSON array", () => {
    expect(linesOf('{"a":1}\r\n\r\n{"b":2}\n')).toEqual([
      { line: 1, text: '{"a":1}' },
      { line: 3, text: '{"b":2}' },
    ]);
    expect(linesOf('  [{"a":1},\n {"b":2}]')).toEqual([
      { line: 1, text: '{"a":1}' },
      { line: 2, text: '{"b":2}' },
    ]);
    expect(linesOf("[not json\n{}")).toHaveLength(2);
  });

  it("cuts it into chunks of a few hundred lines, leaving out what is too big to send", () => {
    const big = JSON.stringify({ raw: "x".repeat(FILE_LIMITS.lineBytes) });
    const chunks = chunksOf(linesOf(fileOf([...Array(650).fill('{"a":1}'), big])));
    expect(chunks.map((chunk) => chunk.length)).toEqual([300, 300, 51]);
    expect(chunks[2].at(-1)).toEqual({ line: 651, tooBig: true });
  });
});

describe("a file of 600 lines", () => {
  const bad: [string, string][] = [
    ["{not json", "Bad JSON"],
    ["just some words", "Bad JSON"],
    [JSON.stringify({ title: "No link here" }), "No link or title"],
    [JSON.stringify({ url: "https://kitchen.example.org/no-title", ingredients: ["1 lemon"] }), "No link or title"],
    [JSON.stringify([1, 2]), "No link or title"],
    [JSON.stringify({ ...recipe(9001), url: "javascript:alert(1)" }), "Unsafe link"],
    [JSON.stringify({ ...recipe(9002), url: "ftp://kitchen.example.org/a" }), "Unsafe link"],
    [JSON.stringify({ ...recipe(9003), url: "http://169.254.169.254/latest" }), "Unsafe link"],
    [JSON.stringify({ ...recipe(9004), url: "http://localhost/admin" }), "Unsafe link"],
    [JSON.stringify({ ...recipe(9005), raw: "x".repeat(20_000) }), "Too big (over 16 KB)"],
  ];
  const entries: unknown[] = Array.from({ length: 600 }, (_, index) => {
    if (index < 560) return recipe(index);
    if (index < 590) return { url: `https://kitchen.example.org/recipes/blank-${index}`, title: `Cut short ${index}` };
    return bad[index - 590][0];
  });
  const text = fileOf(entries);

  it("makes every line a card or a skipped line with its reason, fetching nothing", async () => {
    const uploaded = await upload(text);
    expect(uploaded.counts).toEqual({ lines: 600, new: 590, already: 0, filled: 0, skipped: 10 });
    const all = await cards();
    expect(all).toHaveLength(590);
    expect(all.filter((card) => card.state === "unread")).toHaveLength(560);
    const blanks = all.filter((card) => card.state === "blank");
    expect(blanks).toHaveLength(30);
    expect(new Set(blanks.map((card) => card.readProblem))).toEqual(new Set([NO_INGREDIENTS]));

    const report = await skippedReport(uploaded.id);
    expect(report.fileName).toBe("recipes-skipped.txt");
    const lines = report.text.trimEnd().split("\n");
    expect(lines).toHaveLength(10);
    bad.forEach(([, reason], index) => expect(lines[index]).toContain(`Line ${591 + index}: ${reason}`));

    expect(callCounters.fetcher.count()).toBe(0);
    expect(callCounters.youtube.count()).toBe(0);
    expect(callCounters.nutrition.count()).toBe(0);
    expect(callCounters.ai.count()).toBe(0);
  }, 120_000);

  it("then sends exactly one batch job, with every recipe in one request of at most 10", async () => {
    const view = await run(text);
    expect(callCounters.ai.count("batch")).toBe(1);
    expect(mockAi.batches).toHaveLength(1);
    expect(view.read).toMatchObject({ mode: "batch", total: 560, done: 0, waiting: 560, failed: 0 });
    const requests = mockAi.batches[0].items.map((item) => linksOf(item.prompt).map((link) => link.title));
    expect(requests).toHaveLength(56);
    expect(Math.max(...requests.map((titles) => titles.length))).toBeLessThanOrEqual(10);
    expect(requests.flat().sort()).toEqual(Array.from({ length: 560 }, (_, n) => `Dish number ${n}`).sort());
    expect(callCounters.fetcher.count()).toBe(0);
  }, 120_000);
});

describe("a file of about 10 MB", () => {
  it("imports with no request over 4 MB, each well inside the time limit", async () => {
    const entries = Array.from({ length: 10_000 }, (_, n) =>
      recipe(n, {
        author: "A fixture cook",
        ingredients: [
          "1 large yellow onion, finely chopped",
          "3 garlic cloves, thinly sliced",
          "2 tbsp extra-virgin olive oil",
          "1 15-oz. can chickpeas, rinsed, drained",
          "1 cup vegetable stock",
          "2 medium carrots, peeled, diced",
          "1 large bunch kale, ribs removed, leaves torn",
          "1 tsp ground cumin",
          "1 cup plain whole-milk yogurt",
          "2 cups cooked farro",
          "1 lemon, halved",
          "Kosher salt, freshly ground black pepper",
        ],
        description: "d".repeat(500),
      }),
    );
    const text = fileOf(entries);
    expect(Buffer.byteLength(text)).toBeGreaterThan(10 * 1024 * 1024);

    const chunks = chunksOf(linesOf(text));
    const started = await startImport({ fileName: "big.jsonl" });
    let view = started;
    let slowest = 0;
    for (const [chunk, lines] of chunks.entries()) {
      const body = JSON.stringify({ chunk, lines });
      expect(Buffer.byteLength(body)).toBeLessThan(IMPORT_LIMITS.chunkBytes);
      expect(lines.length).toBeLessThanOrEqual(FILE_LIMITS.linesPerChunk);
      const before = Date.now();
      view = await addLines(started.id, chunkBody.parse(JSON.parse(body)));
      slowest = Math.max(slowest, Date.now() - before);
    }
    expect(view.counts).toMatchObject({ lines: 10_000, new: 10_000, skipped: 0 });
    expect(slowest).toBeLessThan(30_000);

    const before = Date.now();
    view = await finishImport(started.id);
    expect(Date.now() - before).toBeLessThan(120_000);
    expect(view.read).toMatchObject({ mode: "batch", total: 10_000 });
    expect(callCounters.ai.count("batch")).toBe(1);
    expect(callCounters.fetcher.count()).toBe(0);
  }, 300_000);
});

describe("what is stored", () => {
  it("keeps only the allowed fields, and no directions from anywhere", async () => {
    await importAll(
      fileOf([
        recipe(1, {
          instructions: ["Preheat the oven to 425 and roast the beans."],
          recipeInstructions: [{ "@type": "HowToStep", text: "Whisk the miso with water until smooth." }],
          description: "Simmer for 40 minutes until thick, then serve.",
          raw: { html: "<p>Saute the onions until golden brown.</p>" },
          keywords: ["Main", "Dinner", "Fold the egg whites in gently and bake for 25 minutes."],
          author: "Fixture Cook",
          ingredients: ["2 cans white beans", "1 lemon", "Bake at 400 degrees for 25 minutes until crisp."],
        }),
      ]),
    );
    const db = await getDb();
    const stored = JSON.stringify([
      await db.select().from(libraryCards),
      await db.select().from(imports),
      await db.select().from(apiCache),
      await db.select().from(aiCalls),
    ]);
    for (const step of ["Preheat", "until smooth", "Simmer", "Saute", "golden brown", "Fold the egg", "until crisp", "HowToStep"]) {
      expect(stored).not.toContain(step);
    }
    for (const prompt of mockAi.prompts) expect(prompt.input).not.toMatch(/Preheat|until smooth|Simmer|Saute|Fold the egg|until crisp/);
    const [card] = await cards();
    expect(card).toMatchObject({ state: "read", sourceType: "import", creator: "Fixture Cook" });
  });
});

describe("importing again", () => {
  const first = [recipe(1), recipe(2), { url: "https://kitchen.example.org/recipes/short", title: "Cut short" }];

  it("adds nothing and sends no batch job when the file is unchanged", async () => {
    await importAll(fileOf(first));
    const before = await cards();
    resetCallCounters();
    const again = await run(fileOf(first));
    expect(again.counts).toEqual({ lines: 3, new: 0, already: 3, filled: 0, skipped: 0 });
    expect(again.read).toMatchObject({ mode: null, total: 0, waiting: 0 });
    expect(mockAi.batches).toHaveLength(1);
    expect(callCounters.ai.count()).toBe(0);
    expect(await cards()).toEqual(before);
  });

  it("sends nothing even while the first read is still out", async () => {
    mockAi.setBatchWait(5);
    await run(fileOf(first));
    const again = await run(fileOf(first));
    expect(again.counts).toMatchObject({ new: 0, already: 3 });
    expect(mockAi.batches).toHaveLength(1);
  });

  it("adds only the new lines of a longer file, and its job holds only those", async () => {
    await importAll(fileOf(first));
    const longer = await run(fileOf([...first, recipe(3), recipe(4)]));
    expect(longer.counts).toEqual({ lines: 5, new: 2, already: 3, filled: 0, skipped: 0 });
    expect(mockAi.batches).toHaveLength(2);
    expect(mockAi.batches[1].items.flatMap((item) => linksOf(item.prompt).map((link) => link.title))).toEqual(["Dish number 3", "Dish number 4"]);
  });

  it("fills in a blank card once the file has its ingredients", async () => {
    await importAll(fileOf(first));
    const blank = (await cards()).find((card) => card.state === "blank")!;
    expect(blank).toMatchObject({ title: "Cut short", readProblem: NO_INGREDIENTS, ingredients: [] });
    const later = await importAll(fileOf([...first.slice(0, 2), { ...first[2], ingredients: ["1 cup lentils", "1 carrot"] }]));
    expect(later.counts).toEqual({ lines: 3, new: 0, already: 2, filled: 1, skipped: 0 });
    expect(await cards()).toHaveLength(3);
    const filled = (await cards()).find((card) => card.id === blank.id)!;
    expect(filled).toMatchObject({ state: "read", readProblem: null });
    expect(filled.ingredients.length).toBeGreaterThan(0);
    expect(mockAi.batches[1].items).toHaveLength(1);
  });

  it("never changes a card the user edited", async () => {
    await importAll(fileOf(first));
    const [one] = await cards();
    await updateCard(one.id, {
      title: "Our beans",
      creator: null,
      summary: "The one we like.",
      cuisine: null,
      cookMinutes: 15,
      mealTypes: ["lunch"],
      tags: ["ours"],
      note: "Double the lemon.",
      ingredients: [{ name: "beans", qty: 1, unit: "cup", grams: 180 }],
    });
    const edited = (await cards())[0];
    const after = await importAll(fileOf([recipe(1, { ingredients: ["9 cups something else"], title: "Renamed upstream" }), recipe(2)]));
    expect(after.counts).toMatchObject({ new: 0, filled: 0, already: 2 });
    expect((await cards())[0]).toEqual(edited);
  });

  it("doesn't change an edited card that is blank either", async () => {
    await importAll(fileOf(first));
    const blank = (await cards()).find((card) => card.state === "blank")!;
    await updateCard(blank.id, { title: "Mine now", creator: null, summary: "", cuisine: null, cookMinutes: null, mealTypes: ["dinner"], tags: [], note: "", ingredients: [] });
    const later = await run(fileOf([{ ...first[2], ingredients: ["1 cup lentils"] }]));
    expect(later.counts).toMatchObject({ filled: 0, already: 1 });
    expect((await cards()).find((card) => card.id === blank.id)).toMatchObject({ title: "Mine now", state: "blank" });
  });

  it("leaves a deleted recipe deleted", async () => {
    await importAll(fileOf(first));
    await deleteCard((await cards())[0].id);
    const again = await run(fileOf(first));
    expect(again.counts).toEqual({ lines: 3, new: 0, already: 2, filled: 0, skipped: 1 });
    expect((await skippedReport(again.id)).text).toContain("You deleted this recipe before");
    expect(await cards()).toHaveLength(2);
  });

  it("brings a deleted recipe back when asked, with no AI call", async () => {
    await importAll(fileOf(first));
    await deleteCard((await cards())[0].id);
    resetCallCounters();
    const back = await run(fileOf(first), { bringBack: true });
    expect(back.counts).toEqual({ lines: 3, new: 1, already: 2, filled: 0, skipped: 0 });
    expect(callCounters.ai.count()).toBe(0);
    expect(mockAi.batches).toHaveLength(1);
    const all = await cards();
    expect(all).toHaveLength(3);
    expect(all.find((card) => card.title === "Dish number 1")).toMatchObject({ state: "read" });
    expect(await (await getDb()).select().from(deletedLinks)).toEqual([]);
  });

  it("reads the recipes of an upload that was cut off, when the file is imported again", async () => {
    await upload(fileOf(first));
    expect(mockAi.batches).toHaveLength(0);
    const again = await importAll(fileOf(first));
    expect(again.counts).toMatchObject({ new: 0, already: 3 });
    expect(again.read).toMatchObject({ total: 2, done: 2 });
    expect(mockAi.batches).toHaveLength(1);
    expect((await cards()).filter((card) => card.state === "read")).toHaveLength(2);
  });

  it("asks for the read after all when the request that closed the upload died before asking", async () => {
    const { id } = await upload(fileOf([recipe(1), recipe(2)]));
    const closed = (at: Date) => getDb().then((db) => db.update(imports).set({ finishedAt: at }).where(eq(imports.id, id)));
    // Closed a moment ago, the finishing request may still be at work.
    await closed(new Date());
    expect((await advanceImport(id)).read).toMatchObject({ mode: null, waiting: 2 });
    expect(mockAi.batches).toHaveLength(0);
    await closed(new Date(Date.now() - 10 * 60_000));
    expect((await advanceImport(id)).read).toMatchObject({ mode: "batch", total: 2, waiting: 2 });
    expect(mockAi.batches).toHaveLength(1);
    expect((await advanceImport(id)).read).toMatchObject({ done: 2, waiting: 0 });
    expect(mockAi.batches).toHaveLength(1);
  });

  it("counts a recipe that is in the file twice once", async () => {
    const view = await run(fileOf([recipe(1), { ...recipe(1), url: "https://kitchen.example.org/recipes/dish-1/?from=feed" }]));
    expect(view.counts).toEqual({ lines: 2, new: 1, already: 1, filled: 0, skipped: 0 });
    expect(await cards()).toHaveLength(1);
  });

  it("doesn't count a chunk twice when its request is sent again", async () => {
    const started = await startImport({ fileName: "recipes.jsonl" });
    const body = { chunk: 0, lines: [{ line: 1, text: JSON.stringify(recipe(1)) }] };
    await addLines(started.id, body);
    expect((await addLines(started.id, body)).counts).toMatchObject({ lines: 1, new: 1 });
    await finishImport(started.id);
    expect((await finishImport(started.id)).read).toMatchObject({ total: 1 });
    expect(mockAi.batches).toHaveLength(1);
  });
});

describe("the same recipe from the save button and from a file", () => {
  const variants = [
    "https://kitchen.example.org/recipes/dish-1?utm_source=feed",
    "https://kitchen.example.org/recipes/dish-1#ingredients",
    "https://kitchen.example.org/recipes/dish-1/",
    "https://KITCHEN.Example.org/recipes/dish-1",
  ];
  const save = async (url: string) =>
    saveRecipe({ k: await getSaveKey(), d: { url, title: "Dish number 1", ingredients: recipe(1).ingredients, keywords: ["Main", "Dinner"] } });

  it.each(variants)("is one recipe, saved first as %s", async (url) => {
    expect((await save(url)).status).toBe("saved");
    const view = await run(fileOf([recipe(1)]));
    expect(view.counts).toMatchObject({ new: 0, already: 1 });
    expect(await cards()).toHaveLength(1);
    expect(mockAi.batches).toHaveLength(0);
  });

  it.each(variants)("is one recipe, imported first and saved as %s", async (url) => {
    await importAll(fileOf([recipe(1)]));
    expect((await save(url)).status).toBe("already");
    expect(await cards()).toHaveLength(1);
  });

  it.each(variants)("is one recipe, imported as %s and saved plain", async (url) => {
    await importAll(fileOf([recipe(1, { url })]));
    expect((await save(recipe(1).url)).status).toBe("already");
    expect(await cards()).toHaveLength(1);
  });

  it("fills in a blank card from the file", async () => {
    await run(fileOf([{ url: recipe(1).url, title: "Dish number 1" }]));
    expect((await save(recipe(1).url)).status).toBe("filled");
    expect(await cards()).toEqual([expect.objectContaining({ state: "read" })]);
  });
});

describe("the AI read of an import", () => {
  const twentyFive = fileOf(Array.from({ length: 25 }, (_, n) => recipe(n)));

  it("sends 25 new recipes as one batch job of 3 requests", async () => {
    const view = await run(twentyFive);
    expect(callCounters.ai.count()).toBe(1);
    expect(callCounters.ai.count("batch")).toBe(1);
    expect(mockAi.batches.map((batch) => batch.items.map((item) => linksOf(item.prompt).length))).toEqual([[10, 10, 5]]);
    const done = await advanceImport(view.id);
    expect(done.read).toMatchObject({ mode: "batch", total: 25, done: 25, waiting: 0, failed: 0 });
    expect((await cards()).every((card) => card.state === "read")).toBe(true);
  });

  it("waits while the job is running, and collects it from the Library too", async () => {
    mockAi.setBatchWait(2);
    const view = await run(twentyFive);
    expect((await advanceImport(view.id)).read).toMatchObject({ waiting: 25 });
    expect(await collectImports()).toEqual({ waiting: 25, changed: false });
    expect(await collectImports()).toEqual({ waiting: 0, changed: true });
    expect((await getImport(view.id)).read).toMatchObject({ done: 25 });
    expect(await collectImports()).toEqual({ waiting: 0, changed: false });
  });

  it("uses the AI's ingredient names, never names split by code", async () => {
    mockAi.setResponse("library-extract", (prompt: AiPrompt) => ({
      links: linksOf(prompt).map(({ index }) => ({
        index,
        is_recipe: true,
        title: "Basil chicken",
        summary: "Chicken with greens.",
        servings: 4,
        ingredients: [
          { name: "chicken thighs", qty: 1.5, unit: "lb", grams: 680, query: "chicken thigh raw" },
          { name: "kale", qty: 1, unit: "bunch", grams: 250, query: "kale raw" },
          { name: "basil", qty: null, unit: null, grams: null, query: "basil fresh" },
        ],
        complete_list: true,
        cuisine: null,
        meal_types: ["dinner"],
        tags: [],
        cook_minutes: null,
      })),
    }));
    const lines = ["1½ lb. skinless, boneless chicken thighs", "1 large bunch kale", "Thai or sweet basil leaves"];
    const view = await run(fileOf([recipe(1, { title: "Basil chicken", ingredients: lines })]));
    // Before the read, the card has its lines and no names at all.
    expect(await cards()).toEqual([expect.objectContaining({ state: "unread", ingredients: [], lines })]);
    await advanceImport(view.id);
    const [card] = await cards();
    expect(card.ingredients.map((item) => item.name)).toEqual(["chicken thighs", "kale", "basil"]);
    const [row] = await (await getDb()).select().from(libraryCards);
    expect(row.sourceLines).toEqual(lines);
    // Each original line is kept beside what was read from it.
    expect(row.ingredients.map((item) => item.line)).toEqual(lines);
  });

  it("keeps each line beside the ingredient the answer says came from it", async () => {
    mockAi.setResponse("library-extract", (prompt: AiPrompt) => ({
      links: linksOf(prompt).map(({ index }) => ({
        index, is_recipe: true, title: "Kale plate", summary: "", servings: 2, complete_list: true, cuisine: null,
        ingredients: [
          { name: "kale", qty: 1, unit: "bunch", grams: 250, query: "kale raw", line: 1 },
          { name: "lemon", qty: 1, unit: "item", grams: 100, query: "lemon", line: 0 },
          { name: "olive oil", qty: null, unit: null, grams: null, query: "olive oil", line: 7 },
          { name: "garlic", qty: 2, unit: "clove", grams: 10, query: "garlic raw", line: null },
        ],
        meal_types: ["dinner"], tags: [], cook_minutes: null,
      })),
    }));
    await importAll(fileOf([recipe(1, { title: "Kale plate", ingredients: ["1 lemon", "1 large bunch kale"] })]));
    const [row] = await (await getDb()).select().from(libraryCards);
    expect(row.ingredients.map((item) => [item.name, item.line])).toEqual([
      ["kale", "1 large bunch kale"],
      ["lemon", "1 lemon"],
      ["olive oil", undefined],
      ["garlic", undefined],
    ]);
  });

  it("runs the same 3 requests as ordinary calls without batch mode, and resumes with only the rest", async () => {
    mockAi.setBatchMode(false);
    const view = await run(twentyFive);
    expect(view.read).toMatchObject({ mode: "calls", total: 25, waiting: 25 });
    expect(callCounters.ai.count()).toBe(0);

    const half = await advanceImport(view.id, 1);
    expect(half.read).toMatchObject({ done: 10, waiting: 15 });
    expect(callCounters.ai.count()).toBe(1);
    // The screen is closed here. Nothing more is sent until it is opened again.
    expect((await getImport(view.id)).read).toMatchObject({ done: 10, waiting: 15 });

    resetCallCounters();
    const sent = mockAi.prompts.length;
    const rest = await advanceImport(view.id, 5);
    expect(rest.read).toMatchObject({ done: 25, waiting: 0, failed: 0 });
    expect(callCounters.ai.count()).toBe(2);
    expect(callCounters.ai.count("batch")).toBe(0);
    const titles = mockAi.prompts.slice(sent).flatMap((prompt) => linksOf(prompt).map((link) => link.title)).sort();
    expect(titles).toEqual(Array.from({ length: 15 }, (_, n) => `Dish number ${n + 10}`).sort());

    resetCallCounters();
    await advanceImport(view.id, 5);
    expect(callCounters.ai.count()).toBe(0);
  });

  it("leaves a failed request's recipes unread, and Read again sends only those", async () => {
    mockAi.setResponse("library-extract", (prompt: AiPrompt) => {
      if (linksOf(prompt).some((link) => link.title === "Dish number 0")) throw new Error("server_error");
      return mockLibraryExtract(prompt);
    });
    const view = await importAll(twentyFive);
    expect(view.read).toMatchObject({ total: 25, done: 15, failed: 10, waiting: 0 });
    // A request that got no answer at all isn't one with an invalid answer: it isn't sent again by itself.
    expect(mockAi.batches).toHaveLength(1);
    const unread = (await cards()).filter((card) => card.state === "unread");
    expect(unread.map((card) => card.title).sort()).toEqual(Array.from({ length: 10 }, (_, n) => `Dish number ${n}`).sort());

    mockAi.setResponse("library-extract", mockLibraryExtract);
    resetCallCounters();
    const again = await readImportAgain(view.id);
    expect(mockAi.batches).toHaveLength(2);
    expect(mockAi.batches[1].items.map((item) => linksOf(item.prompt).length)).toEqual([10]);
    const done = await advanceImport(again.id);
    expect(done.read).toMatchObject({ total: 25, done: 25, failed: 0, waiting: 0 });
    expect(callCounters.ai.count("batch")).toBe(1);
    await expect(readImportAgain(view.id)).rejects.toThrow(/Nothing is waiting/);
  });

  it("does the same without batch mode", async () => {
    mockAi.setBatchMode(false);
    mockAi.queueResponses("library-extract", {}, {});
    const view = await run(twentyFive);
    let state = await advanceImport(view.id, 1);
    expect(state.read).toMatchObject({ failed: 10, waiting: 15 });
    state = await advanceImport(view.id, 5);
    expect(state.read).toMatchObject({ done: 15, failed: 10, waiting: 0 });
    resetCallCounters();
    state = await readImportAgain(view.id);
    state = await advanceImport(view.id, 5);
    expect(state.read).toMatchObject({ total: 25, done: 25, failed: 0 });
    expect(callCounters.ai.count()).toBe(1);
  });

  it("keeps what the user edited while the job was out", async () => {
    mockAi.setBatchWait(1);
    const view = await run(fileOf([recipe(1)]));
    const [waiting] = await cards();
    await updateCard(waiting.id, { title: "Friday beans", creator: null, summary: "", cuisine: "Greek", cookMinutes: 12, mealTypes: ["dinner"], tags: ["friday"], note: "Ours.", ingredients: [] });
    await advanceImport(view.id);
    await advanceImport(view.id);
    const [card] = await cards();
    expect(card).toMatchObject({ state: "read", title: "Friday beans", cuisine: "Greek", cookMinutes: 12, tags: ["friday"], note: "Ours." });
    expect(card.ingredients.length).toBeGreaterThan(0);
  });

  it("puts a disagreement with the keywords on Check these, unchanged until the user picks", async () => {
    mockAi.setResponse("library-extract", (prompt: AiPrompt) => ({
      links: linksOf(prompt).map(({ index }) => ({
        index,
        is_recipe: true,
        title: "Dish number 1",
        summary: "Beans.",
        servings: 4,
        ingredients: [{ name: "beans", qty: 2, unit: "cup", grams: 360, query: "beans" }],
        complete_list: true,
        cuisine: null,
        meal_types: ["dinner"],
        course: "side",
        tags: [],
        cook_minutes: 30,
      })),
    }));
    await importAll(fileOf([recipe(1, { keywords: ["Main"] })]));
    const [card] = await cards();
    expect(card).toMatchObject({ course: "main", mealTypes: ["dinner"] });
    expect(card.check).toMatchObject({ reason: "disagree", keywords: { course: "main" }, ai: { course: "side" } });
    await resolveCheck(card.id, "ai");
    expect((await cards())[0]).toMatchObject({ course: "side", check: null });
  });

  it("doesn't look up nutrition until a card is opened", async () => {
    await importAll(twentyFive);
    const all = await cards();
    expect(callCounters.nutrition.count()).toBe(0);
    expect(all.every((card) => card.macros === null && card.needsLookup)).toBe(true);
    await lookUpCard(all[0].id);
    expect(callCounters.nutrition.count()).toBeGreaterThan(0);
  });

  it("waits out the rate limit without failing anything", async () => {
    mockAi.setBatchMode(false);
    const view = await run(twentyFive);
    const db = await getDb();
    const { takeAiSlot } = await import("@/lib/adapters/ai/limit");
    // Tests run with the limit far out of the way, so it is brought close for this one.
    vi.stubEnv("AI_LIMIT_PER_MINUTE", "3");
    try {
      while (!(await takeAiSlot(db))) {
        /* use up the allowance */
      }
      const held = await advanceImport(view.id, 5);
      expect(held.read).toMatchObject({ done: 0, failed: 0, waiting: 25 });
      expect(held.retryAfter).toBeGreaterThan(0);
    } finally {
      vi.unstubAllEnvs();
    }
    await db.delete(rateLimits);
    expect((await advanceImport(view.id, 5)).read).toMatchObject({ done: 25 });
  });
});

describe("an invalid answer inside a batch job", () => {
  const twentyFive = fileOf(Array.from({ length: 25 }, (_, n) => recipe(n)));
  /** The titles of dishes `from` to `from + count - 1`, in the order `sentIn` gives them. */
  const dishes = (from: number, count = 10) => Array.from({ length: count }, (_, n) => `Dish number ${from + n}`).sort();
  /** What one batch job held, request by request. */
  const sentIn = (job: number) => mockAi.batches[job].items.map((item) => linksOf(item.prompt).map((link) => link.title).sort());

  /** Requests holding any of these recipes are answered with something that doesn't match the schema, while `when` holds. */
  const invalidFor = (titles: string[], when: () => boolean = () => true) =>
    mockAi.setResponse("library-extract", (prompt: AiPrompt) =>
      when() && linksOf(prompt).some((link) => titles.includes(link.title)) ? { not: "an answer" } : mockLibraryExtract(prompt),
    );
  // The mock answers a job's requests when the job is looked at, and until the retry goes there is one job.
  const inFirstJob = () => mockAi.batches.length === 1;

  it("gets its recipes, and only those, sent once more by itself", async () => {
    invalidFor(["Dish number 0"], inFirstJob);
    const view = await importAll(twentyFive);
    expect(view.read).toMatchObject({ mode: "batch", total: 25, done: 15, failed: 0, waiting: 10 });
    expect(mockAi.batches).toHaveLength(2);
    expect(sentIn(1)).toEqual([dishes(0)]);
    expect(callCounters.ai.count()).toBe(2);
    expect(callCounters.ai.count("batch")).toBe(2);
    // The retry is still out: there is nothing to tap yet, and the Library keeps looking.
    expect((await getLibraryState()).reading).toBe(true);
    await expect(readImportAgain(view.id)).rejects.toThrow(/still reading/);

    expect((await advanceImport(view.id)).read).toMatchObject({ total: 25, done: 25, failed: 0, waiting: 0 });
    expect((await cards()).every((card) => card.state === "read")).toBe(true);
    expect((await getLibraryState()).reading).toBe(false);
    expect(mockAi.batches).toHaveLength(2);
    expect(callCounters.fetcher.count()).toBe(0);
  });

  it("sends every request that came back invalid together, in one job", async () => {
    invalidFor(["Dish number 0", "Dish number 20"], inFirstJob);
    const view = await importAll(twentyFive);
    expect(view.read).toMatchObject({ done: 10, failed: 0, waiting: 15 });
    expect(mockAi.batches).toHaveLength(2);
    expect(sentIn(1).flat().sort()).toEqual([...dishes(0), ...dishes(20, 5)].sort());
    // Regrouped, so it is one request per 10 recipes.
    expect(sentIn(1).map((titles) => titles.length)).toEqual([10, 5]);
    expect((await advanceImport(view.id)).read).toMatchObject({ done: 25, failed: 0, waiting: 0 });
  });

  it("leaves them unread for Read again only when the retry is invalid too, and doesn't ask a third time", async () => {
    invalidFor(["Dish number 0"]);
    const view = await importAll(twentyFive);
    expect(view.read).toMatchObject({ failed: 0, waiting: 10, problem: null });

    const after = await advanceImport(view.id);
    expect(after.read).toMatchObject({
      total: 25,
      done: 15,
      failed: 10,
      waiting: 0,
      problem: "The AI didn't return a usable answer for these recipes.",
    });
    expect((await cards()).filter((card) => card.state === "unread").map((card) => card.title).sort()).toEqual(dishes(0));
    await advanceImport(view.id);
    expect(await collectImports()).toEqual({ waiting: 0, changed: false });
    expect(mockAi.batches).toHaveLength(2);

    // Read again is a new request, and its answer gets a retry of its own.
    invalidFor(["Dish number 0"], () => mockAi.batches.length === 3);
    resetCallCounters();
    await readImportAgain(view.id);
    expect(sentIn(2)).toEqual([dishes(0)]);
    expect((await advanceImport(view.id)).read).toMatchObject({ failed: 0, waiting: 10 });
    expect(sentIn(3)).toEqual([dishes(0)]);
    expect((await advanceImport(view.id)).read).toMatchObject({ total: 25, done: 25, failed: 0, waiting: 0 });
    expect(callCounters.ai.count("batch")).toBe(2);
    await expect(readImportAgain(view.id)).rejects.toThrow(/Nothing is waiting/);
  });

  it("waits until all of a big job is in, so there is still only one retry job", async () => {
    // One request more than a single look at a job takes in.
    const last = IMPORT_LIMITS.collectAtOnce * IMPORT_LIMITS.perRequest;
    const recipes = last + 10;
    invalidFor(["Dish number 0", `Dish number ${last}`], inFirstJob);
    const view = await importAll(fileOf(Array.from({ length: recipes }, (_, n) => recipe(n))));
    expect(mockAi.batches[0].items).toHaveLength(IMPORT_LIMITS.collectAtOnce + 1);
    expect(view.read).toMatchObject({ total: recipes, done: last - 10, failed: 0, waiting: 20 });
    expect(mockAi.batches).toHaveLength(1);

    expect((await advanceImport(view.id)).read).toMatchObject({ done: last - 10, failed: 0, waiting: 20 });
    expect(mockAi.batches).toHaveLength(2);
    expect(sentIn(1)).toEqual([dishes(0), dishes(last)]);
    expect((await advanceImport(view.id)).read).toMatchObject({ done: recipes, failed: 0, waiting: 0 });
    expect(mockAi.batches).toHaveLength(2);
  }, 120_000);

  it("is sent again once when the import screen and the Library look at the same moment", async () => {
    invalidFor(["Dish number 0"], inFirstJob);
    const view = await run(twentyFive);
    await Promise.all([advanceImport(view.id), advanceImport(view.id), collectImports(), collectImports()]);
    expect(mockAi.batches).toHaveLength(2);
    expect(sentIn(1)).toEqual([dishes(0)]);
    expect(callCounters.ai.count("batch")).toBe(2);
    expect((await advanceImport(view.id)).read).toMatchObject({ total: 25, done: 25, failed: 0, waiting: 0 });
    expect(mockAi.batches).toHaveLength(2);
  });

  it("is picked up by the Library when the import screen is closed", async () => {
    invalidFor(["Dish number 0"], inFirstJob);
    await run(twentyFive);
    expect(await collectImports()).toEqual({ waiting: 10, changed: true });
    expect(mockAi.batches).toHaveLength(2);
    expect(await collectImports()).toEqual({ waiting: 0, changed: true });
    expect((await cards()).every((card) => card.state === "read")).toBe(true);
  });

  it("leaves out of the retry a recipe deleted while the job was out", async () => {
    invalidFor(["Dish number 0"], inFirstJob);
    const view = await run(twentyFive);
    await deleteCard((await cards()).find((card) => card.title === "Dish number 3")!.id);
    await advanceImport(view.id);
    expect(sentIn(1)).toEqual([dishes(0).filter((title) => title !== "Dish number 3")]);
    expect((await advanceImport(view.id)).read).toMatchObject({ total: 24, done: 24, failed: 0, waiting: 0 });
  });

  it("makes no second job when nothing in it needs reading any more", async () => {
    invalidFor(["Dish number 0"], inFirstJob);
    const view = await run(fileOf([recipe(0)]));
    await deleteCard((await cards())[0].id);
    expect((await advanceImport(view.id)).read).toMatchObject({ total: 0, failed: 0, waiting: 0 });
    expect(mockAi.batches).toHaveLength(1);
    expect((await getLibraryState()).reading).toBe(false);
  });

  it("waits out the rate limit before the retry, without failing anything", async () => {
    invalidFor(["Dish number 0"], inFirstJob);
    const view = await run(twentyFive);
    const db = await getDb();
    const { takeAiSlot } = await import("@/lib/adapters/ai/limit");
    vi.stubEnv("AI_LIMIT_PER_MINUTE", "3");
    try {
      while (!(await takeAiSlot(db))) {
        /* use up the allowance */
      }
      const held = await advanceImport(view.id);
      expect(held.read).toMatchObject({ done: 15, failed: 0, waiting: 10 });
      expect(held.retryAfter).toBeGreaterThan(0);
      expect(mockAi.batches).toHaveLength(1);
    } finally {
      vi.unstubAllEnvs();
    }
    await db.delete(rateLimits);
    expect((await advanceImport(view.id)).read).toMatchObject({ waiting: 10 });
    expect(mockAi.batches).toHaveLength(2);
    expect((await advanceImport(view.id)).read).toMatchObject({ total: 25, done: 25, failed: 0, waiting: 0 });
  });

  it("offers Read again if the retry can't be handed over", async () => {
    invalidFor(["Dish number 0"], inFirstJob);
    const view = await run(twentyFive);
    const ai = getAi();
    const down: AiAdapter = {
      ...ai,
      batch: {
        ...ai.batch!,
        submit: async () => {
          throw new AiError("The AI service could not take the batch job. Please try again.");
        },
      },
    };
    expect((await advanceImport(view.id, 1, down)).read).toMatchObject({
      total: 25,
      done: 15,
      failed: 10,
      waiting: 0,
      problem: "The AI service could not take the batch job. Please try again.",
    });
    expect((await getLibraryState()).reading).toBe(false);
    await readImportAgain(view.id);
    expect((await advanceImport(view.id)).read).toMatchObject({ total: 25, done: 25, failed: 0, waiting: 0 });
  });

  it("is taken up again when the server request that was sending the retry died", async () => {
    invalidFor(["Dish number 0"], inFirstJob);
    const view = await run(twentyFive);
    const ai = getAi();
    let reached!: () => void;
    const sending = new Promise<void>((resolve) => (reached = resolve));
    const dying: AiAdapter = {
      ...ai,
      batch: {
        ...ai.batch!,
        submit: () => {
          reached();
          return new Promise<string>(() => {});
        },
      },
    };
    void advanceImport(view.id, 1, dying);
    await sending;
    // Taken a moment ago, so that request may still be at work.
    expect((await advanceImport(view.id)).read).toMatchObject({ done: 15, failed: 0, waiting: 10 });
    expect(mockAi.batches).toHaveLength(1);

    const later = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 10 * 60_000);
    try {
      expect((await advanceImport(view.id)).read).toMatchObject({ waiting: 10 });
    } finally {
      later.mockRestore();
    }
    expect(mockAi.batches).toHaveLength(2);
    expect((await advanceImport(view.id)).read).toMatchObject({ total: 25, done: 25, failed: 0, waiting: 0 });
  });
});
