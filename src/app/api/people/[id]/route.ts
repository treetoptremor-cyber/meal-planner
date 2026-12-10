import { apiRoute, readBody } from "@/lib/api";
import { getHousehold, removePerson, updatePerson } from "@/lib/household/store";
import { personId, personPatchBody } from "@/lib/household/validation";

type Context = { params: Promise<{ id: string }> };

export const PATCH = apiRoute<Context>(async (request, { params }) => {
  const id = personId.parse((await params).id);
  await updatePerson(id, await readBody(request, personPatchBody));
  return getHousehold();
});

export const DELETE = apiRoute<Context>(async (_request, { params }) => {
  await removePerson(personId.parse((await params).id));
  return getHousehold();
});
