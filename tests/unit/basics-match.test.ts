// Phase 12f: which pantry entry a basic is on the Pantry page, and that asking and answering
// never leave the app.
import { describe, expect, it } from "vitest";
import { callCounters, resetCallCounters } from "@/lib/adapters/counter";
import { basicEntries } from "@/lib/pantry/basics-match";
import { getBasics, saveBasics } from "@/lib/pantry/basics-store";
import type { PantryItem } from "@/lib/pantry/types";

let nextId = 0;
const item = (name: string, patch: Partial<PantryItem> = {}): PantryItem => ({
  id: ++nextId,
  name,
  category: "spices",
  kind: "staple",
  qty: null,
  unit: null,
  grams: null,
  status: "in",
  useBy: null,
  source: "manual",
  addedAt: "2026-12-22T00:00:00.000Z",
  ...patch,
});

const shown = (name: string, items: PantryItem[]) => basicEntries([name], items)[0];

describe("the pantry entry behind a basic", () => {
  it("is matched the way the shopping list matches names", () => {
    expect(shown("salt", [item("Kosher salt")])?.name).toBe("Kosher salt");
    expect(shown("olive oil", [item("extra virgin olive oil")])?.name).toBe("extra virgin olive oil");
    expect(shown("cumin", [item("ground cumin")])?.name).toBe("ground cumin");
    expect(shown("salt", [item("saffron")])).toBeNull();
    expect(shown("olive oil", [item("vegetable oil")])).toBeNull();
    expect(shown("salt", [])).toBeNull();
  });

  it("is the best stocked staple, and the plain name between equals", () => {
    expect(shown("salt", [item("salt", { status: "out" }), item("sea salt")])?.name).toBe("sea salt");
    expect(shown("salt", [item("sea salt", { status: "low" }), item("salt", { status: "low" })])?.name).toBe("salt");
  });

  it("is a staple before a measured amount, which counts when it is all there is", () => {
    const jar = item("honey", { kind: "tracked", qty: 1, unit: "jar", grams: 340 });
    expect(shown("honey", [jar, item("honey", { status: "low" })])?.kind).toBe("staple");
    expect(shown("honey", [jar])).toBe(jar);
  });

  it("is never food made by batch prep", () => {
    const madeFrom = { batchId: 1, kind: "dressing", recipeName: "Mustard", inputs: [] } as unknown as PantryItem["madeFrom"];
    expect(shown("mustard", [item("mustard", { kind: "tracked", madeFrom })])).toBeNull();
  });
});

describe("the basics question", () => {
  it("makes no external call, asked or answered", async () => {
    resetCallCounters();
    await getBasics();
    await saveBasics(["salt", "honey"]);
    await saveBasics([]);
    for (const [name, counter] of Object.entries(callCounters)) expect(counter.count(), name).toBe(0);
  });
});
