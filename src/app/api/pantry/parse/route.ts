import { apiRoute } from "@/lib/api";
import { parsePantry } from "@/lib/pantry/parse";
import { readPantryUpload } from "@/lib/pantry/upload";

// Reading photos can take a while.
export const maxDuration = 120;

/** Turns typed text or photos into items to review. Saves nothing. */
export const POST = apiRoute(async (request) => {
  const { input, today } = await readPantryUpload(request);
  return parsePantry(input, today);
});
