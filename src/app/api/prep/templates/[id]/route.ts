import { apiRoute, readBody } from "@/lib/api";
import { deleteTemplate, updateTemplate } from "@/lib/prep/store";
import { prepId, templateBody, weekOf } from "@/lib/prep/validation";

type Context = { params: Promise<{ id: string }> };

export const PUT = apiRoute<Context>(async (request, { params }) => {
  const id = prepId.parse((await params).id);
  return updateTemplate(weekOf(request), id, await readBody(request, templateBody));
});

export const DELETE = apiRoute<Context>(async (request, { params }) =>
  deleteTemplate(weekOf(request), prepId.parse((await params).id)),
);
