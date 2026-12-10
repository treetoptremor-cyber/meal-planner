import { apiRoute } from "@/lib/api";
import { eatLeftovers, undoEaten } from "@/lib/plan/eat";
import { mealId } from "@/lib/plan/validation";

type Context = { params: Promise<{ id: string }> };

/** "Ate it", for a leftover lunch. */
export const POST = apiRoute<Context>(async (_request, { params }) => eatLeftovers(mealId.parse((await params).id)));

/** Undo. */
export const DELETE = apiRoute<Context>(async (_request, { params }) => undoEaten(mealId.parse((await params).id)));
