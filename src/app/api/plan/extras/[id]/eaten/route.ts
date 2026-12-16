import { apiRoute, readBody } from "@/lib/api";
import { eatExtra, undoEatenExtra } from "@/lib/plan/extra-actions";
import { eatExtraBody, extraId } from "@/lib/plan/validation";

type Context = { params: Promise<{ id: string }> };

/** Marks a day's or the week's extra eaten, for the diary. */
export const POST = apiRoute<Context>(async (request, { params }) => {
  const id = extraId.parse((await params).id);
  return eatExtra(id, await readBody(request, eatExtraBody));
});

/** Undo. */
export const DELETE = apiRoute<Context>(async (_request, { params }) => undoEatenExtra(extraId.parse((await params).id)));
