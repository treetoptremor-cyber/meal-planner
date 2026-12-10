import { apiRoute, readBody } from "@/lib/api";
import { addItems, getPantry } from "@/lib/pantry/store";
import { addItemsBody } from "@/lib/pantry/validation";

export const GET = apiRoute(() => getPantry());

/** Saves items the user has confirmed, or one added by hand. */
export const POST = apiRoute(async (request) => {
  const { items, source } = await readBody(request, addItemsBody);
  await addItems(items, source);
  return getPantry();
});
