import { ownerRoute } from "@/lib/api";
import { getImport } from "@/lib/library/import";
import { cardId } from "@/lib/library/validation";

type Context = { params: Promise<{ id: string }> };

export const GET = ownerRoute<Context>(async (_request, { params }) => ({ import: await getImport(cardId.parse((await params).id)) }));
