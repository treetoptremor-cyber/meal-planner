import { z } from "zod";
import { ownerRoute, readBody } from "@/lib/api";
import { getLibraryState, resolveCheck } from "@/lib/library/store";
import { cardId } from "@/lib/library/validation";

type Context = { params: Promise<{ id: string }> };

const body = z.strictObject({ use: z.enum(["keywords", "ai"]) });

/** The user picks one of the two answers for a card on the Check these list. */
export const POST = ownerRoute<Context>(async (request, { params }) => {
  const id = cardId.parse((await params).id);
  await resolveCheck(id, (await readBody(request, body)).use);
  return getLibraryState();
});
