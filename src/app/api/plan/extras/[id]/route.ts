import { apiRoute, readBody } from "@/lib/api";
import { removeExtra, setExtraServings } from "@/lib/plan/extra-actions";
import { extraId, extraPatchBody } from "@/lib/plan/validation";

type Context = { params: Promise<{ id: string }> };

/** How many servings a day's or the week's extra is for. */
export const PATCH = apiRoute<Context>(async (request, { params }) => {
  const id = extraId.parse((await params).id);
  return setExtraServings(id, (await readBody(request, extraPatchBody)).servings);
});

/** Takes it off the plan. */
export const DELETE = apiRoute<Context>(async (_request, { params }) => removeExtra(extraId.parse((await params).id)));
