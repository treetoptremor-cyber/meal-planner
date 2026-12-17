// Verifier (phase 11): saving with the button and importing a recipe file, checked independently.
// Mock AI only; JSON Lines files are generated here (the repo keeps *.jsonl out of git).
import { beforeEach, describe, expect, it } from "vitest";
import { mockAi, type AiPrompt } from "@/lib/adapters/ai";
import { callCounters, resetCallCounters } from "@/lib/adapters/counter";
import { mockLibraryExtract } from "@/lib/adapters/ai/mock-library";
import { getDb } from "@/lib/db";
import { aiCalls, apiCache, deletedLinks, imports, ingredientFoods, libraryCards, rateLimits } from "@/lib/db/schema";
import { addLines, advanceImport, chunkBody, finishImport, readImportAgain, startImport } from "@/lib/library/import";
import { chunksOf, linesOf } from "@/lib/library/import-file";
import { getSaveKey, saveRecipe } from "@/lib/library/save";
import { getLibraryState } from "@/lib/library/store";
import type { ImportView } from "@/lib/library/types";

beforeEach(async () => {
  const db = await getDb();
  for (const table of [libraryCards, imports, deletedLinks, apiCache, aiCalls, ingredientFoods, rateLimits]) await db.delete(table);
  mockAi.reset();
  resetCallCounters();
});

const recipe = (n: number, extra: Record<string, unknown> = {}) => ({
  url: `https://verifier-kitchen.example.net/recipes/v-${n}`,
  title: `Verifier dish ${n}`,
  ingredients: [`2 cups verifier beans ${n}`, "1 lemon", "1 tbsp olive oil"],
  yield: "4 servings",
  total_time: "PT35M",
  keywords: ["Main", "Dinner"],
  ...extra,
});
const fileOf = (entries: unknown[]) => entries.map((entry) => (typeof entry === "string" ? entry : JSON.stringify(entry))).join("\n");

async function upload(text: string, bringBack = false): Promise<ImportView> {
  let view = await startImport({ fileName: "verifier.jsonl", bringBack });
  for (const [chunk, lines] of chunksOf(linesOf(text)).entries()) view = await addLines(view.id, chunkBody.parse({ chunk, lines }));
  return view;
}
const importAll = async (text: string) => advanceImport((await finishImport((await upload(text)).id)).id);
const cards = async () => (await getLibraryState()).cards;
const extractPrompts = () => mockAi.prompts.filter((prompt) => prompt.purpose === "library-extract");

describe("plan judgement (1): an invalid answer inside a batch job (§3 invariant 4: one retry, then a clear error)", () => {
  it("batch mode: a request whose answer is invalid is retried once automatically before it needs Read again", async () => {
    // 25 recipes: 3 requests. The first answered request in the job is invalid; every later answer is valid.
    mockAi.queueResponses("library-extract", { not: "an answer" });
    let view = await importAll(fileOf(Array.from({ length: 25 }, (_, n) => recipe(n))));
    for (let tries = 0; tries < 5 && (view.read?.waiting ?? 0) > 0; tries++) view = await advanceImport(view.id);
    const unread = (await cards()).filter((card) => card.state === "unread");
    console.log(
      `VERIFIER batch invalid answer: ${mockAi.batches.length} batch job(s), ${extractPrompts().length} requests answered, ${unread.length} cards left unread, failed=${view.read?.failed ?? "?"}`,
    );
    expect(unread).toEqual([]);
  });

  it("without batch mode the same invalid answer gets its one retry (control)", async () => {
    mockAi.setBatchMode(false);
    mockAi.queueResponses("library-extract", { not: "an answer" });
    let view = await importAll(fileOf(Array.from({ length: 25 }, (_, n) => recipe(n))));
    for (let tries = 0; tries < 5 && (view.read?.waiting ?? 0) > 0; tries++) view = await advanceImport(view.id);
    expect((await cards()).filter((card) => card.state === "unread")).toEqual([]);
    expect(extractPrompts()).toHaveLength(4);
  });

  it("a request that fails twice leaves its recipes unread, and Read again sends only those (1 request per 10)", async () => {
    mockAi.setBatchMode(false);
    // Every answer for the request holding dish 0 is invalid; the others are answered normally.
    mockAi.setResponse("library-extract", (prompt: AiPrompt) => (prompt.input.includes('Verifier dish 0"') ? { bad: true } : mockLibraryExtract(prompt)));
    let view = await importAll(fileOf(Array.from({ length: 25 }, (_, n) => recipe(n))));
    for (let tries = 0; tries < 5 && (view.read?.waiting ?? 0) > 0; tries++) view = await advanceImport(view.id);
    const unread = (await cards()).filter((card) => card.state === "unread");
    expect(unread.length).toBeGreaterThan(0);
    expect(unread.length).toBeLessThanOrEqual(10);
    mockAi.reset();
    mockAi.setBatchMode(false);
    resetCallCounters();
    view = await readImportAgain(view.id);
    for (let tries = 0; tries < 5 && (view.read?.waiting ?? 0) > 0; tries++) view = await advanceImport(view.id);
    expect(callCounters.ai.count()).toBe(1);
    expect(callCounters.fetcher.count()).toBe(0);
    const sent = extractPrompts().map((prompt) => prompt.input).join("\n");
    for (const card of unread) expect(sent).toContain(card.title);
    expect((await cards()).filter((card) => card.state === "unread")).toEqual([]);
  });
});

