"use client";

import { useEffect, useState } from "react";
import { buttonClass } from "@/components/ui";
import type { Failure } from "@/components/useServerState";
import type { Progress } from "@/lib/progress";

interface StatusStore {
  busy: string | null;
  progress: Progress | null;
  failure: Failure | null;
  setFailure: (failure: Failure | null) => void;
}

/** Reassurance once a wait gets long. */
function StillWorking() {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setSeconds((count) => count + 1), 1000);
    return () => clearInterval(timer);
  }, []);
  if (seconds < 8) return null;
  return <p className="text-sm text-stone-600">Still working ({seconds} s). A long AI answer can take a few minutes.</p>;
}

function Working({ busy, progress }: { busy: string; progress: Progress | null }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-3">
        <span
          aria-hidden="true"
          data-testid="spinner"
          className="size-5 shrink-0 animate-spin rounded-full border-[2.5px] border-stone-300 border-t-leaf-600 border-r-ochre-400 motion-reduce:animate-none"
        />
        <p role="status">{busy}</p>
      </div>
      {progress && (
        <>
          <progress
            className="h-2 w-full accent-leaf-700"
            aria-label="Progress"
            // Half a step short, so the bar isn't full while the last step runs.
            value={progress.step - 0.5}
            max={progress.steps}
          />
          <p className="text-sm" aria-live="polite">
            Step {progress.step} of {progress.steps}: {progress.label}
          </p>
        </>
      )}
      <StillWorking />
    </div>
  );
}

/** Progress and errors, pinned to the bottom of the phone screen. */
export function Status({ store }: { store: StatusStore }) {
  const { busy, progress, failure, setFailure } = store;
  if (!busy && !failure) return null;
  return (
    <div className="fixed inset-x-0 bottom-0 z-10 border-t border-stone-300/80 bg-stone-50/92 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-[0_-10px_30px_-18px_rgb(70_52_30/0.45)] backdrop-blur-md">
      <div className="mx-auto max-w-xl">
        {busy ? (
          <Working busy={busy} progress={progress} />
        ) : (
          <div className="flex flex-col gap-3">
            <p role="alert" className="text-madder-700">
              {failure!.message}
            </p>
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
        )}
      </div>
    </div>
  );
}
