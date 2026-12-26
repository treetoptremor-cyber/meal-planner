import { sharedRoute } from "@/lib/api";
import { sharedList } from "@/lib/plan/share";
import { getPlanState } from "@/lib/plan/store";
import { weekParam } from "@/lib/plan/validation";

type Context = { params: Promise<{ token: string }> };

/** A shared shopping list, for anyone with the link. */
export const GET = sharedRoute<Context>(async (request) =>
  sharedList(await getPlanState(weekParam.parse(new URL(request.url).searchParams.get("week") ?? undefined))),
);
