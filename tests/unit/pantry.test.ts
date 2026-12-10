import { zodTextFormat } from "openai/helpers/zod";
import { beforeEach, describe, expect, it } from "vitest";
import { AiError, mockAi, type AiImage } from "@/lib/adapters/ai";
import { callCounters, resetCallCounters } from "@/lib/adapters/counter";
import { getDb } from "@/lib/db";
import { aiCalls, apiCache, pantryItems, settings } from "@/lib/db/schema";
import { addDays, formatAmount, gramsFor, isDate, normalizeDraft } from "@/lib/pantry/amounts";
import { listForCache, PANTRY_PARSE_PURPOSE, pantryParseSchema, parsePantry } from "@/lib/pantry/parse";
import { addItems, deleteItem, getPantry, listPantry, updateItem } from "@/lib/pantry/store";
import type { ItemDraft } from "@/lib/pantry/types";
import { imageType, readPantryUpload } from "@/lib/pantry/upload";
import { addItemsBody, itemPatchBody } from "@/lib/pantry/validation";
import { shelfPhoto } from "../fixtures/photos";

const TODAY = "2026-03-10";
const SENTENCE = "3 carrots, bunch of kale, 1 lb ground turkey, cumin";
const TWENTY = [
  "3 carrots", "bunch of kale", "1 lb ground turkey", "cumin", "2 onions", "1 bag spinach", "6 eggs", "milk",
  "2 cans chickpeas", "500 g rice", "pasta", "olive oil", "salt", "4 tomatoes", "2 lemons", "butter",
  "bread", "1 head broccoli", "soy sauce", "yogurt",
].join(", ");

const photo = (seed: number): AiImage => ({ bytes: new Uint8Array(shelfPhoto(seed)), mimeType: "image/png" });
const aiCount = () => callCounters.ai.count();
const otherCalls = () =>
  Object.entries(callCounters).reduce((sum, [name, counter]) => sum + (name === "ai" ? 0 : counter.count()), 0);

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

describe("characters the database refuses", () => {
  const item = { category: "produce", kind: "tracked", qty: 1, unit: "item", grams: 100, use_by_days: 3 };

  it("are removed from an AI answer before it is checked and cached", async () => {
    // NUL, half a surrogate pair, and a whole pair that must survive.
    mockAi.setResponse(PANTRY_PARSE_PURPOSE, { items: [{ ...item, name: "ka\u0000le\ud800 \u{1F96C}" }] });
    const first = await parsePantry({ text: "kale" }, TODAY);
    expect(first.items[0].name).toBe("kale \u{1F96C}");
    expect((await parsePantry({ text: "kale" }, TODAY)).cached).toBe(true);
    expect(aiCount()).toBe(1);
  });

  it("make a name with nothing else in it invalid: one retry, then a clear error", async () => {
    mockAi.setResponse(PANTRY_PARSE_PURPOSE, { items: [{ ...item, name: "\u0000\ud800" }] });
    await expect(parsePantry({ text: "kale" }, TODAY)).rejects.toThrow(AiError);
    expect(aiCount()).toBe(2);
    expect(await (await getDb()).select().from(apiCache)).toEqual([]);
  });
});

describe("reading a typed list", () => {
  it("turns the example sentence into 4 correct items, with cumin as a staple", async () => {
    const { items, source, cached } = await parsePantry({ text: SENTENCE }, TODAY);
    expect(source).toBe("typed");
    expect(cached).toBe(false);
    expect(items).toEqual([
      { name: "carrots", category: "produce", kind: "tracked", qty: 3, unit: "item", grams: 183, status: "in", useBy: "2026-03-31" },
      { name: "kale", category: "produce", kind: "tracked", qty: 1, unit: "bunch", grams: 190, status: "in", useBy: "2026-03-15" },
      { name: "ground turkey", category: "meat_seafood", kind: "tracked", qty: 1, unit: "lb", grams: 453.6, status: "in", useBy: "2026-03-12" },
      { name: "cumin", category: "spices", kind: "staple", qty: null, unit: null, grams: 50, status: "in", useBy: "2028-03-09" },
    ]);
  });

  it("saves nothing by itself", async () => {
    await parsePantry({ text: SENTENCE }, TODAY);
    await parsePantry({ images: [photo(1)] }, TODAY);
    expect(await listPantry()).toEqual([]);
  });

  it("makes spices, oils and condiments staples even if the AI calls them tracked", async () => {
    mockAi.setResponse(PANTRY_PARSE_PURPOSE, {
      items: [
        { name: "paprika", category: "spices", kind: "tracked", qty: 2, unit: "jar", grams: 90, use_by_days: 300 },
        { name: "ketchup", category: "oils_condiments", kind: "tracked", qty: 1, unit: "bottle", grams: 500, use_by_days: 200 },
      ],
    });
    const { items } = await parsePantry({ text: "paprika, ketchup" }, TODAY);
    expect(items.map((item) => [item.kind, item.qty, item.unit])).toEqual([
      ["staple", null, null],
      ["staple", null, null],
    ]);
  });
});

