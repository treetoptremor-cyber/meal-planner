import { apiRoute } from "@/lib/api";
import { getHousehold } from "@/lib/household/store";

// Every household route answers with the whole household, so the screen can redraw from it.
export const GET = apiRoute(() => getHousehold());
