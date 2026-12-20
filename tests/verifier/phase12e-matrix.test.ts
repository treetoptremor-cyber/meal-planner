import { expect, it } from "vitest";
import { shoppingList, type Need, type Stocked } from "@/lib/plan/shopping";

it("keeps two days' dry equivalents separate across varying lot sizes, pantry order and dry stock", () => {
  const first = "2026-12-17", second = "2026-12-18";
  const meal = (date: string, grams: number): Need => ({ name: "cooked farro", date, qty: grams, grams, unit: "g" });
  const raw = (grams: number): Stocked => ({
    name: "farro", category: "grains_pasta", kind: "tracked", qty: grams, grams, unit: "g", status: "in",
  });
  const meals = [meal(second, 500), meal(first, 480)];
  for (const early of [60, 120, 480, 540]) for (const late of [50, 150, 500]) for (const dry of [10, 90, 165, 300]) {
    // The early lot expires before the next meal, and the late one is not ready for the first.
    const a: Stocked = { ...raw(early), name: "cooked farro", useBy: first };
    const b: Stocked = { ...raw(late), name: "cooked farro", useBy: second,
      madeFrom: { kind: "grain", mainInput: "farro", recipeName: "Farro", stockKind: null,
        readyOn: second, yieldGrams: 500, ratio: 2.5 } };
    const missing = Math.max(480 - early, 0) / 2.4 + (500 - late) / 2.5 - dry;
    for (const stock of [[raw(dry), a, b], [b, a, raw(dry)]]) {
      const rows = shoppingList(meals, stock);
      if (missing <= 0) expect(rows).toEqual([]);
      else {
        expect(rows).toHaveLength(1);
        expect(rows[0].qty).toBe(Math.ceil(missing / 5) * 5);
        expect(rows[0].dryWeight?.short).toBeCloseTo(missing, 6);
        expect(rows[0].dryWeight?.prepared).toBe(Math.min(early, 480) + late);
      }
    }
  }
});
