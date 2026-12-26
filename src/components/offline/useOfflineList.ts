"use client";

import { useMemo, useSyncExternalStore } from "react";
import { OWN, readList, readMissed, readTicks, snapshot, subscribe, type Place } from "@/lib/offline-list";

/** What this phone keeps for when there is no signal. Empty until the page can read it. Pass a `place` that stays the same between renders. */
export function useOfflineList(place: Place = OWN) {
  const kept = useSyncExternalStore<string | null>(subscribe, () => snapshot(place), () => null);
  return useMemo(
    () => (kept === null ? { ready: false, list: null, ticks: [], missed: [] } : { ready: true, list: readList(place), ticks: readTicks(place), missed: readMissed(place) }),
    [kept, place],
  );
}
