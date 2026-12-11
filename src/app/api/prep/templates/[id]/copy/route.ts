import { apiRoute } from "@/lib/api";
import { copyTemplate } from "@/lib/prep/store";
import { prepId, weekOf } from "@/lib/prep/validation";

type Context = { params: Promise<{ id: string }> };

export const POST = apiRoute<Context>(async (request, { params }) =>
  copyTemplate(weekOf(request), prepId.parse((await params).id)),
);
