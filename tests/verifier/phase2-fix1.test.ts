// Verifier (phase 2, fix round 1): characters the database refuses, from every direction.
// Written independently of the builder's tests.
import { beforeEach, describe, expect, it } from "vitest";
import { AiError, getAi, mockAi } from "@/lib/adapters/ai";
import { callCounters, resetCallCounters } from "@/lib/adapters/counter";
import { getCache } from "@/lib/cache";
import { getDb } from "@/lib/db";
import { aiCalls, apiCache, pantryItems } from "@/lib/db/schema";
import { PANTRY_PARSE_PURPOSE, parsePantry } from "@/lib/pantry/parse";
import { listPantry } from "@/lib/pantry/store";
import { readPantryUpload } from "@/lib/pantry/upload";
import { storable } from "@/lib/storable";
import { z } from "zod";

const TODAY = "2026-12-10";
const ai = () => callCounters.ai.count();
const item = { category: "produce", kind: "tracked", qty: 1, unit: "item", grams: 100, use_by_days: 3 };
const rows = async () => (await getDb()).select().from(apiCache);

beforeEach(async () => {
  mockAi.reset();
  resetCallCounters();
  const db = await getDb();
  for (const table of [pantryItems, apiCache, aiCalls]) await db.delete(table);
});

describe("storable", () => {
  it("removes NUL, other C0/C1 controls and lone surrogates, keeps tabs, newlines and emoji", () => {
    const input = { "k\u0000ey": ["a\u0000b", "\u0007c\u007f\u0085", "\t\n\r ok \u{1F955}", "\udc00x\ud800"], n: 3, b: true, z: null };
    expect(storable(input)).toEqual({ key: ["ab", "c", "\t\n\r ok \u{1F955}", "x"], n: 3, b: true, z: null });
  });
});

describe("AI answers with unstorable characters", () => {
  it.each([
    ["NUL inside", "ka\u0000le", "kale"],
    ["lone high surrogate", "sp\ud800inach", "spinach"],
    ["lone low surrogate", "\udfffleek", "leek"],
    ["DEL and C1", "chi\u007fves\u0085", "chives"],
  ])("%s: clean, cached, and a repeat is free", async (_label, raw, clean) => {
    mockAi.setResponse(PANTRY_PARSE_PURPOSE, { items: [{ ...item, name: raw }] });
    const first = await parsePantry({ text: "x" }, TODAY);
    expect(first.items.map((i) => i.name)).toEqual([clean]);
    expect(ai()).toBe(1);
    expect(JSON.stringify(await rows())).not.toMatch(/\\u0000|\\ud[89a-f]/i);
    const again = await parsePantry({ text: "x" }, TODAY);
    expect(again.cached).toBe(true);
    expect(again.items).toEqual(first.items);
    expect(ai()).toBe(1);
  });

  it("NUL in every string field of every item: no database error", async () => {
    mockAi.setResponse(PANTRY_PARSE_PURPOSE, {
      items: [
        { ...item, name: "\u0000carrot\u0000", unit: "it\u0000em", category: "pro\u0000duce" },
        { ...item, name: "kale" },
      ],
    });
    const outcome = await parsePantry({ text: "x" }, TODAY).then(
      (r) => r.items.map((i) => [i.name, i.unit, i.category]),
      (e: unknown) => e,
    );
    if (Array.isArray(outcome)) expect(JSON.stringify(outcome)).not.toContain("\\u0000");
    else expect(outcome).toBeInstanceOf(AiError);
  });

  it("a name that is only unstorable characters: one retry, then AiError, nothing cached or saved", async () => {
    mockAi.setResponse(PANTRY_PARSE_PURPOSE, { items: [{ ...item, name: "\u0000\u0000" }] });
    await expect(parsePantry({ text: "x" }, TODAY)).rejects.toBeInstanceOf(AiError);
    expect(ai()).toBe(2);
    expect(await rows()).toEqual([]);
    expect(await listPantry()).toEqual([]);
    const log = await (await getDb()).select().from(aiCalls);
    expect(log.map((r) => r.success)).toEqual([false, false]);
  });

  it("generic adapter: a NUL-bearing answer for any purpose is cleaned before the schema and cache", async () => {
    mockAi.setResponse("verifier-any", { text: "a\u0000b" });
    const out = await getAi().generate({
      purpose: "verifier-any",
      promptVersion: "v1",
      instructions: "verifier",
      input: "hello",
      schema: z.object({ text: z.string() }),
    });
    expect(out).toEqual({ text: "ab" });
    expect(ai()).toBe(1);
  });
});

describe("unstorable characters in user input", () => {
  it("typed text with NUL reaches a clean result or a readable error, never a database error", async () => {
    const form = new FormData();
    form.set("today", TODAY);
    form.set("text", "kale\u0000, 3 carrots");
    const outcome = await readPantryUpload(new Request("http://localhost/api/pantry/parse", { method: "POST", body: form }))
      .then(({ input, today }) => parsePantry(input, today))
      .then(
        (r) => r.items.map((i) => i.name),
        (e: unknown) => e,
      );
    expect(Array.isArray(outcome), String(outcome)).toBe(true);
    expect(JSON.stringify(outcome)).not.toContain("\\u0000");
    expect(outcome).toContain("carrots");
  });

  it("the cache layer stores a fetched page with NUL and serves it again identically", async () => {
    const cache = getCache();
    const base = { service: "fetcher" as const, purpose: "verifier-page", model: "none", promptVersion: "1", ttlMs: 60_000 };
    let loads = 0;
    const load = async () => (loads++, { html: "<p>a\u0000b\ud800</p>" });
    const a = await cache.fetch({ ...base, input: "https://example.test/x", load });
    const b = await cache.fetch({ ...base, input: "https://example.test/x", load });
    expect(a).toEqual({ value: { html: "<p>ab</p>" }, cached: false });
    expect(b).toEqual({ value: { html: "<p>ab</p>" }, cached: true });
    expect(loads).toBe(1);
  });
});