describe("Done when: import budgets and re-imports", () => {
  it("25 new recipes: 1 batch job of 3 requests; the same file again: no job and no calls; no page fetched", async () => {
    const text = fileOf(Array.from({ length: 25 }, (_, n) => recipe(n)));
    await importAll(text);
    expect(mockAi.batches).toHaveLength(1);
    expect(mockAi.batches[0].items).toHaveLength(3);
    expect(mockAi.batches[0].items.every((item) => (JSON.parse(item.prompt.input) as { links: unknown[] }).links.length <= 10)).toBe(true);
    resetCallCounters();
    const again = await importAll(text);
    expect(mockAi.batches).toHaveLength(1);
    expect(callCounters.ai.count() + callCounters.fetcher.count() + callCounters.nutrition.count()).toBe(0);
    expect(again.counts).toMatchObject({ new: 0, already: 25, filled: 0 });
    expect(await cards()).toHaveLength(25);
  });

  it("a longer file's job holds only the new lines", async () => {
    await importAll(fileOf(Array.from({ length: 12 }, (_, n) => recipe(n))));
    await importAll(fileOf(Array.from({ length: 15 }, (_, n) => recipe(n))));
    expect(mockAi.batches).toHaveLength(2);
    const sent = mockAi.batches[1].items.map((item) => item.prompt.input).join("\n");
    for (const n of [12, 13, 14]) expect(sent).toContain(`Verifier dish ${n}`);
    for (const n of [0, 5, 11]) expect(sent).not.toContain(`Verifier dish ${n}"`);
  });

  it("link spellings (query, fragment, trailing slash, host case) match between the save button and a file, either way round", async () => {
    const key = await getSaveKey();
    const a = recipe(1);
    expect((await saveRecipe({ k: key, d: a })).status).toBe("saved");
    const view = await importAll(fileOf([{ ...a, url: "https://VERIFIER-KITCHEN.example.net/recipes/v-1/?utm_source=feed#top" }]));
    expect(view.counts).toMatchObject({ new: 0, already: 1 });
    const b = recipe(2);
    await importAll(fileOf([{ ...b, url: `${b.url}/#jump` }]));
    resetCallCounters();
    expect((await saveRecipe({ k: key, d: { ...b, url: `${b.url}?ref=pin` } })).status).toBe("already");
    expect(callCounters.ai.count()).toBe(0);
    expect(await cards()).toHaveLength(2);
  });

  it("unsafe and private links are skipped with a reason, never fetched", async () => {
    const bad = [
      "http://127.0.0.1/r",
      "http://[::1]/r",
      "http://10.0.0.7/r",
      "http://192.168.1.2/r",
      "http://169.254.169.254/latest/meta-data",
      "file:///etc/passwd",
      "data:text/html,hi",
    ];
    const view = await upload(fileOf(bad.map((url, n) => ({ ...recipe(100 + n), url }))));
    expect(view.counts).toMatchObject({ new: 0, skipped: bad.length });
    expect(callCounters.fetcher.count()).toBe(0);
    expect(await cards()).toEqual([]);
  });

  it("no instructions from any field reach a stored record or a prompt", async () => {
    const steps = ["Preheat the oven to 425", "Whisk until smooth", "Simmer for 40 minutes", "Fold in the egg whites gently"];
    await importAll(
      fileOf([
        recipe(1, { instructions: steps[0], recipeInstructions: [{ "@type": "HowToStep", text: steps[1] }], description: steps[2] }),
        recipe(2, { raw: { html: `<p>${steps[3]}</p>` }, ingredients: ["1 cup flour", `${steps[0]}F and bake 20 minutes until golden.`] }),
        recipe(3, { keywords: ["Main", "Dinner", `${steps[2]} then serve`] }),
      ]),
    );
    const db = await getDb();
    const stored = JSON.stringify([await db.select().from(libraryCards), await db.select().from(apiCache), await db.select().from(imports)]);
    for (const step of steps) expect(stored).not.toContain(step);
    for (const prompt of mockAi.prompts as AiPrompt[]) for (const step of steps) expect(prompt.input).not.toContain(step);
  });
});

describe("Done when: save button budgets", () => {
  it("1 AI call and no fetch; again: 0 calls and 'already'; invalid or oversized data is refused", async () => {
    const key = await getSaveKey();
    expect((await saveRecipe({ k: key, d: recipe(7) })).status).toBe("saved");
    expect(callCounters.ai.count()).toBe(1);
    expect(callCounters.fetcher.count()).toBe(0);
    resetCallCounters();
    expect((await saveRecipe({ k: key, d: recipe(7) })).status).toBe("already");
    expect(callCounters.ai.count() + callCounters.fetcher.count() + callCounters.nutrition.count()).toBe(0);
    await expect(saveRecipe({ k: key, d: { ...recipe(8), ingredients: Array(500).fill("a fairly long ingredient line for size only") } })).rejects.toMatchObject({ status: 413 });
    await expect(saveRecipe({ k: key, d: { ...recipe(9), url: "http://localhost:3000/x" } })).rejects.toMatchObject({ status: 400 });
    expect(await cards()).toHaveLength(1);
  });

  it("a wrong key asks first and saves nothing", async () => {
    expect((await saveRecipe({ k: "guess", d: recipe(5) })).status).toBe("confirm");
    expect(await cards()).toEqual([]);
    expect(callCounters.ai.count()).toBe(0);
  });
});
