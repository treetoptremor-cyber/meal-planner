import { apiRoute } from "@/lib/api";
import { completeOnboarding, getHousehold } from "@/lib/household/store";

export const POST = apiRoute(async () => {
  await completeOnboarding();
  return getHousehold();
});
