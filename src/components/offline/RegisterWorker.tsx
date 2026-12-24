"use client";

import { useEffect } from "react";

/** The worker that shows the offline page. Not in development, where it would serve old files. */
export function RegisterWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    // Each deploy has its own address, so the kept page is replaced along with the app.
    navigator.serviceWorker
      .register(`/sw.js?v=${process.env.NEXT_PUBLIC_BUILD}`, { updateViaCache: "none" })
      .catch((error: unknown) => console.warn("Offline use isn't available:", error));
  }, []);
  return null;
}
