"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { readProgress } from "@/components/readProgress";
import { announceSaved } from "@/components/shell/sync";
import { PROGRESS_TYPE, type Progress, type Report } from "@/lib/progress";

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
  const [progress, setProgress] = useState<Progress | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  // Controls stay disabled until the page can respond and shows current values.
  const [ready, setReady] = useState(false);

  async function request<R>(method: string, target: string, body?: unknown, report?: Report): Promise<R> {
    // A form carries files and sets its own content type.
    const form = body instanceof FormData;
    const headers: Record<string, string> = {};
    if (body !== undefined && !form) headers["Content-Type"] = "application/json";
    if (report) headers.Accept = PROGRESS_TYPE;
    let response: Response;
    try {
      response = await fetch(target, {
        method,
        headers,
        body: body === undefined ? undefined : form ? body : JSON.stringify(body),
      });
    } catch {
      throw Object.assign(new Error("Couldn't reach the app. Check your connection and try again."), { unreachable: true });
    }
    if (response.status === 401) router.push("/login");
    if (report && response.headers.get("content-type")?.startsWith(PROGRESS_TYPE)) {
      const result = await readProgress<R>(response, report);
      if (method !== "GET") announceSaved(target);
      return result;
    }
    const data = await response.json().catch(() => null);
    if (!response.ok || !data) throw Object.assign(new Error(data?.error ?? "Something went wrong. Please try again."), { status: response.status });
    if (method !== "GET") announceSaved(target);
    return data as R;
  }

  /**
   * Runs a task, showing progress. Resolves to null if it failed (the message is in `failure`).
   * "Try again" re-runs only the task, so whatever must follow success belongs inside it.
   */
  function run<R>(working: string, task: () => Promise<R>): Promise<R | null> {
    const attempt = async () => {
      setBusy(working);
      setProgress(null);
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
        setProgress(null);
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

  function save(report: Report | undefined, method: string, target: string, body: unknown, working: string, then?: (next: T) => void) {
    return run(working, async () => {
      const next = await request<T>(method, target, body, report);
      accept(next);
      then?.(next);
      return next;
    });
  }

  /** A request whose answer is the new saved value. `then` also runs if a retry succeeds. */
  const send = (method: string, target: string, body?: unknown, working = "Saving…", then?: (next: T) => void) =>
    save(undefined, method, target, body, working, then);

  /** `send` for long work, showing how far it has got. */
  const sendWithProgress = (method: string, target: string, body: unknown, working: string, then?: (next: T) => void) =>
    save(setProgress, method, target, body, working, then);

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
    sendWithProgress,
    ready,
    busy,
    progress,
    disabled: !ready || busy !== null,
    failure,
    setFailure,
  };
}
