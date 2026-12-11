import { apiRoute, readBody } from "@/lib/api";
import { makeBatch, makePreview, undoBatch } from "@/lib/prep/store";
import { makeBody, prepId, weekOf } from "@/lib/prep/validation";

type Context = { params: Promise<{ id: string }> };

/** What making it would take from the pantry. */
export const GET = apiRoute<Context>(async (_request, { params }) => makePreview(prepId.parse((await params).id)));

export const POST = apiRoute<Context>(async (request, { params }) => {
  const id = prepId.parse((await params).id);
  return makeBatch(weekOf(request), id, await readBody(request, makeBody));
});

/** Undo. */
export const DELETE = apiRoute<Context>(async (request, { params }) =>
  undoBatch(weekOf(request), prepId.parse((await params).id)),
);
