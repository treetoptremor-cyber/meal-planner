import { apiRoute } from "@/lib/api";
import { expandPendingRules } from "@/lib/household/expand";
import { getHousehold } from "@/lib/household/store";

// An AI call (with one retry) can outlast the default function timeout.
export const maxDuration = 120;

export const POST = apiRoute(async () => {
  await expandPendingRules();
  return getHousehold();
});
