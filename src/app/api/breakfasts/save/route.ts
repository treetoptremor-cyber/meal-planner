import { apiRoute, readBody } from "@/lib/api";
import { saveTyped } from "@/lib/breakfast/store";
import { saveBody } from "@/lib/breakfast/validation";

// Looking up the foods of new ingredients can take a moment.
export const maxDuration = 120;

/** Saves reviewed breakfasts as library cards tagged breakfast. */
export const POST = apiRoute(async (request) => {
  const { breakfasts, addToMine } = await readBody(request, saveBody);
  return saveTyped(breakfasts, addToMine);
});
