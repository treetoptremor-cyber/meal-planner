// Phase 12f: which pantry entry a basic is on the Pantry page, and that asking and answering
// never leave the app.
import { describe, expect, it } from "vitest";
import { callCounters, resetCallCounters } from "@/lib/adapters/counter";
import { getDb } from "@/lib/db";
import { pantryItems, plans, prepBatches, settings, shoppingItems } from "@/lib/db/schema";
import { BASICS } from "@/lib/pantry/basics";
import { basicEntries, basicOf } from "@/lib/pantry/basics-match";
import { getBasics, saveBasics } from "@/lib/pantry/basics-store";
import { listPantry } from "@/lib/pantry/store";
import type { PantryItem } from "@/lib/pantry/types";
import { setChecked } from "@/lib/plan/checkoff";
import { shoppingList, type Need } from "@/lib/plan/shopping";
import { getPlanState } from "@/lib/plan/store";
import { getPrepState, planBatch } from "@/lib/prep/store";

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

const need = (name: string, grams = 5): Need => ({ name, qty: grams, unit: "g", grams, date: "2026-12-15" });
const staple = (name: string, status: PantryItem["status"] = "in") => item(name, { status });
const everyBasic = BASICS.map((basic) => staple(basic.name));
const listed = (needs: Need[], pantry: PantryItem[]) => shoppingList(needs, pantry).map((line) => line.name);

describe("a basic's everyday names on the shopping list", () => {
  it.each([
    ["salt", "fine sea salt"],
    ["salt", "kosher salt"],
    ["black pepper", "freshly cracked black pepper"],
    ["chili flakes", "crushed red pepper flakes, to taste"],
    ["vegetable oil", "neutral-flavored oil"],
    ["vegetable oil", "oil"],
    ["vegetable oil", "sunflower oil"],
    ["vegetable oil", "high-oleic sunflower oil"],
    ["vegetable oil", "grapeseed oil"],
    ["vegetable oil", "grape seed oil"],
    ["vinegar", "distilled vinegar"],
    ["soy sauce", "reduced-sodium soy sauce"],
    ["honey", "runny honey"],
  ])("%s at home covers %s, both ways round", (basic, wording) => {
    expect(basicOf(wording)).toBe(basic);
    expect(listed([need(wording)], [staple(basic)])).toEqual([]);
    expect(listed([need(basic)], [staple(wording)])).toEqual([]);
  });

  it.each([
    "smoked paprika",
    "red wine vinegar",
    "rice vinegar",
    "apple cider vinegar",
    "tamari",
    "gluten-free soy sauce",
    "dark soy sauce",
    "fish sauce",
    "sesame oil",
    "peanut oil",
    "corn oil",
    "sunflower seeds",
    "chili oil",
    "chili powder",
    "garlic salt",
    "white pepper",
    "cumin seeds",
    "cinnamon stick",
    "dijon mustard",
    "hot honey",
    "red pepper",
  ])("no basic stands in for %s", (food) => {
    expect(basicOf(food)).toBeNull();
    expect(listed([need(food)], everyBasic)).toHaveLength(1);
  });

  it("a different food at home stands in for nothing", () => {
    expect(listed([need("sesame oil")], [staple("olive oil")])).toEqual(["sesame oil"]);
    expect(listed([need("white vinegar")], [staple("rice vinegar")])).toEqual(["white vinegar"]);
    expect(listed([need("fish sauce")], [staple("soy sauce")])).toEqual(["fish sauce"]);
    expect(listed([need("olive oil")], [staple("vegetable oil")])).toEqual(["olive oil"]);
  });

  it("is restocked once, under the name at home, when it is low or out", () => {
    expect(shoppingList([need("fine sea salt")], [staple("salt", "out")])).toMatchObject([{ name: "salt", qty: null }]);
    expect(listed([need("salt"), need("fine sea salt")], [staple("sea salt flakes", "low")])).toEqual(["sea salt flakes"]);
  });

  it("is covered when any of its names is in", () => {
    expect(listed([need("flaky sea salt")], [staple("salt", "out"), staple("fine sea salt")])).toEqual([]);
    expect(listed([], [staple("salt", "out"), staple("fine sea salt")])).toEqual([]);
  });

  it("counts a measured amount once across its names", () => {
    const jar = item("honey", { kind: "tracked", category: "oils_condiments", qty: 340, unit: "g", grams: 340 });
    expect(shoppingList([need("honey", 200), need("runny honey", 200)], [jar])).toMatchObject([{ grams: 60 }]);
    expect(listed([need("runny honey", 100)], [jar])).toEqual([]);
  });

  it("leaves a list alone when the pantry holds none of the names", () => {
    expect(listed([need("chili flakes"), need("red pepper flakes")], [staple("salt")])).toEqual([
      "chili flakes",
      "red pepper flakes",
    ]);
  });
});

describe("with a saved week", () => {
  const WEEK = "2026-12-14";

  async function pickleBatch() {
    const db = await getDb();
    for (const table of [shoppingItems, prepBatches, plans, pantryItems, settings]) await db.delete(table);
    const pickle = (await getPrepState(WEEK)).templates.find((entry) => entry.name === "Pickled red onion")!;
    await planBatch(WEEK, pickle.id, 1, WEEK);
  }

  it("a batch shopped for before the week is planned knows the names too", async () => {
    await pickleBatch();
    const bare = (await getPlanState(WEEK)).shopping.map((line) => line.name);
    expect(bare).toContain("white vinegar");
    await saveBasics(["vinegar", "salt"]);
    const names = (await getPlanState(WEEK)).shopping.map((line) => line.name);
    expect(names).not.toContain("white vinegar");
    expect(names).not.toContain("salt");
    expect(names).toContain("red onion");
  });

  it("ticking a line under one name covers the others, and unticking brings it back", async () => {
    await pickleBatch();
    const state = await getPlanState(WEEK);
    const line = state.shopping.find((entry) => entry.name === "white vinegar")!;
    const ticked = (await setChecked(line.id, true, WEEK))!;
    expect((await listPantry()).map((entry) => entry.name)).toEqual(["white vinegar"]);
    expect(basicEntries(["vinegar"], await listPantry())[0]?.name).toBe("white vinegar");
    expect(ticked.shopping.filter((entry) => !entry.checked).map((entry) => entry.name)).not.toContain("white vinegar");
    const back = (await setChecked(line.id, false, WEEK))!;
    expect(await listPantry()).toEqual([]);
    expect(back.shopping.filter((entry) => !entry.checked).map((entry) => entry.name)).toContain("white vinegar");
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
