import { apiRoute, readBody } from "@/lib/api";
import { lookUpDiary } from "@/lib/intake/store";
import { diaryDayBody } from "@/lib/intake/validation";

/** Looks up foods in this week of the diary that have no match yet. */
export const POST = apiRoute(async (request) => {
  const { date, person } = await readBody(request, diaryDayBody);
  return lookUpDiary(date, person);
});
