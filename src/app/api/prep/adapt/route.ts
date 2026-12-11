import { apiRoute, readBody } from "@/lib/api";
import { fillGrams, withMain } from "@/lib/prep/recipe";
import { adaptBody } from "@/lib/prep/validation";

/** The recipe with another main ingredient, from the built-in table. Saves nothing. */
export const POST = apiRoute(async (request) => {
  const { recipe, mainInput } = await readBody(request, adaptBody);
  return withMain(fillGrams({ ...recipe, yieldGrams: recipe.yieldGrams ?? 1, guess: false }), mainInput);
});
