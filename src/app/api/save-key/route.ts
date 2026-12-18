import { ownerRoute } from "@/lib/api";
import { getSaveKey, newSaveKey } from "@/lib/library/save";

export const GET = ownerRoute(async () => ({ key: await getSaveKey() }));

/** Replaces the key, so buttons installed earlier stop saving without asking. */
export const POST = ownerRoute(async () => ({ key: await newSaveKey() }));
