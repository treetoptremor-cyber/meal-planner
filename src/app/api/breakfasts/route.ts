import { apiRoute, readBody } from "@/lib/api";
import { changeMine, getBreakfasts } from "@/lib/breakfast/store";
import { mineBody } from "@/lib/breakfast/validation";

export const GET = apiRoute(() => getBreakfasts());

/** Adds library cards to My breakfasts, or takes them off. */
export const PUT = apiRoute(async (request) => changeMine(await readBody(request, mineBody)));
