import { ownerRoute } from "@/lib/api";
import { collectImports } from "@/lib/library/import";

export const maxDuration = 300;

/** Looks for the answers of batch jobs that are still out. The Library calls this while it is open. */
export const POST = ownerRoute(() => collectImports());