describe("call budget: one call per add, none for a repeat", () => {
  it("a 20-item list makes 1 AI call and nothing else", async () => {
    const { items } = await parsePantry({ text: TWENTY }, TODAY);
    expect(items).toHaveLength(20);
    expect(aiCount()).toBe(1);
    expect(otherCalls()).toBe(0);
  });

  it("3 photos make 1 AI call; the same photos again, in any order, make 0", async () => {
    await parsePantry({ images: [photo(1), photo(2), photo(3)] }, TODAY);
    expect(aiCount()).toBe(1);
    expect(mockAi.prompts[0].images).toHaveLength(3);
    const again = await parsePantry({ images: [photo(3), photo(1), photo(2)] }, TODAY);
    expect(again.cached).toBe(true);
    expect(aiCount()).toBe(1);
    expect(otherCalls()).toBe(0);
  });

  it("re-uploading one photo makes 0 calls, and a different photo makes 1", async () => {
    await parsePantry({ images: [photo(1)] }, TODAY);
    expect((await parsePantry({ images: [photo(1)] }, TODAY)).cached).toBe(true);
    expect(aiCount()).toBe(1);
    await parsePantry({ images: [photo(2)] }, TODAY);
    expect(aiCount()).toBe(2);
  });

  it("treats case, plurals, spacing, separators and order as the same list", async () => {
    await parsePantry({ text: SENTENCE }, TODAY);
    await parsePantry({ text: "  Cumin\n1 LB Ground Turkey;  3 Carrot, bunch of  kale. " }, TODAY);
    expect(aiCount()).toBe(1);
  });

  it("keeps order when an amount stands on its own, so amounts are never swapped", async () => {
    await parsePantry({ text: "chicken, 2 lb, rice, 1 cup" }, TODAY);
    await parsePantry({ text: "chicken, 1 cup, rice, 2 lb" }, TODAY);
    expect(aiCount()).toBe(2);
    expect(listForCache("1,000 g flour, eggs")).toEqual(["1,000 g flour", "eggs"]);
    await parsePantry({ text: "fresh:\ncorn\nfrozen:\npeas" }, TODAY);
    await parsePantry({ text: "fresh:\npeas\nfrozen:\ncorn" }, TODAY);
    expect(aiCount()).toBe(4);
  });

  it("a different amount is a different input", async () => {
    await parsePantry({ text: "3 carrots" }, TODAY);
    await parsePantry({ text: "4 carrots" }, TODAY);
    expect(aiCount()).toBe(2);
  });

  it("counts use-by dates from the day of the request, even for a cached answer", async () => {
    const first = await parsePantry({ text: "3 carrots" }, TODAY);
    const later = await parsePantry({ text: "3 carrots" }, "2026-06-01");
    expect(first.items[0].useBy).toBe("2026-03-31");
    expect(later.items[0].useBy).toBe("2026-06-22");
    expect(aiCount()).toBe(1);
  });
});

