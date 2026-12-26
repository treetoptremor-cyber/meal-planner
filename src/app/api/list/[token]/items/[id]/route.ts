import { readBody, sharedRoute } from "@/lib/api";
import { setChecked } from "@/lib/plan/checkoff";
import { sharedList } from "@/lib/plan/share";
import { checkBody, shoppingId } from "@/lib/plan/validation";

type Context = { params: Promise<{ token: string; id: string }> };

/** Ticks an item off a shared list, which adds it to the sharer's pantry, or unticks it. */
export const PATCH = sharedRoute<Context>(async (request, { params }) => {
  const id = shoppingId.parse((await params).id);
  const { checked, today, purchasedGrams } = await readBody(request, checkBody);
  return sharedList(await setChecked(id, checked, today, purchasedGrams));
});
