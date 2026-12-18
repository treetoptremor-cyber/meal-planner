import { ownerRoute, readBody } from "@/lib/api";
import { undoBody, undoSave } from "@/lib/library/save";

export const POST = ownerRoute(async (request) => undoSave(await readBody(request, undoBody)));
