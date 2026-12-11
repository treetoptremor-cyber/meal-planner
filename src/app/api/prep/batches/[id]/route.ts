import { apiRoute, readBody } from "@/lib/api";
import { removeBatch, scaleBatch } from "@/lib/prep/store";
import { prepId, scaleBody, weekOf } from "@/lib/prep/validation";

type Context = { params: Promise<{ id: string }> };

export const PATCH = apiRoute<Context>(async (request, { params }) => {
  const id = prepId.parse((await params).id);
  return scaleBatch(weekOf(request), id, (await readBody(request, scaleBody)).scale);
});

export const DELETE = apiRoute<Context>(async (request, { params }) =>
  removeBatch(weekOf(request), prepId.parse((await params).id)),
);
