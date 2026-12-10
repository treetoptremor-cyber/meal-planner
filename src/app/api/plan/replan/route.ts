import { progressRoute, readBody } from "@/lib/api";
import { replanWeek } from "@/lib/plan/store";
import { weekBody } from "@/lib/plan/validation";

export const maxDuration = 300;

/** New meals for everything that isn't locked. */
export const POST = progressRoute(async (request, report) =>
  replanWeek((await readBody(request, weekBody)).week, report),
);