describe("AI answers are validated", () => {
  it.each([
    ["not an object", "carrots"],
    ["an unknown category", { items: [{ name: "x", category: "candy", kind: "tracked", qty: 1, unit: "item", grams: 1, use_by_days: 1 }] }],
    ["negative grams", { items: [{ name: "x", category: "other", kind: "tracked", qty: 1, unit: "item", grams: -5, use_by_days: 1 }] }],
    ["no use-by estimate", { items: [{ name: "x", category: "other", kind: "tracked", qty: 1, unit: "item", grams: 5 }] }],
    ["an empty name", { items: [{ name: " ", category: "other", kind: "tracked", qty: 1, unit: "item", grams: 5, use_by_days: 1 }] }],
  ])("%s: one retry, then a readable error, and nothing cached", async (_label, answer) => {
    mockAi.setResponse(PANTRY_PARSE_PURPOSE, answer);
    await expect(parsePantry({ text: "x" }, TODAY)).rejects.toThrow(AiError);
    expect(aiCount()).toBe(2);
    expect(await (await getDb()).select().from(apiCache)).toEqual([]);
  });

  it("sends a schema that Structured Outputs supports", () => {
    const format = zodTextFormat(pantryParseSchema, "pantry-parse");
    expect(format.strict).toBe(true);
    const json = JSON.stringify(format.schema);
    expect(json).not.toMatch(/minLength|maxLength|allOf|"not"/);
    expect(json).toContain('"additionalProperties":false');
  });
});

describe("the pantry", () => {
  it("lists items by use-by date, undated ones last", async () => {
    await addItems(
      [draft("later", { useBy: "2026-04-01" }), draft("never"), draft("soon", { useBy: "2026-03-11" })],
      "manual",
    );
    expect((await listPantry()).map((item) => item.name)).toEqual(["soon", "later", "never"]);
  });

  it("stores the normalized name and where the item came from", async () => {
    await addItems([draft("Cherry  Tomatoes")], "photo");
    const [row] = await (await getDb()).select().from(pantryItems);
    expect(row.normalizedName).toBe("cherry tomato");
    expect(row.source).toBe("photo");
    expect(row.addedAt).toBeInstanceOf(Date);
  });

  it("keeps separate batches of tracked food but one entry per staple", async () => {
    const cumin = draft("cumin", { category: "spices", kind: "staple", status: "out" });
    await addItems([draft("carrots"), cumin], "typed");
    await addItems([draft("carrots"), { ...cumin, name: "Cumin", status: "in" }], "typed");
    const items = await listPantry();
    expect(items.filter((item) => item.name === "carrots")).toHaveLength(2);
    expect(items.filter((item) => item.kind === "staple").map((item) => item.status)).toEqual(["in"]);
  });

  it("edits an item, keeping grams in step with the amount", async () => {
    await addItems([draft("turkey", { unit: "lb", grams: null }), draft("carrots", { qty: 3, grams: 180 })], "manual");
    const find = async (name: string) => (await listPantry()).find((item) => item.name === name)!;
    const turkey = await find("turkey");
    expect(turkey.grams).toBe(453.6);
    await updateItem(turkey.id, { qty: 2 });
    expect((await find("turkey")).grams).toBe(907.2);

    const carrots = await find("carrots");
    await updateItem(carrots.id, { qty: 6, useBy: "2026-05-01" });
    expect(await find("carrots")).toMatchObject({ qty: 6, grams: 360, useBy: "2026-05-01" });
    // A new unit with no known weight is "unknown", not a stale or zero figure.
    await updateItem(carrots.id, { unit: "bag" });
    expect((await find("carrots")).grams).toBeNull();
    await updateItem(carrots.id, { grams: 500 });
    expect((await find("carrots")).grams).toBe(500);
  });

  it("switches between tracked and staple", async () => {
    await addItems([draft("salsa", { qty: 2, unit: "jar", grams: 700 })], "manual");
    const [salsa] = await listPantry();
    await updateItem(salsa.id, { kind: "staple", status: "low" });
    expect((await listPantry())[0]).toMatchObject({ kind: "staple", status: "low", qty: null, unit: null, grams: 700 });
    await updateItem(salsa.id, { kind: "tracked" });
    expect((await listPantry())[0]).toMatchObject({ kind: "tracked", status: "in", qty: 1, unit: "item", grams: 700 });
  });

  it("deletes an item, and says so if it is already gone", async () => {
    await addItems([draft("kale")], "manual");
    const [kale] = await listPantry();
    await deleteItem(kale.id);
    expect(await listPantry()).toEqual([]);
    await expect(deleteItem(kale.id)).rejects.toMatchObject({ status: 404 });
    await expect(updateItem(kale.id, { name: "x" })).rejects.toMatchObject({ status: 404 });
  });

  it("reports the household's units", async () => {
    expect((await getPantry()).units).toBe("us");
  });

  it("rejects bad input", () => {
    const body = (item: object) => addItemsBody.safeParse({ source: "manual", items: [item] }).success;
    expect(body(draft("ok"))).toBe(true);
    expect(body(draft(" "))).toBe(false);
    expect(body(draft("x", { qty: -1 }))).toBe(false);
    expect(body(draft("x", { useBy: "2026-02-30" }))).toBe(false);
    expect(body(draft("x", { useBy: "0000-01-01" }))).toBe(false);
    expect(body(draft("a\u0000b"))).toBe(false);
    expect(body({ ...draft("x"), id: 4 })).toBe(false);
    expect(addItemsBody.safeParse({ source: "manual", items: [] }).success).toBe(false);
    expect(itemPatchBody.safeParse({ status: "gone" }).success).toBe(false);
  });
});

