"use client";

import { useEffect, useState } from "react";

export interface ProviderOption {
  id: "google" | "apple";
  label: string;
}

/** Google's and Apple's own marks, as their sign-in button rules ask. */
export function ProviderMark({ id }: { id: ProviderOption["id"] }) {
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="20" height="20" className="shrink-0">
      {id === "apple" ? (
        <path
          fill="currentColor"
          d="M17.05 12.54c.03 3.27 2.87 4.36 2.9 4.38-.03.08-.46 1.55-1.5 3.07-.91 1.31-1.85 2.62-3.34 2.65-1.46.03-1.93-.86-3.6-.86-1.67 0-2.19.83-3.57.89-1.44.05-2.53-1.43-3.45-2.74-1.87-2.71-3.3-7.66-1.38-11 1-1.66 2.72-2.72 4.65-2.75 1.42-.03 2.78.94 3.61.94.83 0 2.39-1.16 4.03-.99.68.03 2.62.28 3.88 2.13-.1.06-2.26 1.31-2.23 4.28zM14.62 4.32C15.38 3.4 15.9 2.11 15.76.84c-1.1.05-2.44.74-3.23 1.66-.71.81-1.33 2.11-1.16 3.36 1.22.09 2.47-.62 3.25-1.54z"
        />
      ) : (
        <>
          <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.76h3.57c2.09-1.92 3.27-4.75 3.27-8.09z" />
          <path fill="#34A853" d="M12 23c2.97 0 5.46-.99 7.28-2.66l-3.57-2.76c-.99.66-2.25 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23z" />
          <path fill="#FBBC05" d="M5.84 14.11a6.6 6.6 0 0 1 0-4.22V7.05H2.18a11 11 0 0 0 0 9.9z" />
          <path fill="#EA4335" d="M12 5.36c1.62 0 3.06.56 4.2 1.64l3.15-3.15A10.58 10.58 0 0 0 12 1a11 11 0 0 0-9.82 6.05l3.66 2.84C6.71 7.29 9.14 5.36 12 5.36z" />
        </>
      )}
    </svg>
  );
}

/**
 * The buttons that leave for Google or Apple. Each is a link, so it works without scripts. With
 * them, a tap says what is opening, can't be repeated, and can be cancelled until the page is left.
 */
export function ProviderButtons({ providers, verb, query = "" }: { providers: ProviderOption[]; verb: string; query?: string }) {
  const [opening, setOpening] = useState<string | null>(null);
  useEffect(() => {
    // Coming back with the browser's Back button can show this page as it was left.
    const shown = (event: PageTransitionEvent) => {
      if (event.persisted) setOpening(null);
    };
    window.addEventListener("pageshow", shown);
    return () => window.removeEventListener("pageshow", shown);
  }, []);

  if (opening)
    return (
      <div className="flex flex-col items-start gap-1">
        <p role="status">Opening {opening}…</p>
        <button
          type="button"
          className="link"
          onClick={() => {
            window.stop();
            setOpening(null);
          }}
        >
          Cancel
        </button>
      </div>
    );
  return (
    <div className="flex flex-col gap-3">
      {providers.map(({ id, label }) => {
        const href = `/api/auth/${id}${query}`;
        return (
          <a
            key={id}
            href={href}
            className={`provider provider-${id}`}
            onClick={(event) => {
              if (event.metaKey || event.ctrlKey || event.shiftKey) return;
              event.preventDefault();
              setOpening(label);
              window.location.assign(event.currentTarget.href);
            }}
          >
            <ProviderMark id={id} />
            {verb} {label}
          </a>
        );
      })}
    </div>
  );
}
