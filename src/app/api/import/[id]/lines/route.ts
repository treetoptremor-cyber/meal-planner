import { ownerRoute, readBody } from "@/lib/api";
import { addLines, chunkBody, IMPORT_LIMITS } from "@/lib/library/import";
import { cardId } from "@/lib/library/validation";

type Context = { params: Promise<{ id: string }> };

export const maxDuration = 120;

/** One chunk of the file's lines. */
export const POST = ownerRoute<Context>(async (request, { params }) => {
  const id = cardId.parse((await params).id);
  return { import: await addLines(id, await readBody(request, chunkBody, IMPORT_LIMITS.chunkBytes)) };
});
