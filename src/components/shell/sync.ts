"use client";

import { useEffect, useRef } from "react";

/**
 * Pages shown side by side each keep their own copy of what the server has (the Pantry, and the
 * week behind the Shopping List). When one saves a change, the other is told which address was
 * changed, so it can read its own part again and the two never disagree.
 */
const EVENT = "dejeuner:saved";

/** Called after a request that changed something succeeded. */
export function announceSaved(target: string) {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent<string>(EVENT, { detail: target }));
}

/** Runs `refresh` after something under `prefix` was saved by anything else on the screen. */
export function useRefreshWhenSaved(prefix: string, refresh: () => void) {
  const latest = useRef(refresh);
  useEffect(() => {
    latest.current = refresh;
  });
  useEffect(() => {
    const listener = (event: Event) => {
      if (String((event as CustomEvent<string>).detail).startsWith(prefix)) latest.current();
    };
    window.addEventListener(EVENT, listener);
    return () => window.removeEventListener(EVENT, listener);
  }, [prefix]);
}
