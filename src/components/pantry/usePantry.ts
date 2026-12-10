"use client";

import { useServerState } from "@/components/useServerState";
import type { PantryState } from "@/lib/pantry/types";

/** The pantry as last saved on the server, plus one-at-a-time requests that change it. */
export function usePantry(initial: PantryState) {
  const { value, ...state } = useServerState(initial, "/api/pantry");
  return { ...state, pantry: value };
}

export type PantryStore = ReturnType<typeof usePantry>;
