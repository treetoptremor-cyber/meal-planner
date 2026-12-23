import { describe, expect, it } from "vitest";
import { measure, takeMeasure } from "@/components/prep/Measures";
import { shoppingList, type Stocked, type Need, allocate } from "@/lib/plan/shopping";
import { cupWeight } from "@/lib/prep/measure";
import { makeBody } from "@/lib/prep/validation";

const need = (grams: number, date = "2026-12-17", name = "cooked farro"): Need =>
  ({ name, date, grams, qty: grams, unit: "g" });
const stock = (grams: number, name = "farro"): Stocked =>
  ({ ...need(grams, undefined, name), category: "grains_pasta", kind: "tracked", status: "in" });
const lot = (grams: number, useBy: string, readyOn = "2026-12-15"): Stocked => ({
  ...stock(grams, "cooked farro"), useBy,
  madeFrom: { mainInput: "farro", recipeName: "Farro", kind: "grain", stockKind: null, ratio: 2.5, yieldGrams: 500, readyOn },
});

describe("shopping arithmetic and its explanation", () => {
  it("explains the original meal demand and the exact dry shortfall", () => {
    expect(shoppingList([need(480)], [stock(160)])).toMatchObject([{
      name: "farro", qty: 40, unit: "g",
      dryWeight: { cooked: 480, ratio: 2.4, prepared: 0, short: 40, onHand: 160 },
    }]);
    expect(shoppingList([need(480)], [stock(200)])).toEqual([]);
  });

  it("uses measured 500 / 200 for a partly eaten batch and the table for hand-entered stock", () => {
    expect(shoppingList([need(500)], [lot(150, "2026-12-18"), stock(100)])).toMatchObject([{
      qty: 40, dryWeight: { measuredYield: 500, cooked: 500, ratio: 2.5, prepared: 150, short: 40 },
    }]);
    expect(shoppingList([need(500)], [stock(150, "cooked farro"), stock(100)])).toMatchObject([{
      qty: 50, dryWeight: { measuredYield: null, ratio: 2.4, prepared: 150 },
    }]);
  });

  it("orders lots by use-by, respects readiness and never counts a gram twice", () => {
    const early = lot(150, "2026-12-17");
    const later = lot(150, "2026-12-19");
    const future = lot(500, "2027-01-10", "2027-01-07");
    const meals = [need(380, "2026-12-18"), need(120)];
    const stock = [later, future, early];
    const used = allocate(meals, [], stock, []);
    expect(used.uses.map(({ lot }) => lot)).toEqual([early, later]);
    expect(shoppingList(meals, stock)).toMatchObject([{ qty: 95, dryWeight: { prepared: 270 } }]);
    expect(shoppingList([need(480)], [future, { ...early, useBy: "2026-12-16" }])).toMatchObject([{ qty: 200, dryWeight: { ratio: 2.4 } }]);
    expect(shoppingList([need(480)], [future], { needs: [need(200, undefined, "farro")], coming: [] })).toMatchObject([{ qty: 400 }]);
  });

  it("keeps separate shortfalls when only the later meal can use a measured lot", () => {
    const meals = [need(480), need(500, "2026-12-18")];
    const batch = lot(150, "2026-12-20", "2026-12-18");
    const expired = { ...stock(1, "cooked farro"), unit: "bag" as const, grams: null, useBy: "2026-12-16" };
    const [row] = shoppingList(meals, [batch, expired, stock(160)]);
    expect(row).toMatchObject({ qty: 180, dryWeight: { cooked: 980, prepared: 150, short: 180, steps: [
      { cooked: 480, ratio: 2.4, measuredYield: null },
      { cooked: 350, ratio: 2.5, measuredYield: 500 },
    ] } });
  });

  it("never meets a dry batch input from either kind of cooked stock", () => {
    expect(shoppingList([], [stock(1000, "cooked farro"), lot(500, "2026-12-21")],
      { needs: [need(180, undefined, "farro")], coming: [] })).toMatchObject([{ qty: 180 }]);
  });

  it("separates canned beans from a dry batch input, including when a meal wants the same beans", () => {
    const can = { ...stock(400, "canned chickpeas"), qty: 1, unit: "can" as const };
    const batch = { needs: [need(200, undefined, "chickpeas")], coming: [] };
    expect(shoppingList([], [can], batch)).toMatchObject([{ name: "chickpeas", qty: 200, unit: "g" }]);
    expect(shoppingList([need(250, undefined, "cooked chickpeas")], [can, stock(100, "chickpeas")], batch))
      .toMatchObject([{ name: "chickpeas", qty: 100, unit: "g" }]);
  });

  it("never borrows an ineligible lot's kind to infer a ratio for an unknown grain", () => {
    const farro = lot(100, "2026-12-16");
    const freekeh = { ...farro, name: "cooked freekeh",
      madeFrom: { ...farro.madeFrom!, recipeName: "Freekeh", mainInput: "freekeh" } };
    for (const item of [freekeh, { ...freekeh, useBy: null, from: "2026-12-18" }]) {
      const [row] = shoppingList([need(480, undefined, "cooked freekeh")], [item]);
      expect(row).toMatchObject({ name: "cooked freekeh", qty: 480, unit: "g", uncertain: true });
      expect(row.dryWeight).toBeUndefined();
    }
  });

  it("preserves cups when the weight or ratio is unknown", () => {
    for (const name of ["cooked farro", "cooked mystery grain"]) {
      const unknown = { name, grams: null, qty: 1.5, unit: "cup" as const };
      expect(shoppingList([unknown], [stock(100)])).toMatchObject([{ name, qty: 1.5, unit: "cup", grams: null, uncertain: true }]);
    }
    expect(shoppingList([need(300, undefined, "cooked mystery grain")], [])).toMatchObject([
      { name: "cooked mystery grain", qty: 300, unit: "g", uncertain: true },
    ]);
  });
});

