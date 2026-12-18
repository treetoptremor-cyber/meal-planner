import { apiRoute, ownerRoute, readBody } from "@/lib/api";
import { deleteCard, getCard, getLibraryState, updateCard } from "@/lib/library/store";
import { cardBody, cardId } from "@/lib/library/validation";

type Context = { params: Promise<{ id: string }> };

// Saving an edit may ask the AI for weights.
export const maxDuration = 120;

export const GET = apiRoute<Context>(async (_request, { params }) => ({ card: await getCard(cardId.parse((await params).id)) }));

export const PUT = ownerRoute<Context>(async (request, { params }) => {
  const id = cardId.parse((await params).id);
  await updateCard(id, await readBody(request, cardBody));
  return getLibraryState();
});

export const DELETE = ownerRoute<Context>(async (_request, { params }) => {
  await deleteCard(cardId.parse((await params).id));
  return getLibraryState();
});
