import { z } from "zod";
import { ownerRoute, readBody } from "@/lib/api";
import { advanceImport } from "@/lib/library/import";
import { cardId } from "@/lib/library/validation";

type Context = { params: Promise<{ id: string }> };

export const maxDuration = 300;

const body = z.strictObject({ max: z.number().int().min(1).max(5).optional() });

/** Moves the AI read along: collects a finished batch job, or runs a few requests as ordinary calls. */
export const POST = ownerRoute<Context>(async (request, { params }) => {
  const id = cardId.parse((await params).id);
  return { import: await advanceImport(id, (await readBody(request, body)).max) };
});
