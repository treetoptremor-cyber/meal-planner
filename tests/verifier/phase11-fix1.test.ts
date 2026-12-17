// Verifier (phase 11, fix round 1): the batch-job retry of invalid answers, pushed harder.
// Mock AI only; JSON Lines files are generated here (the repo keeps *.jsonl out of git).
import { beforeEach, describe, expect, it } from "vitest";
import { mockAi, type AiPrompt } from "@/lib/adapters/ai";
import { callCounters, resetCallCounters } from "@/lib/adapters/counter";
import { mockLibraryExtract } from "@/lib/adapters/ai/mock-library";
import { getDb } from "@/lib/db";
import { aiCalls, apiCache, deletedLinks, imports, ingredientFoods, libraryCards, rateLimits } from "@/lib/db/schema";
import { addLines, advanceImport, chunkBody, finishImport, readImportAgain, startImport } from "@/lib/library/import";
import { chunksOf, linesOf } from "@/lib/library/import-file";
import { getLibraryState } from "@/lib/library/store";
import type { ImportView } from "@/lib/library/types";

beforeEach(async () => {
  const db = await getDb();
  for (const table of [libraryCards, imports, deletedLinks, apiCache, aiCalls, ingredientFoods, rateLimits]) await db.delete(table);
  mockAi.reset();
  resetCallCounters();
});

const recipe = (n: number) => ({
  url: `https://verifier-retry.example.net/recipes/r-${n}`,
  title: `Retry dish ${n}`,
  ingredients: [`2 cups retry beans ${n}`, "1 lemon", "1 tbsp olive oil"],
  yield: "4 servings",
  total_time: "PT35M",
  keywords: ["Main", "Dinner"],
});
const fileOf = (n: number) => Array.from({ length: n }, (_, i) => JSON.stringify(recipe(i))).join("\n");

async function importAll(text: string): Promise<ImportView> {
  let view = await startImport({ fileName: "retry.jsonl", bringBack: false });
  for (const [chunk, lines] of chunksOf(linesOf(text)).entries()) view = await addLines(view.id, chunkBody.parse({ chunk, lines }));
  view = await advanceImport((await finishImport(view.id)).id);
  for (let tries = 0; tries < 8 && (view.read?.waiting ?? 0) > 0; tries++) view = await advanceImport(view.id);
  return view;
}
const unread = async () => (await getLibraryState()).cards.filter((card) => card.state === "unread");
const linksIn = (prompt: { input: string }) => (JSON.parse(prompt.input) as { links: unknown[] }).links.length;

describe("fix 1: invalid batch answers get exactly one retry, then a clear error and Read again", () => {
  it("every answer invalid: 2 batch jobs (no third), all cards unread, failed counted with a problem, Read again then reads them at 1 request per 10", async () => {
    mockAi.setResponse("library-extract", { not: "an answer" });
    const view = await importAll(fileOf(25));
    console.log(
      `VERIFIER all invalid: jobs=${mockAi.batches.length} sizes=${mockAi.batches.map((b) => b.items.length).join(",")} failed=${view.read?.failed} waiting=${view.read?.waiting} problem=${JSON.stringify(view.read?.problem)}`,
    );
    expect(mockAi.batches).toHaveLength(2);
    expect(mockAi.batches[1].items).toHaveLength(3);
    expect(mockAi.batches[1].items.every((item) => linksIn(item.prompt) <= 10)).toBe(true);
    expect(await unread()).toHaveLength(25);
    expect(view.read?.failed).toBe(25);
    expect(view.read?.waiting).toBe(0);
    expect(view.read?.problem).toBeTruthy();
    // Looking again sends nothing more.
    await advanceImport(view.id);
    expect(mockAi.batches).toHaveLength(2);
    // Read again with good answers: 25 unread -> 3 requests, all read.
    mockAi.reset();
    resetCallCounters();
    let again = await readImportAgain(view.id);
    for (let tries = 0; tries < 8 && (again.read?.waiting ?? 0) > 0; tries++) again = await advanceImport(again.id);
    const requests = mockAi.batches.reduce((sum, b) => sum + b.items.length, 0) + (mockAi.batches.length ? 0 : callCounters.ai.count());
    console.log(`VERIFIER read again after double failure: requests=${requests} fetch=${callCounters.fetcher.count()} unread=${(await unread()).length}`);
    expect(requests).toBe(3);
    expect(callCounters.fetcher.count()).toBe(0);
    expect(await unread()).toEqual([]);
  });

  it("two of three requests invalid: the one retry job holds only their 20 recipes, ≤10 per request, and the valid request is not resent", async () => {
    let answered = 0;
    mockAi.setResponse("library-extract", (prompt: AiPrompt) => {
      answered++;
      return answered <= 2 ? { bad: true } : mockLibraryExtract(prompt);
    });
    const view = await importAll(fileOf(25));
    const retryLinks = mockAi.batches[1]?.items.map((item) => linksIn(item.prompt)) ?? [];
    console.log(`VERIFIER 2 of 3 invalid: jobs=${mockAi.batches.length} retry request sizes=${retryLinks.join(",")} unread=${(await unread()).length}`);
    expect(mockAi.batches).toHaveLength(2);
    expect(retryLinks.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(20);
    expect(retryLinks.every((n) => n <= 10)).toBe(true);
    expect(await unread()).toEqual([]);
    expect(view.read?.failed).toBe(0);
  });

  it("an answer that is an error (not invalid output) is not retried automatically; it waits for Read again", async () => {
    mockAi.queueResponses("library-extract", () => {
      throw new Error("provider said no");
    });
    const view = await importAll(fileOf(25));
    console.log(`VERIFIER errored request: jobs=${mockAi.batches.length} failed=${view.read?.failed}`);
    expect(mockAi.batches).toHaveLength(1);
    expect((await unread()).length).toBeGreaterThan(0);
    expect((await unread()).length).toBeLessThanOrEqual(10);
  });

  it("the valid path is unchanged: 25 new recipes give 1 job of 3 requests and no retry job; re-import sends nothing", async () => {
    await importAll(fileOf(25));
    expect(mockAi.batches).toHaveLength(1);
    expect(mockAi.batches[0].items).toHaveLength(3);
    resetCallCounters();
    await importAll(fileOf(25));
    expect(mockAi.batches).toHaveLength(1);
    expect(callCounters.ai.count() + callCounters.fetcher.count() + callCounters.nutrition.count()).toBe(0);
  });
});
