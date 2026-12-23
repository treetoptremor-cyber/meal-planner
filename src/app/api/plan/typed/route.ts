import { apiRoute, readBody } from "@/lib/api";
import { saveTyped } from "@/lib/plan/typed";
import { typedBody } from "@/lib/plan/validation";

export const maxDuration = 300;

/** Dishes typed in for meals of one week: at most one AI call for all of them. */
export const POST = apiRoute(async (request) => {
  const { week, dishes, accepted } = await readBody(request, typedBody);
  return saveTyped(week, dishes, accepted);
});
