import { apiRoute, readBody } from "@/lib/api";
import { removeBatch, scaleBatch, setPrepDay } from "@/lib/prep/store";
import { batchBody, prepId, weekOf } from "@/lib/prep/validation";

type Context = { params: Promise<{ id: string }> };

/** Changes how many batches it is, or the day to make it. */
export const PATCH = apiRoute<Context>(async (request, { params }) => {
  const id = prepId.parse((await params).id);
  const week = weekOf(request);
  const { scale, day } = await readBody(request, batchBody);
  return day === undefined ? scaleBatch(week, id, scale!) : setPrepDay(week, id, day);
});

export const DELETE = apiRoute<Context>(async (request, { params }) =>
  removeBatch(weekOf(request), prepId.parse((await params).id)),
);
