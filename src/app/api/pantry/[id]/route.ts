import { apiRoute, readBody } from "@/lib/api";
import { deleteItem, getPantry, updateItem } from "@/lib/pantry/store";
import { itemId, itemPatchBody } from "@/lib/pantry/validation";

type Context = { params: Promise<{ id: string }> };

export const PATCH = apiRoute<Context>(async (request, { params }) => {
  const id = itemId.parse((await params).id);
  await updateItem(id, await readBody(request, itemPatchBody));
  return getPantry();
});

export const DELETE = apiRoute<Context>(async (_request, { params }) => {
  await deleteItem(itemId.parse((await params).id));
  return getPantry();
});
