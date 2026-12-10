import { apiRoute, readBody } from "@/lib/api";
import { ateBody } from "@/lib/intake/validation";
import { setAte } from "@/lib/plan/eat";
import { mealId } from "@/lib/plan/validation";

type Context = { params: Promise<{ id: string }> };

/** Who ate a cooked or eaten meal, and how many servings. */
export const PUT = apiRoute<Context>(async (request, { params }) => {
  const id = mealId.parse((await params).id);
  return setAte(id, (await readBody(request, ateBody)).ate);
});
