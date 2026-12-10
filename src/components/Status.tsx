"use client";

import { buttonClass } from "@/components/ui";
import type { Failure } from "@/components/useServerState";

interface StatusStore {
  busy: string | null;
  failure: Failure | null;
  setFailure: (failure: Failure | null) => void;
}

/** Progress and errors, pinned to the bottom of the phone screen. */
export function Status({ store }: { store: StatusStore }) {
  const { busy, failure, setFailure } = store;
  if (!busy && !failure) return null;
  return (
    <div className="fixed inset-x-0 bottom-0 z-10 border-t border-stone-300 bg-white p-4">
      <div className="mx-auto max-w-xl">
        {busy ? (
          <p role="status">{busy}</p>
        ) : (
          <div className="flex flex-col gap-3">
            <p role="alert" className="text-red-700">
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
