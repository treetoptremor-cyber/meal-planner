import { apiRoute, readBody } from "@/lib/api";
import { createTemplate } from "@/lib/prep/store";
import { templateBody, weekOf } from "@/lib/prep/validation";

export const POST = apiRoute(async (request) => createTemplate(weekOf(request), await readBody(request, templateBody)));
