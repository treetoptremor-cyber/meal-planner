"use client";

import { useEffect } from "react";
import { announceSaved } from "@/components/shell/sync";
import { sendTicks, TICKS_SENT } from "@/lib/offline-list";
import { useOfflineList } from "./useOfflineList";

const RETRY_MS = 30_000;

/** On every signed-in page: sends ticks made without a signal as soon as the app can be reached. */
export function OfflineSync() {
  const waiting = useOfflineList().ticks.length > 0;
  useEffect(() => {
    if (!waiting) return;
    const send = () => {
      if (document.visibilityState === "visible") void sendTicks().then((sent) => sent && announceSaved(TICKS_SENT));
    };
    send();
    // A weak signal can come back without the browser ever saying it was offline.
    const timer = setInterval(send, RETRY_MS);
    window.addEventListener("online", send);
    document.addEventListener("visibilitychange", send);
    return () => {
      clearInterval(timer);
      window.removeEventListener("online", send);
      document.removeEventListener("visibilitychange", send);
    };
  }, [waiting]);
  return null;
}
