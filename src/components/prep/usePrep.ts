"use client";

import { useState } from "react";
import { useServerState } from "@/components/useServerState";
import { localToday } from "@/lib/pantry/amounts";
import { mondayOf } from "@/lib/plan/week";
import type { PrepState } from "@/lib/prep/types";

/** Prep and Pantry show the same batches, for the week of the phone's own date. */
export function usePrep() {
  const [week] = useState(() => mondayOf(localToday()));
  const url = `/api/prep?week=${week}`;
  const { value, ...state } = useServerState<PrepState | null>(null, url);
  return {
    ...state,
    prep: value,
    week,
    url,
    units: value?.units ?? ("us" as const),
    at: (path: string) => `${path}?week=${week}`,
  };
}

export type PrepStore = ReturnType<typeof usePrep>;
