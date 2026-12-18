import { ownerRoute, readBody } from "@/lib/api";
import { getFoodsState, setMatch } from "@/lib/nutrition/store";
import { foodId, matchBody } from "@/lib/nutrition/validation";

type Context = { params: Promise<{ id: string }> };

/** The user's choice of food for one ingredient. */
export const PUT = ownerRoute<Context>(async (request, { params }) => {
  const id = foodId.parse((await params).id);
  const { fdcId, query } = await readBody(request, matchBody);
  await setMatch(id, fdcId, query);
  return getFoodsState();
});
