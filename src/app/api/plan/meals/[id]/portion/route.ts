import { apiRoute, readBody } from "@/lib/api";
import { editPortion } from "@/lib/plan/portion-edit";
import { mealId, portionBody } from "@/lib/plan/validation";

type Context = { params: Promise<{ id: string }> };

export const PATCH = apiRoute<Context>(async (request, { params }) => {
  const id = mealId.parse((await params).id);
  return editPortion(id, await readBody(request, portionBody));
});
