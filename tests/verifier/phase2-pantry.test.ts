// Verifier (phase 2): pantry parsing, call budgets, adversarial AI answers, uploads,
// storage, sorting, editing and deleting. Written independently of the builder's tests.
import { beforeEach, describe, expect, it } from "vitest";
import { AiError, mockAi, type AiImage } from "@/lib/adapters/ai";
import { callCounters, resetCallCounters } from "@/lib/adapters/counter";
import { getDb } from "@/lib/db";
import { aiCalls, apiCache, pantryItems, settings } from "@/lib/db/schema";
import { PANTRY_PARSE_PURPOSE, parsePantry } from "@/lib/pantry/parse";
import { addItems, deleteItem, listPantry, updateItem } from "@/lib/pantry/store";
import type { ItemDraft } from "@/lib/pantry/types";
import { readPantryUpload } from "@/lib/pantry/upload";
import { addItemsBody } from "@/lib/pantry/validation";
import { shelfPhoto } from "../fixtures/photos";

const TODAY = "2026-12-09";
const ai = () => callCounters.ai.count();
const others = () =>
  Object.entries(callCounters).reduce((sum, [name, counter]) => sum + (name === "ai" ? 0 : counter.count()), 0);
const png = (seed: number): AiImage => ({ bytes: new Uint8Array(shelfPhoto(seed)), mimeType: "image/png" });

function uploadRequest(fill: (form: FormData) => void): Request {
  const form = new FormData();
  form.set("today", TODAY);
  fill(form);
  return new Request("http://localhost/api/pantry/parse", { method: "POST", body: form });
}
const photoFile = (bytes: Uint8Array | Buffer, name = "p.jpg", type = "image/jpeg") =>
  new File([new Uint8Array(bytes)], name, { type });

const draft = (name: string, patch: Partial<ItemDraft> = {}): ItemDraft => ({
  name,
  category: "produce",
  kind: "tracked",
  qty: 1,
  unit: "item",
  grams: 100,
  status: "in",
  useBy: null,
  ...patch,
});

beforeEach(async () => {
  resetCallCounters();
  mockAi.reset();
  const db = await getDb();
  for (const table of [pantryItems, apiCache, aiCalls, settings]) await db.delete(table);
});

describe("Done when: the example sentence", () => {
  it("gives 4 correct items, cumin a staple, in one AI call", async () => {
    const { items } = await parsePantry({ text: "3 carrots, bunch of kale, 1 lb ground turkey, cumin" }, TODAY);
    expect(ai()).toBe(1);
    expect(items.map((i) => [i.name, i.category, i.kind, i.qty, i.unit])).toEqual([
      ["carrots", "produce", "tracked", 3, "item"],
      ["kale", "produce", "tracked", 1, "bunch"],
      ["ground turkey", "meat_seafood", "tracked", 1, "lb"],
      ["cumin", "spices", "staple", null, null],
    ]);
    for (const item of items) {
      expect(item.grams).toBeGreaterThan(0);
      expect(item.useBy).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(item.useBy! >= TODAY).toBe(true);
    }
    // 1 lb is a weight, so the grams are exact.
    expect(items[2].grams).toBeCloseTo(453.6, 1);
  });

  it("goes through the real upload reader too", async () => {
    const { input, today } = await readPantryUpload(
      uploadRequest((f) => f.set("text", "3 carrots, bunch of kale, 1 lb ground turkey, cumin")),
    );
    const result = await parsePantry(input, today);
    expect(result.items).toHaveLength(4);
    expect(result.items.find((i) => i.name === "cumin")?.kind).toBe("staple");
  });
});

