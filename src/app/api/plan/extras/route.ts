import { apiRoute, readBody } from "@/lib/api";
import { addExtra } from "@/lib/plan/extra-actions";
import { extraBody } from "@/lib/plan/validation";

// A recipe the AI hasn't read yet is read first.
export const maxDuration = 300;

/** Adds an extra to a meal, a day or the week. */
export const POST = apiRoute(async (request) => addExtra(await readBody(request, extraBody)));
