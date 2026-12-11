import { progressRoute, readBody } from "@/lib/api";
import { replanWeek } from "@/lib/plan/store";
import { replanBody } from "@/lib/plan/validation";

export const maxDuration = 300;

/** New meals for everything that isn't locked. */
export const POST = progressRoute(async (request, report) => {
  const { week, today } = await readBody(request, replanBody);
  return replanWeek(week, report, today);
});
