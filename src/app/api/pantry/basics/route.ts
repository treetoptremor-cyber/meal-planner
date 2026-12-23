import { apiRoute, readBody } from "@/lib/api";
import { getBasics, saveBasics } from "@/lib/pantry/basics-store";
import { basicsBody } from "@/lib/pantry/validation";

/** The basics to ask about, and whether to ask: only for an empty pantry, and only once. */
export const GET = apiRoute(() => getBasics());

/** The basics the user has go into the pantry; an empty list skips the question for good. */
export const POST = apiRoute(async (request) => saveBasics((await readBody(request, basicsBody)).have));
