import { apiRoute } from "@/lib/api";
import { getLibraryState, lookUpCard } from "@/lib/library/store";
import { cardId } from "@/lib/library/validation";

type Context = { params: Promise<{ id: string }> };

/** Looks up the card's foods that have no match recorded. */
export const POST = apiRoute<Context>(async (_request, { params }) => {
  await lookUpCard(cardId.parse((await params).id));
  return getLibraryState();
});
