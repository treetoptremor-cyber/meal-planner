import { ownerRoute } from "@/lib/api";
import { finishImport } from "@/lib/library/import";
import { cardId } from "@/lib/library/validation";

type Context = { params: Promise<{ id: string }> };

// Handing thousands of recipes to the AI in one job takes a while.
export const maxDuration = 300;

/** The last line is in: the AI read starts. */
export const POST = ownerRoute<Context>(async (_request, { params }) => ({ import: await finishImport(cardId.parse((await params).id)) }));
