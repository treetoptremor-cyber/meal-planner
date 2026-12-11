import { apiRoute, readBody } from "@/lib/api";
import { getHousehold } from "@/lib/household/store";
import { fillGrams, methodsFor, withMain, withMethod, withSwap } from "@/lib/prep/recipe";
import { adaptBody } from "@/lib/prep/validation";

/** The recipe with another main ingredient, method or vegetable, from the built-in table. Saves nothing. */
export const POST = apiRoute(async (request) => {
  const { recipe, mainInput, method, swap } = await readBody(request, adaptBody);
  const { equipment } = (await getHousehold()).settings;
  const current = fillGrams({
    ...recipe,
    method: recipe.method ?? "none",
    readyDays: recipe.readyDays ?? 0,
    yieldGrams: recipe.yieldGrams ?? 1,
    guess: false,
  });
  const next =
    mainInput !== undefined
      ? withMain(current, mainInput, equipment)
      : method !== undefined
        ? withMethod(current, method)
        : withSwap(current, swap!.from, swap!.to, equipment);
  return { ...next, methods: methodsFor(next.kind, next.mainInput) };
});
