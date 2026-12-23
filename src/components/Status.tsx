"use client";

import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useLeafSide, useNotebook } from "@/components/shell/context";
import { buttonClass, Notice } from "@/components/ui";
import type { Failure } from "@/components/useServerState";
import type { Progress } from "@/lib/progress";

interface StatusStore {
  busy: string | null;
  progress: Progress | null;
  failure: Failure | null;
  setFailure: (failure: Failure | null) => void;
}

/** After eight seconds, how long it has been. */
function StillWorking() {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setSeconds((count) => count + 1), 1000);
    return () => clearInterval(timer);
  }, []);
  if (seconds < 8) return null;
  return <p className="text-[13px] text-stone-600">Still working ({seconds} s). A long AI answer can take a few minutes.</p>;
}

function Working({ busy, progress }: { busy: string; progress: Progress | null }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-3">
        <span
          aria-hidden="true"
          data-testid="spinner"
          className="size-5 shrink-0 animate-spin rounded-full border-2 border-stone-300 border-t-emerald-700 motion-reduce:animate-none"
        />
        <p role="status" aria-live="polite">
          {busy}
        </p>
      </div>
      {progress && (
        <>
          <progress
            className="h-2 w-full"
            aria-label="Progress"
            // Half a step short, so the bar isn't full while the last step runs.
            value={progress.step - 0.5}
            max={progress.steps}
          />
          <p aria-live="polite">
            Step {progress.step} of {progress.steps}: {progress.label}
          </p>
        </>
      )}
      <StillWorking />
    </div>
  );
}

/**
 * Progress and failures. The strip sits in normal layout directly above the leaf's bottom actions,
 * and the page above it shrinks to fit. On failure it keeps the actions in view: Try again repeats
 * the same request, Dismiss closes the message and leaves the last saved values as they were.
 */
export function Status({
  store,
  inline = false,
  notice = false,
}: {
  store: StatusStore;
  inline?: boolean;
  notice?: boolean;
}) {
  const { busy, progress, failure, setFailure } = store;
  const notebook = useNotebook();
  const side = useLeafSide();
  if (!busy && !failure) return null;

  const content: ReactNode = busy ? (
    <Working busy={busy} progress={progress} />
  ) : (
    <div className="flex flex-col gap-3">
      {notice ? (
        <Notice tone="bad">{failure!.message}</Notice>
      ) : (
        <p role="alert" className="text-red-700 font-semibold">
          {failure!.message}
        </p>
      )}
      <div className="flex gap-3">
        {failure!.retry && (
          <button type="button" className={buttonClass.secondary} onClick={failure!.retry}>
            Try again
          </button>
        )}
        <button type="button" className={buttonClass.secondary} onClick={() => setFailure(null)}>
          Dismiss
        </button>
      </div>
    </div>
  );

  if (inline) return <div className="strip mx-0">{content}</div>;
  if (!notebook) {
    return <div className="fixed inset-x-0 bottom-0 z-10 border-t border-stone-200 bg-stone-100 p-4">{content}</div>;
  }
  const slot = notebook[side].strip;
  if (!slot) return null;
  return createPortal(<div className="strip">{content}</div>, slot);
}
