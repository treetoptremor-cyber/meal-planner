import { ownerRoute } from "@/lib/api";
import { getLibraryState, readCardAgain } from "@/lib/library/store";
import { cardId } from "@/lib/library/validation";

type Context = { params: Promise<{ id: string }> };

export const maxDuration = 120;

/** Another try at a link that couldn't be read. */
export const POST = ownerRoute<Context>(async (_request, { params }) => {
  await readCardAgain(cardId.parse((await params).id));
  return getLibraryState();
});