describe("Done when: call budgets", () => {
  const twenty = Array.from({ length: 20 }, (_, n) => `${n + 1} ${["apples", "lemons", "onions", "tomatoes"][n % 4]} batch${n}`).join(", ");

  it("a 20-item typed list makes exactly 1 AI call and no other external call", async () => {
    const { items } = await parsePantry({ text: twenty }, TODAY);
    expect(items).toHaveLength(20);
    expect(ai()).toBe(1);
    expect(others()).toBe(0);
    expect(mockAi.prompts).toHaveLength(1);
  });

  it("the same 20-item list again (reordered, recased) makes 0 calls", async () => {
    await parsePantry({ text: twenty }, TODAY);
    resetCallCounters();
    const reordered = twenty.split(", ").reverse().join(",\n").toUpperCase();
    const again = await parsePantry({ text: reordered }, TODAY);
    expect(again.cached).toBe(true);
    expect(ai()).toBe(0);
    expect(others()).toBe(0);
  });

  it("3 photos together make 1 AI call carrying all 3 images", async () => {
    const result = await parsePantry({ images: [png(1), png(2), png(3)] }, TODAY);
    expect(result.source).toBe("photo");
    expect(ai()).toBe(1);
    expect(others()).toBe(0);
    expect(mockAi.prompts[0].images).toHaveLength(3);
  });

  it("re-uploading the same photo through the upload reader makes 0 calls", async () => {
    const bytes = shelfPhoto(7);
    const first = await readPantryUpload(uploadRequest((f) => f.append("photos", photoFile(bytes, "a.png", "image/png"))));
    await parsePantry(first.input, first.today);
    expect(ai()).toBe(1);
    resetCallCounters();
    // Different file name and claimed type: only the bytes count.
    const second = await readPantryUpload(uploadRequest((f) => f.append("photos", photoFile(bytes, "other.jpg"))));
    const again = await parsePantry(second.input, second.today);
    expect(again.cached).toBe(true);
    expect(ai()).toBe(0);
    expect(others()).toBe(0);
  });

  it("a cached answer is logged in ai_calls with cached=true", async () => {
    await parsePantry({ images: [png(4)] }, TODAY);
    await parsePantry({ images: [png(4)] }, TODAY);
    const rows = await (await getDb()).select().from(aiCalls);
    expect(rows.map((r) => [r.purpose, r.cached])).toEqual([
      [PANTRY_PARSE_PURPOSE, false],
      [PANTRY_PARSE_PURPOSE, true],
    ]);
  });

  it("5 identical concurrent reads make 1 call", async () => {
    await Promise.all(Array.from({ length: 5 }, () => parsePantry({ text: "2 onions, kale" }, TODAY)));
    expect(ai()).toBe(1);
  });

  it("different amounts are different inputs (no wrong cache hit)", async () => {
    const a = await parsePantry({ text: "2 lb chicken thighs, 1 lb ground turkey" }, TODAY);
    const b = await parsePantry({ text: "1 lb chicken thighs, 2 lb ground turkey" }, TODAY);
    expect(ai()).toBe(2);
    expect(b.cached).toBe(false);
    expect(a.items.map((i) => i.qty)).toEqual([2, 1]);
    expect(b.items.map((i) => i.qty)).toEqual([1, 2]);
  });
});

