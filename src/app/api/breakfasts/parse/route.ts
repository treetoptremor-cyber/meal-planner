import { ownerRoute, readBody } from "@/lib/api";
import { readTyped } from "@/lib/breakfast/store";
import { parseBody } from "@/lib/breakfast/validation";

// One AI call for everything typed.
export const maxDuration = 120;

/** Reads typed breakfasts into names and ingredients to review. Saves nothing. */
export const POST = ownerRoute(async (request) => readTyped((await readBody(request, parseBody)).text));
