import { apiRoute } from "@/lib/api";
import { getSaveKey, newSaveKey } from "@/lib/library/save";

export const GET = apiRoute(async () => ({ key: await getSaveKey() }));

/** Replaces the key, so buttons installed earlier stop saving without asking. */
export const POST = apiRoute(async () => ({ key: await newSaveKey() }));
