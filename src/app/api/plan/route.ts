import { apiRoute, readBody } from "@/lib/api";
import { generatePlan, getPlanState } from "@/lib/plan/store";
import { weekBody, weekParam } from "@/lib/plan/validation";

// Planning a week asks the AI once, which can take a while.
export const maxDuration = 300;

export const GET = apiRoute(async (request) =>
  getPlanState(weekParam.parse(new URL(request.url).searchParams.get("week") ?? undefined)),
);

/** Plans the week. A week already planned is returned unchanged. */
export const POST = apiRoute(async (request) => generatePlan((await readBody(request, weekBody)).week));
