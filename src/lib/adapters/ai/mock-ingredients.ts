// The mock's "ingredient-match" answer: the name as the search, and rough example weights.
import type { AiPrompt } from "./types";

/** Our own round numbers for one of each unit, not data from any source. */
export const GRAMS_PER_UNIT: Record<string, number> = {
  item: 100,
  bunch: 200,
  head: 500,
  clove: 5,
  slice: 30,
  can: 400,
  jar: 350,
  bottle: 500,
  bag: 300,
  box: 400,
  package: 400,
  ml: 1,
  l: 1000,
  tsp: 5,
  tbsp: 15,
  cup: 150,
  "fl oz": 30,
  quart: 950,
  gallon: 3800,
};

export function mockIngredientMatch(prompt: AiPrompt) {
  const { ingredients } = JSON.parse(prompt.input) as {
    ingredients: { index: number; name: string; qty: number | null; unit: string | null }[];
  };
  return {
    items: ingredients.map(({ index, name, qty, unit }) => {
      const each = GRAMS_PER_UNIT[unit ?? "item"];
      return { index, query: name, grams: qty && each ? qty * each : null };
    }),
  };
}
