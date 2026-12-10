import { apiRoute, readBody } from "@/lib/api";
import { getHousehold, updateSettings } from "@/lib/household/store";
import { settingsBody } from "@/lib/household/validation";

export const PUT = apiRoute(async (request) => {
  await updateSettings(await readBody(request, settingsBody));
  return getHousehold();
});
