import { apiRoute, readBody } from "@/lib/api";
import { removeEntry, setServings } from "@/lib/intake/store";
import { entryId, entryPatchBody } from "@/lib/intake/validation";

type Context = { params: Promise<{ id: string }> };

export const PATCH = apiRoute<Context>(async (request, { params }) => {
  const id = entryId.parse((await params).id);
  return setServings(id, (await readBody(request, entryPatchBody)).servings);
});

export const DELETE = apiRoute<Context>(async (_request, { params }) => removeEntry(entryId.parse((await params).id)));