describe("independent pantry and yield units", () => {
  it("keeps prepared and dry weights separate", () => {
    expect(["farro", "brown rice", "green lentils", "cabbage"].map((name) => cupWeight(name, false))).toEqual([180, 190, 190, 90]);
    expect(["pearled farro", "brown rice", "green lentils", "cabbage"].map((name) => cupWeight(name, true))).toEqual([190, 195, 198, null]);
    expect(cupWeight("freekeh", false)).toBeNull();
  });
  it("reads the original edit and preserves precision through a unit change", () => {
    const edit = { unit: "cup" as const, text: "1,5" };
    expect(measure("g", 0, edit, "oz", 1, 180)).toMatchObject({ qty: 270, weight: 270 });
    expect(measure("lb", 0, { text: "8", unit: "oz" }, "cup", 453.59237, 190).qty).toBeCloseTo(0.5, 5);
    expect(measure("g", 10, undefined, "cup", 1, null).warning).toMatch(/grams or ounces/);
    expect(measure("g", 10, { text: "-2", unit: "cup" }, "cup", 1, 190).qty).toBeNull();
  });
  it("submits the displayed cooked grams even for a pantry entry stored in dry cups", () => {
    const info = { each: 180, cooked: false, rawCup: 180, cookedCup: 190, measuredCup: 180 };
    for (const edit of [undefined, { unit: "cup" as const, text: "1" }]) {
      const result = takeMeasure("cup", 1, edit, "cup", info, true);
      expect(result.weight).toBe(190);
      expect(result.qty! * info.each).toBeCloseTo(190, 8);
      expect(takeMeasure("cup", 1, edit, "cup", info, false).qty).toBe(1);
    }
  });

  it("bounds the converted yield", () => {
    for (const yieldGrams of [0, -1, Infinity, NaN, 100_000.1, 100_000]) {
      expect(makeBody.safeParse({ storage: "fridge", today: "2026-12-17", yieldGrams }).success).toBe(yieldGrams === 100_000);
    }
  });
});
