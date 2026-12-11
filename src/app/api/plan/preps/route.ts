import { apiRoute, readBody } from "@/lib/api";
import { setWeekPrep } from "@/lib/plan/store";
import { weekParam, weekPrepBody } from "@/lib/plan/validation";
import { getPrepChoices } from "@/lib/prep/store";

/** The preps a week could be planned around. */
export const GET = apiRoute(async (request) =>
  getPrepChoices(weekParam.parse(new URL(request.url).searchParams.get("week") ?? undefined)),
);

/** Plans a planned week around a prep, or stops doing so. */
export const PATCH = apiRoute(async (request) => {
  const { week, id, use } = await readBody(request, weekPrepBody);
  return setWeekPrep(week, id, use);
});
