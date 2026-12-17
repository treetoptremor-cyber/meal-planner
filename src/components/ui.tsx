"use client";

import { useEffect, useState, type ReactNode } from "react";

// Shared phone-first controls. Everything tappable is at least 44 px.
// The look (paint, paper, washes) lives in globals.css; see DESIGN.md.

export const buttonClass = {
  primary: "paint-leaf min-h-12 min-w-11 px-5 font-semibold tracking-wide disabled:opacity-55 disabled:saturate-50",
  secondary: "paper-button min-h-11 min-w-11 px-4 font-medium text-stone-800 disabled:opacity-55",
  danger:
    "paper-button min-h-11 min-w-11 px-3 font-medium text-madder-700 !border-madder-200 hover:!border-madder-300 disabled:opacity-55",
};

/** A link that looks like the primary button. */
export const primaryLinkClass = "paint-leaf flex min-h-12 items-center justify-center px-5 font-semibold tracking-wide";

/** A link that looks like a secondary button. */
export const secondaryLinkClass = "paper-button flex min-h-12 items-center justify-center px-4 font-medium text-stone-800";

export const inputClass =
  "min-h-11 w-full min-w-0 rounded-lg border border-stone-300 bg-stone-50 px-3 text-base shadow-[inset_0_1px_2px_rgb(70_52_30/0.06)] transition-colors focus:border-sky-500 focus:bg-white focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-sky-300";

/** A sheet of paper holding one thing. */
export const cardClass = "card p-3";

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="flex min-w-0 flex-col gap-1 font-medium text-stone-800">
      {label}
      {hint && <span className="text-sm font-normal text-stone-600">{hint}</span>}
      {children}
    </label>
  );
}

export function Toggle({
  pressed,
  onClick,
  disabled,
  children,
}: {
  pressed: boolean;
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
      className={`min-h-11 min-w-11 px-3 py-2 text-left font-medium disabled:opacity-55 ${
        pressed
          ? "paper-button !border-leaf-600 !bg-[linear-gradient(170deg,var(--color-leaf-50),var(--color-leaf-100))] text-leaf-900 shadow-[inset_0_0_0_1px_var(--color-leaf-600)]"
          : "paper-button text-stone-800"
      }`}
    >
      {pressed && <span aria-hidden="true">✓ </span>}
      {children}
    </button>
  );
}

/** Asks for a second tap before doing something that can't be undone. */
export function ConfirmButton({ label, confirm, onConfirm }: { label: string; confirm: string; onConfirm: () => void }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => setArmed(false), 5000);
    return () => clearTimeout(timer);
  }, [armed]);
  return (
    <button
      type="button"
      className={`${buttonClass.danger} ${armed ? "!bg-madder-50 !bg-none" : ""}`}
      onClick={() => {
        if (!armed) return setArmed(true);
        setArmed(false);
        onConfirm();
      }}
    >
      {armed ? confirm : label}
    </button>
  );
}

/** For a screen whose data never arrived. Stays after the error message is dismissed. */
export function LoadFailed({ what, disabled, onRetry }: { what: string; disabled: boolean; onRetry: () => void }) {
  return (
    <div className="flex flex-col items-start gap-3">
      <p className="text-stone-600">{what} didn&apos;t load.</p>
      <button type="button" className={buttonClass.primary} disabled={disabled} onClick={onRetry}>
        Load again
      </button>
    </div>
  );
}
