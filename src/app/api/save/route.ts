import { ownerRoute, readBody } from "@/lib/api";
import { saveBody, saveRecipe } from "@/lib/library/save";

// Reading the recipe takes one AI call.
export const maxDuration = 120;

export const POST = ownerRoute(async (request) => saveRecipe(await readBody(request, saveBody)));
