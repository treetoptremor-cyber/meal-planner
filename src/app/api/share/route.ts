import { apiRoute } from "@/lib/api";
import { getShare, startSharing, stopSharing } from "@/lib/plan/share";

/** The link that opens this account's shopping list to anyone who has it, if there is one. */
export const GET = apiRoute(() => getShare());

/** Shares the list. Already shared, the link stays the same. */
export const POST = apiRoute(() => startSharing());

/** Stops sharing: the link stops working for everyone. */
export const DELETE = apiRoute(() => stopSharing());
