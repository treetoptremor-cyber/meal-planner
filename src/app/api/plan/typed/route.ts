import { ownerRoute, readBody } from "@/lib/api";
import { saveTyped } from "@/lib/plan/typed";
import { typedBody } from "@/lib/plan/validation";

export const maxDuration = 300;

/**
 * Dishes typed in for meals of one week: at most one AI call for all of them. Each becomes a recipe
 * in the library everyone shares, which only the owner adds to.
 */
export const POST = ownerRoute(async (request) => {
  const { week, dishes, accepted } = await readBody(request, typedBody);
  return saveTyped(week, dishes, accepted);
});
