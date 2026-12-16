import { apiRoute, readBody } from "@/lib/api";
import { listImports, startBody, startImport } from "@/lib/library/import";

export const GET = apiRoute(async () => ({ imports: await listImports() }));

export const POST = apiRoute(async (request) => ({ import: await startImport(await readBody(request, startBody)) }));