describe("uploads", () => {
  const upload = (fields: [string, string | Blob][]) => {
    const form = new FormData();
    for (const [name, value] of fields) form.append(name, value);
    return readPantryUpload(new Request("http://test/api/pantry/parse", { method: "POST", body: form }));
  };
  const file = (bytes: Uint8Array | string) => new Blob([bytes as BlobPart], { type: "image/png" });

  it("reads typed text or photos", async () => {
    expect(await upload([["text", " kale "], ["today", TODAY]])).toEqual({ input: { text: "kale" }, today: TODAY });
    const { input } = await upload([["photos", file(shelfPhoto(1))], ["photos", file(shelfPhoto(2))]]);
    expect(input.images).toHaveLength(2);
    expect(input.images![0].mimeType).toBe("image/png");
  });

  it.each([
    ["nothing", []],
    ["a file that only claims to be an image", [["photos", file("<svg onload=alert(1)>")]]],
    ["too many photos", Array.from({ length: 6 }, () => ["photos", file(shelfPhoto(1))])],
    ["an oversized photo", [["photos", file(new Uint8Array(4_000_001))]]],
    ["an over-long list", [["text", "a".repeat(4001)]]],
    ["text and photos together", [["text", "kale"], ["photos", file(shelfPhoto(1))]]],
  ] as [string, [string, string | Blob][]][])("refuses %s", async (_label, fields) => {
    await expect(upload(fields)).rejects.toMatchObject({ name: "UserError" });
  });

  it("refuses a body that is not a form", async () => {
    const request = new Request("http://test/", { method: "POST", body: "{}", headers: { "Content-Type": "application/json" } });
    await expect(readPantryUpload(request)).rejects.toMatchObject({ status: 400 });
  });

  it("knows image types by their first bytes", () => {
    expect(imageType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(imageType(new Uint8Array(shelfPhoto(1)))).toBe("image/png");
    expect(imageType(new TextEncoder().encode("RIFF0000WEBPVP8 "))).toBe("image/webp");
    expect(imageType(new TextEncoder().encode("GIF89a"))).toBe("image/gif");
    expect(imageType(new TextEncoder().encode("%PDF-1.7"))).toBeNull();
  });
});

describe("amounts and dates", () => {
  it("shows amounts in the household's units", () => {
    expect(formatAmount(3, "item", "us")).toBe("× 3");
    expect(formatAmount(2, "bunch", "us")).toBe("2 bunches");
    expect(formatAmount(1, "lb", "us")).toBe("1 lb");
    expect(formatAmount(1, "lb", "metric")).toBe("454 g");
    expect(formatAmount(500, "g", "us")).toBe("1.1 lb");
    expect(formatAmount(1, "cup", "metric")).toBe("237 ml");
    expect(formatAmount(500, "ml", "us")).toBe("16.9 fl oz");
  });

  it("works out grams without ever inventing zero", () => {
    expect(gramsFor({ qty: 2, unit: "kg" })).toBe(2000);
    expect(gramsFor({ qty: 1, unit: "cup" })).toBeNull();
    expect(normalizeDraft(draft("x", { qty: null, unit: null, grams: null }))).toMatchObject({ qty: 1, unit: "item", grams: null });
  });

  it("handles calendar dates", () => {
    expect(addDays("2026-02-27", 2)).toBe("2026-03-01");
    expect(addDays("2026-03-07", 2)).toBe("2026-03-09");
    expect(isDate("2028-02-29")).toBe(true);
    expect(isDate("2026-02-29")).toBe(false);
    expect(isDate("tomorrow")).toBe(false);
  });
});
