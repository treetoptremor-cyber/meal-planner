import { apiRoute, readBody } from "@/lib/api";
import { getDiary, quickLog } from "@/lib/intake/store";
import { diaryQuery, quickLogBody } from "@/lib/intake/validation";

// The quick log waits for the AI.
export const maxDuration = 120;

/** One person's day and the week up to it. */
export const GET = apiRoute(async (request) => {
  const { date, person } = diaryQuery.parse(Object.fromEntries(new URL(request.url).searchParams));
  return getDiary(date, person);
});

/** The quick log. */
export const POST = apiRoute(async (request) => quickLog(await readBody(request, quickLogBody)));
