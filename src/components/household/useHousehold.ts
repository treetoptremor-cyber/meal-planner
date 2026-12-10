"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { Household } from "@/lib/household/types";

export interface Failure {
  message: string;
  retry?: () => void;
}

/** The household as last saved on the server, plus one-at-a-time requests that change it. */
export function useHousehold(initial: Household) {
  const router = useRouter();
  const [household, setHousehold] = useState(initial);
  const latest = useRef(initial);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const [busy, setBusy] = useState<string | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  // Controls stay disabled until the page can respond and shows current values.
  const [ready, setReady] = useState(false);

  async function request(method: string, url: string, body?: unknown): Promise<Household> {
    let response: Response;
    try {
      response = await fetch(url, {
        method,
        headers: body === undefined ? undefined : { "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new Error("Couldn't reach the app. Check your connection and try again.");
    }
    if (response.status === 401) router.push("/login");
    const data = await response.json().catch(() => null);
    if (!response.ok || !data) throw new Error(data?.error ?? "Something went wrong. Please try again.");
    return data as Household;
  }

  /** Resolves to the updated household, or null if it failed (the message is in `failure`). */
  function send(method: string, url: string, body?: unknown, working = "Saving…"): Promise<Household | null> {
    const run = async () => {
      setBusy(working);
      setFailure(null);
      try {
        const next = await request(method, url, body);
        latest.current = next;
        setHousehold(next);
        return next;
      } catch (error) {
        setFailure({
          message: error instanceof Error ? error.message : "Something went wrong. Please try again.",
          retry: () => void send(method, url, body, working),
        });
        return null;
      } finally {
        setBusy(null);
      }
    };
    const result = queue.current.then(run);
    queue.current = result;
    return result;
  }

  // Going Back can show a page the browser kept from earlier, so fetch the saved values again.
  useEffect(() => {
    // The empty label keeps this quiet: controls are disabled, with no progress bar.
    void send("GET", "/api/household", undefined, "").then(() => setReady(true));
    // Once per visit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return {
    household,
    /** The newest household, for use after an `await`. */
    latest,
    send,
    suggest: () => send("POST", "/api/rules/expand", undefined, "Checking ingredient lists…"),
    busy,
    disabled: !ready || busy !== null,
    failure,
    setFailure,
  };
}

export type HouseholdStore = ReturnType<typeof useHousehold>;
