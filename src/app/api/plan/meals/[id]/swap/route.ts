import { z } from "zod";
import { apiRoute, readBody } from "@/lib/api";
import { listSwaps, swapMeal } from "@/lib/plan/store";
import { mealId } from "@/lib/plan/validation";

export const maxDuration = 300;

type Context = { params: Promise<{ id: string }> };
const dinner = (request: Request) => new URL(request.url).searchParams.get("dinner") === "1";
const selection = z.union([
  z.strictObject({ choice: z.string().min(1).max(2048) }),
  z.strictObject({ cardId: z.number().int().positive().max(2_147_483_647) }),
]);

export const GET = apiRoute<Context>(async (request, { params }) =>
  listSwaps(mealId.parse((await params).id), dinner(request)));

export const POST = apiRoute<Context>(async (request, { params }) => {
  const id = mealId.parse((await params).id);
  const body = request.body ? await readBody(request, selection) : null;
  const choice = body ? ("choice" in body ? body.choice : `card:${body.cardId}`) : undefined;
  return swapMeal(id, choice, dinner(request));
});
