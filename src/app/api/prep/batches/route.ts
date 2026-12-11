import { apiRoute, readBody } from "@/lib/api";
import { planBatch } from "@/lib/prep/store";
import { planBody, weekOf } from "@/lib/prep/validation";

export const POST = apiRoute(async (request) => {
  const week = weekOf(request);
  const { recipeId, scale, day } = await readBody(request, planBody);
  return planBatch(week, recipeId, scale, day);
});
