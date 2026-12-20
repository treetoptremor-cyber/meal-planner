import { apiRoute, readBody } from "@/lib/api";
import { setChecked } from "@/lib/plan/checkoff";
import { checkBody, shoppingId } from "@/lib/plan/validation";

type Context = { params: Promise<{ id: string }> };

/** Tick off (adds it to the pantry) or untick. */
export const PATCH = apiRoute<Context>(async (request, { params }) => {
  const id = shoppingId.parse((await params).id);
  const { checked, today, purchasedGrams } = await readBody(request, checkBody);
  return setChecked(id, checked, today, purchasedGrams);
});
