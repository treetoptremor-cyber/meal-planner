import type { PantryRow } from "@/lib/pantry/store";
import type { PantrySnapshot } from "./types";

export const snapshotOf = (row: PantryRow): PantrySnapshot => ({ ...row, addedAt: row.addedAt.toISOString() });
