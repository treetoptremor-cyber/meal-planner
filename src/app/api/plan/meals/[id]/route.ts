import { apiRoute, readBody } from "@/lib/api";
import { updateMeal } from "@/lib/plan/store";
import { mealId, mealPatchBody } from "@/lib/plan/validation";

// Switching a lunch to its own idea may need the AI.
export const maxDuration = 300;

type Context = { params: Promise<{ id: string }> };

/** Lock, eaters and guests, or switch a lunch between leftovers and its own idea. */
export const PATCH = apiRoute<Context>(async (request, { params }) => {
  const id = mealId.parse((await params).id);
  return updateMeal(id, await readBody(request, mealPatchBody));
});