describe("adversarial and invalid AI answers (invariant 4)", () => {
  const good = { name: "kale", category: "produce", kind: "tracked", qty: 1, unit: "bunch", grams: 190, use_by_days: 5 };

  it.each([
    ["null", null],
    ["a string", "kale"],
    ["missing grams", { items: [{ ...good, grams: undefined }] }],
    ["negative grams", { items: [{ ...good, grams: -5 }] }],
    ["zero grams", { items: [{ ...good, grams: 0 }] }],
    ["unknown category", { items: [{ ...good, category: "weapons" }] }],
    ["fractional days", { items: [{ ...good, use_by_days: 2.5 }] }],
    ["empty name", { items: [{ ...good, name: "   " }] }],
    ["unknown unit", { items: [{ ...good, unit: "handful" }] }],
  ])("%s: one retry, then a clear AiError; nothing cached or saved", async (_label, answer) => {
    mockAi.setResponse(PANTRY_PARSE_PURPOSE, answer);
    await expect(parsePantry({ text: "kale" }, TODAY)).rejects.toThrow(AiError);
    await expect(parsePantry({ text: "kale" }, TODAY)).rejects.toThrow(/try again/i);
    expect(ai()).toBe(4); // 2 per attempt: the call plus one retry
    expect(await (await getDb()).select().from(apiCache)).toEqual([]);
    expect(await listPantry()).toEqual([]);
  });

  it("an invalid answer followed by a valid one succeeds on the retry", async () => {
    mockAi.queueResponses(PANTRY_PARSE_PURPOSE, { items: "nope" }, { items: [good] });
    const { items } = await parsePantry({ text: "kale" }, TODAY);
    expect(items.map((i) => i.name)).toEqual(["kale"]);
    expect(ai()).toBe(2);
  });

  it("a thrown transport error becomes a readable AiError", async () => {
    mockAi.setResponse(PANTRY_PARSE_PURPOSE, () => {
      throw new Error("ECONNRESET");
    });
    await expect(parsePantry({ text: "kale" }, TODAY)).rejects.toThrow(/could not be reached/);
  });

  it("cleans hostile names and enforces staples in code", async () => {
    mockAi.setResponse(PANTRY_PARSE_PURPOSE, {
      items: [
        { ...good, name: `kale\u0007\u001b<script>alert(1)</script>${"x".repeat(500)}` },
        { ...good, name: "ground cumin", category: "spices", kind: "tracked", qty: 3, unit: "jar" },
        { ...good, name: "fish sauce", category: "oils_condiments", kind: "tracked", qty: 1, unit: "bottle" },
        { ...good, name: "chicken", category: "meat_seafood", qty: 1, unit: "lb", grams: 99999 },
      ],
    });
    const { items } = await parsePantry({ text: "anything" }, TODAY);
    expect(items[0].name).not.toMatch(/\p{Cc}/u);
    expect(items[0].name.length).toBeLessThanOrEqual(60);
    expect(items[1]).toMatchObject({ kind: "staple", qty: null, unit: null });
    expect(items[2]).toMatchObject({ kind: "staple" });
    // A weight unit decides the grams, whatever the AI says.
    expect(items[3].grams).toBeCloseTo(453.6, 1);
    // A hostile name can still be saved (React escapes it on screen) and does not break the API schema.
    expect(addItemsBody.safeParse({ source: "typed", items }).success).toBe(true);
  });

  it("an answer with a NUL character gives a clean result or an AiError, never a database error", async () => {
    mockAi.setResponse(PANTRY_PARSE_PURPOSE, { items: [{ ...good, name: "ka\u0000le" }] });
    const outcome = await parsePantry({ text: "kale" }, TODAY).then(
      (result) => result.items.map((i) => i.name),
      (error: unknown) => error,
    );
    if (Array.isArray(outcome)) expect(outcome[0]).not.toContain("\u0000");
    else expect(outcome).toBeInstanceOf(AiError);
  });

  it("more than 200 items from the AI is refused, not truncated silently", async () => {
    mockAi.setResponse(PANTRY_PARSE_PURPOSE, { items: Array.from({ length: 201 }, () => good) });
    await expect(parsePantry({ text: "everything" }, TODAY)).rejects.toThrow(AiError);
  });
});

describe("uploads", () => {
  it.each([
    ["text and photos together", (f: FormData) => (f.set("text", "kale"), f.append("photos", photoFile(shelfPhoto(1))))],
    ["nothing", () => undefined],
    ["6 photos", (f: FormData) => [1, 2, 3, 4, 5, 6].forEach((s) => f.append("photos", photoFile(shelfPhoto(s))))],
    ["an HTML file named .jpg", (f: FormData) => f.append("photos", photoFile(Buffer.from("<html><script>x</script></html>")))],
    ["a PDF claiming image/png", (f: FormData) => f.append("photos", photoFile(Buffer.from("%PDF-1.7 ..."), "a.png", "image/png"))],
    ["text over 4000 characters", (f: FormData) => f.set("text", "kale, ".repeat(700))],
    ["photos over 4 MB", (f: FormData) => f.append("photos", photoFile(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(4_100_000)])))],
  ])("refuses %s with a readable error and no AI call", async (_label, fill) => {
    await expect(readPantryUpload(uploadRequest(fill))).rejects.toThrow(/./);
    expect(ai()).toBe(0);
  });

  it("refuses an oversized body by its content-length before reading it", async () => {
    const request = new Request("http://localhost/api/pantry/parse", {
      method: "POST",
      headers: { "content-length": "9000000", "content-type": "multipart/form-data; boundary=x" },
      body: "--x--",
    });
    await expect(readPantryUpload(request)).rejects.toMatchObject({ status: 413 });
  });
});

