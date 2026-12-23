import { aiAllowance } from "@/lib/adapters/ai/limit";
import { apiRoute } from "@/lib/api";
import { currentUserId } from "@/lib/auth/current-user";
import { getDb } from "@/lib/db";

/** What the person has left right now, for a screen about to spend a request. Null for the owner. */
export const GET = apiRoute(async () => ({ allowance: await aiAllowance(await getDb(), currentUserId()) }));
