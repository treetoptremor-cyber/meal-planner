// Production review item 7: foods bought by count are listed by count, and solid foods never by volume.
import { describe, expect, it } from "vitest";
import type { Unit } from "@/lib/pantry/types";
import { formatAmount } from "@/lib/pantry/amounts";
import { shoppingList, type Stocked } from "@/lib/plan/shopping";

const need = (name: string, qty: number | null, unit: Unit | null, grams: number | null, query = name) =>
  ({ name, qty, unit, grams, query });
const tracked = (name: string, qty: number, unit: Unit, grams: number | null): Stocked =>
  ({ name, category: "other", kind: "tracked", status: "in", qty, unit, grams });
const row = (needs: ReturnType<typeof need>[], pantry: Stocked[] = []) => {
  const list = shoppingList(needs, pantry);
  expect(list).toHaveLength(1);
  return list[0];
};
const shown = (entry: ReturnType<typeof row>, units: "us" | "metric") => formatAmount(entry.qty!, entry.unit!, units);

describe("foods bought by count", () => {
  it("lists eggs, lemons and onions weighed by the recipes as whole items", () => {
    expect(row([need("eggs", 1300, "g", 1300, "egg whole raw")])).toMatchObject({ qty: 26, unit: "item", grams: 1300 });
    expect(row([need("egg", 500, "g", 500)])).toMatchObject({ qty: 10, unit: "item" });
    expect(shown(row([need("egg", 500, "g", 500)]), "metric")).toBe("× 10");
    expect(row([need("lemon", 2, "tbsp", 30)])).toMatchObject({ qty: 1, unit: "item" });
    expect(row([need("onions", 240, "g", 240)])).toMatchObject({ unit: "item", qty: 3 });
  });

  it("rounds up to whole items, going by the weight per item the recipes or pantry give", () => {
    expect(row([need("eggs", 2, "item", 120), need("eggs", 100, "g", 100)])).toMatchObject({ qty: 4, unit: "item" });
    expect(row([need("egg", 101, "g", 101)])).toMatchObject({ qty: 3, unit: "item" });
    // 500 g needed against 6 eggs weighing 300 g: 200 g short is 4 more of those eggs.
    expect(row([need("eggs", 500, "g", 500)], [tracked("eggs", 6, "item", 300)])).toMatchObject({ qty: 4, unit: "item", grams: 200 });
    expect(shoppingList([need("eggs", 300, "g", 300)], [tracked("eggs", 6, "item", 300)])).toEqual([]);
  });

  it("counts a need with a count and no weight beside one that only has a weight", () => {
    expect(row([need("eggs", 2, "item", null), need("eggs", 100, "g", 100)])).toMatchObject({ qty: 4, unit: "item" });
  });

  it("keeps a weight where the food isn't bought by the item, or the weight is all that is known", () => {
    expect(row([need("chicken thighs", 600, "g", 600)])).toMatchObject({ qty: 600, unit: "g" });
    expect(row([need("canned diced tomatoes", 400, "g", 400, "tomatoes canned")])).toMatchObject({ unit: "g" });
    expect(row([need("cherry tomatoes", 1, "cup", 150)])).toMatchObject({ unit: "g" });
    // Garlic in cloves stays in cloves.
    expect(row([need("garlic", 3, "clove", 9)])).toMatchObject({ qty: 3, unit: "clove" });
    // No weight at all: nothing to count from, so the line stays as written.
    expect(row([need("onion", 1, "cup", null)])).toMatchObject({ qty: 1, unit: "cup" });
  });
});

describe("solid food in volume units", () => {
  it("is listed by weight in the household's units", () => {
    const beans = row([need("green beans", 1.5, "cup", 150)]);
    expect(beans).toMatchObject({ qty: 150, unit: "g", grams: 150 });
    expect(shown(beans, "us")).toBe("5.3 oz");
    expect(shown(beans, "metric")).toBe("150 g");
    for (const [name, unit] of [["spinach", "cup"], ["greek yogurt", "cup"], ["cheddar", "cup"], ["peanut butter", "tbsp"], ["rice", "cup"], ["flour", "ml"]] as const) {
      expect(row([need(name, 2, unit, 210)]).unit, name).toBe("g");
    }
  });

  it("keeps the pantry cover: only the shortfall, by weight", () => {
    expect(row([need("green beans", 4, "cup", 440)], [tracked("green beans", 2, "cup", 220)])).toMatchObject({ qty: 220, unit: "g" });
  });

  it("leaves liquids in volume", () => {
    for (const name of ["milk", "coconut milk", "chicken broth", "heavy cream", "lemon juice", "olive oil", "soy sauce"]) {
      expect(row([need(name, 2, "cup", 480)]), name).toMatchObject({ qty: 2, unit: "cup" });
    }
  });
});

describe("buying the lines as worded", () => {
  it("covers the week, so none comes back", () => {
    const needs = [need("eggs", 130, "g", 130), need("bell pepper", 300, "g", 300), need("onion", 1, "cup", 160), need("green beans", 1.5, "cup", 150)];
    const bought = shoppingList(needs, []).map((line) => tracked(line.name, line.qty!, line.unit!, line.grams));
    expect(bought).toHaveLength(4);
    expect(shoppingList(needs, bought)).toEqual([]);
  });
});
