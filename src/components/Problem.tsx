"use client";

import { buttonClass } from "@/components/ui";

/** A page that couldn't be shown, with a way to try again. */
export function Problem({ retry }: { retry: () => void }) {
  return (
    <div className="flex flex-col items-start gap-3">
      <h1 className="text-2xl font-semibold">Something went wrong</h1>
      <p role="alert">This page couldn&apos;t load. Your saved data is safe. Check your connection and try again.</p>
      <button type="button" className={buttonClass.primary} onClick={retry}>
        Try again
      </button>
    </div>
  );
}
