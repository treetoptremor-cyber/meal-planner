import { apiRoute, readBody } from "@/lib/api";
import { undoBody, undoSave } from "@/lib/library/save";

export const POST = apiRoute(async (request) => undoSave(await readBody(request, undoBody)));
