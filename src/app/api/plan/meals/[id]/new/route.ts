import { apiRoute } from "@/lib/api";
import { somethingNew } from "@/lib/plan/store";
import { mealId } from "@/lib/plan/validation";

export const maxDuration = 300;

type Context = { params: Promise<{ id: string }> };

export const POST = apiRoute<Context>(async (_request, { params }) => somethingNew(mealId.parse((await params).id)));
