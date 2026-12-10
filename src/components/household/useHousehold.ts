"use client";

import { useServerState } from "@/components/useServerState";
import type { Household } from "@/lib/household/types";

/** The household as last saved on the server, plus one-at-a-time requests that change it. */
export function useHousehold(initial: Household) {
  const { value, ...state } = useServerState(initial, "/api/household");
  return {
    ...state,
    household: value,
    suggest: () => state.send("POST", "/api/rules/expand", undefined, "Checking ingredient lists…"),
  };
}

export type HouseholdStore = ReturnType<typeof useHousehold>;
