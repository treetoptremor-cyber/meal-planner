import { apiRoute, readBody } from "@/lib/api";
import { extraPreview, makeExtra, undoMadeExtra } from "@/lib/plan/extra-actions";
import { cookBody, extraId } from "@/lib/plan/validation";

type Context = { params: Promise<{ id: string }> };

/** What making it would take from the pantry. */
export const GET = apiRoute<Context>(async (_request, { params }) => extraPreview(extraId.parse((await params).id)));

/** Marks it made and takes the confirmed amounts out. */
export const POST = apiRoute<Context>(async (request, { params }) => {
  const id = extraId.parse((await params).id);
  return makeExtra(id, await readBody(request, cookBody));
});

/** Undo. */
export const DELETE = apiRoute<Context>(async (_request, { params }) => undoMadeExtra(extraId.parse((await params).id)));