describe("the stored pantry", () => {
  it("sorts by use-by date, earliest first, undated last", async () => {
    await addItems(
      [
        draft("late", { useBy: "2027-05-01" }),
        draft("none"),
        draft("early", { useBy: "2026-12-10", category: "dairy_eggs" }),
        draft("middle", { useBy: "2027-01-15", category: "meat_seafood" }),
      ],
      "manual",
    );
    expect((await listPantry()).map((i) => i.name)).toEqual(["early", "middle", "late", "none"]);
  });

  it("parsing alone saves nothing; saving the reviewed items stores exactly them", async () => {
    const { items, source } = await parsePantry({ text: "3 carrots, bunch of kale, 1 lb ground turkey, cumin" }, TODAY);
    expect(await listPantry()).toEqual([]);
    const edited = items.filter((i) => i.name !== "kale").map((i) => (i.name === "carrots" ? { ...i, name: "rainbow carrots" } : i));
    await addItems(edited, source);
    const saved = await listPantry();
    expect(saved.map((i) => i.name).sort()).toEqual(["cumin", "ground turkey", "rainbow carrots"]);
    expect(new Set(saved.map((i) => i.source))).toEqual(new Set(["typed"]));
  });

  it("edits and deletes items; a missing id is a 404", async () => {
    await addItems([draft("milk", { category: "dairy_eggs", qty: 1, unit: "l", grams: 1030 })], "manual");
    const [milk] = await listPantry();
    await updateItem(milk.id, { name: "oat milk", qty: 2, useBy: "2026-12-20" });
    const [edited] = await listPantry();
    expect(edited).toMatchObject({ id: milk.id, name: "oat milk", qty: 2, unit: "l", useBy: "2026-12-20" });
    expect(edited.grams).toBeGreaterThan(1030);
    await deleteItem(milk.id);
    expect(await listPantry()).toEqual([]);
    await expect(deleteItem(milk.id)).rejects.toMatchObject({ status: 404 });
    await expect(updateItem(milk.id, { name: "x" })).rejects.toMatchObject({ status: 404 });
  });

  it("staples are in/low/out and keep one entry", async () => {
    await addItems([draft("cumin", { category: "spices", kind: "staple", qty: null, unit: null })], "typed");
    await addItems([draft("Cumin", { category: "spices", kind: "staple", qty: null, unit: null, status: "low" })], "photo");
    const items = await listPantry();
    expect(items).toHaveLength(1);
    expect(items[0].status).toBe("low");
    await updateItem(items[0].id, { status: "out" });
    expect((await listPantry())[0].status).toBe("out");
  });

  it("the client cannot claim the shopping source or send unknown fields", () => {
    const item = draft("kale");
    expect(addItemsBody.safeParse({ source: "shopping", items: [item] }).success).toBe(false);
    expect(addItemsBody.safeParse({ source: "typed", items: [{ ...item, id: 5 }] }).success).toBe(false);
  });
});

describe("invariant 6: no instructions or prompts are stored", () => {
  it("the cache holds only the parsed items", async () => {
    await parsePantry({ text: "3 carrots, cumin" }, TODAY);
    const rows = await (await getDb()).select().from(apiCache);
    expect(rows).toHaveLength(1);
    const json = JSON.stringify(rows[0].response);
    expect(Object.keys((rows[0].response as { v: object }).v)).toEqual(["items"]);
    expect(json).not.toMatch(/You turn a household|instructions/i);
  });
});
