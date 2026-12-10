import { apiRoute, readBody } from "@/lib/api";
import { cookMeal, cookPreview, undoCook } from "@/lib/plan/cook";
import { cookBody, mealId } from "@/lib/plan/validation";

type Context = { params: Promise<{ id: string }> };

/** What cooking would take from the pantry. */
export const GET = apiRoute<Context>(async (_request, { params }) => cookPreview(mealId.parse((await params).id)));

/** Marks the meal cooked and takes the confirmed amounts out. */
export const POST = apiRoute<Context>(async (request, { params }) => {
  const id = mealId.parse((await params).id);
  return cookMeal(id, await readBody(request, cookBody));
});

/** Undo. */
export const DELETE = apiRoute<Context>(async (_request, { params }) => undoCook(mealId.parse((await params).id)));
