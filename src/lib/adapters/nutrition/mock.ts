import { normalizeIngredientName } from "@/lib/cache/normalize";
import { FOOD_FIXTURES } from "./fixtures";
import type { NutritionTransport } from "./types";

const words = (text: string): string[] => normalizeIngredientName(text).match(/\p{L}+/gu) ?? [];

export const mockNutritionTransport: NutritionTransport = {
  async search(query, dataTypes, pageSize) {
    const wanted = words(query);
    if (/^\d+$/.test(query)) {
      return FOOD_FIXTURES.filter(
        (food) => dataTypes.includes(food.dataType as (typeof dataTypes)[number]) && food.gtinUpc === query,
      ).map((food) => structuredClone(food));
    }
    return FOOD_FIXTURES.filter((food) => dataTypes.includes(food.dataType as (typeof dataTypes)[number]))
      .map((food) => {
        const have = words(food.description);
        const matched = wanted.filter((word) => have.includes(word)).length;
        return { food, score: matched * 10 - (have.length - matched) };
      })
      .filter(({ food }) => wanted.includes(words(food.description)[0]))
      .sort((a, b) => b.score - a.score)
      .slice(0, pageSize)
      .map(({ food }) => structuredClone(food));
  },
  async foods(ids) {
    return ids.map((id) => structuredClone(FOOD_FIXTURES.find((food) => food.fdcId === id) ?? null));
  },
};
