import { ownerRoute } from "@/lib/api";
import { readImportAgain } from "@/lib/library/import";
import { cardId } from "@/lib/library/validation";

type Context = { params: Promise<{ id: string }> };

export const maxDuration = 300;

/** Sends the recipes of the failed requests again. */
export const POST = ownerRoute<Context>(async (_request, { params }) => ({ import: await readImportAgain(cardId.parse((await params).id)) }));
