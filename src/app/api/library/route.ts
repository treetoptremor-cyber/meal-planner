import { apiRoute, ownerRoute, readBody } from "@/lib/api";
import { addLinks, getLibraryState } from "@/lib/library/store";
import { addLinksBody } from "@/lib/library/validation";

// Fetching and reading several links can take a while.
export const maxDuration = 120;

export const GET = apiRoute(() => getLibraryState());

export const POST = ownerRoute(async (request) => {
  const { links } = await readBody(request, addLinksBody);
  const results = await addLinks(links);
  return { ...(await getLibraryState()), results };
});
