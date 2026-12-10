import { apiRoute } from "@/lib/api";
import { lookUpMeal } from "@/lib/plan/store";
import { mealId } from "@/lib/plan/validation";

type Context = { params: Promise<{ id: string }> };

export const POST = apiRoute<Context>(async (_request, { params }) => lookUpMeal(mealId.parse((await params).id)));
