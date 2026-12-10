import { apiRoute, readBody } from "@/lib/api";
import { addPerson, getHousehold } from "@/lib/household/store";
import { newPersonBody } from "@/lib/household/validation";

export const POST = apiRoute(async (request) => {
  await addPerson((await readBody(request, newPersonBody)).name);
  return getHousehold();
});
