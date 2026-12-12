import { apiRoute, readBody } from "@/lib/api";
import { getHousehold, updateSettings } from "@/lib/household/store";
import { settingsBody } from "@/lib/household/validation";

export const PUT = apiRoute(async (request) => {
  // My breakfasts have their own request, which checks that each card exists.
  const { myBreakfasts: _kept, ...patch } = await readBody(request, settingsBody);
  void _kept;
  await updateSettings(patch);
  return getHousehold();
});
