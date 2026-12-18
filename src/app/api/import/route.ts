import { ownerRoute, readBody } from "@/lib/api";
import { listImports, startBody, startImport } from "@/lib/library/import";

export const GET = ownerRoute(async () => ({ imports: await listImports() }));

export const POST = ownerRoute(async (request) => ({ import: await startImport(await readBody(request, startBody)) }));
