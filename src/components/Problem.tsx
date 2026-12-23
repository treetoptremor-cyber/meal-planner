"use client";

import { buttonClass, Notice } from "@/components/ui";

/** A page that couldn't be shown, with a way to try again. */
export function Problem({ retry }: { retry: () => void }) {
  return (
    <div className="page-problem flex flex-col items-start gap-3">
      <span className="wordmark">Déjeuner</span>
      <h1 className="text-[21px]">Something went wrong</h1>
      <Notice tone="bad" role="alert">
        This page couldn&apos;t load. Your saved data is safe. Check your connection and try again.
      </Notice>
      <button type="button" className={`${buttonClass.primary} self-center`} onClick={retry}>
        Try again
      </button>
    </div>
  );
}
