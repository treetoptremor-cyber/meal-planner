"use client";

import { useMemo, useSyncExternalStore } from "react";
import { readList, readMissed, readTicks, snapshot, subscribe } from "@/lib/offline-list";

/** What this phone keeps for when there is no signal. Empty until the page can read it. */
export function useOfflineList() {
  const kept = useSyncExternalStore<string | null>(subscribe, snapshot, () => null);
  return useMemo(
    () => (kept === null ? { ready: false, list: null, ticks: [], missed: [] } : { ready: true, list: readList(), ticks: readTicks(), missed: readMissed() }),
    [kept],
  );
}
