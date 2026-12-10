"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

export interface Failure {
  message: string;
  retry?: () => void;
}

/** A value as last saved on the server (read from `url`), plus one-at-a-time requests. */
export function useServerState<T>(initial: T, url: string) {
  const router = useRouter();
  const [value, setValue] = useState(initial);
  const latest = useRef(initial);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const [busy, setBusy] = useState<string | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  // Controls stay disabled until the page can respond and shows current values.
  const [ready, setReady] = useState(false);

  async function request<R>(method: string, target: string, body?: unknown): Promise<R> {
    // A form carries files and sets its own content type.
    const form = body instanceof FormData;
    let response: Response;
    try {
      response = await fetch(target, {
        method,
        headers: body === undefined || form ? undefined : { "Content-Type": "application/json" },
        body: body === undefined ? undefined : form ? body : JSON.stringify(body),
      });
    } catch {
      throw new Error("Couldn't reach the app. Check your connection and try again.");
    }
    if (response.status === 401) router.push("/login");
    const data = await response.json().catch(() => null);
    if (!response.ok || !data) throw new Error(data?.error ?? "Something went wrong. Please try again.");
    return data as R;
  }

  /**
   * Runs a task, showing progress. Resolves to null if it failed (the message is in `failure`).
   * "Try again" re-runs only the task, so whatever must follow success belongs inside it.
   */
  function run<R>(working: string, task: () => Promise<R>): Promise<R | null> {
    const attempt = async () => {
      setBusy(working);
      setFailure(null);
      try {
        return await task();
      } catch (error) {
        setFailure({
          message: error instanceof Error ? error.message : "Something went wrong. Please try again.",
          retry: () => void run(working, task),
        });
        return null;
      } finally {
        setBusy(null);
      }
    };
    const result = queue.current.then(attempt);
    queue.current = result;
    return result;
  }

  /** Shows a value the server has just returned, for tasks that call `request` themselves. */
  function accept(next: T) {
    latest.current = next;
    setValue(next);
  }

  /** A request whose answer is the new saved value. `then` also runs if a retry succeeds. */
  const send = (method: string, target: string, body?: unknown, working = "Saving…", then?: (next: T) => void) =>
    run(working, async () => {
      const next = await request<T>(method, target, body);
      accept(next);
      then?.(next);
      return next;
    });

  // Going Back can show a page the browser kept from earlier, so fetch the saved values again.
  useEffect(() => {
    // The empty label keeps this quiet: controls are disabled, with no progress bar.
    void send("GET", url, undefined, "").then(() => setReady(true));
    // Once per visit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return {
    value,
    /** The newest value, for use after an `await`. */
    latest,
    request,
    accept,
    run,
    send,
    ready,
    busy,
    disabled: !ready || busy !== null,
    failure,
    setFailure,
  };
}
