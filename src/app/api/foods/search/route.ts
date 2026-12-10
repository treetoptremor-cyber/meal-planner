import { apiRoute, readBody } from "@/lib/api";
import { searchCandidates } from "@/lib/nutrition/store";
import { searchBody } from "@/lib/nutrition/validation";

export const POST = apiRoute(async (request) => {
  const { query } = await readBody(request, searchBody);
  return { candidates: await searchCandidates(query) };
});
