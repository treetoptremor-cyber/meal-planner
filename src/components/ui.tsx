"use client";

import { useEffect, useState, type ReactNode } from "react";

// Shared phone-first controls. Everything tappable is at least 44 px.

export const buttonClass = {
  primary: "min-h-12 min-w-11 rounded-lg bg-emerald-700 px-4 font-semibold text-white disabled:opacity-60",
  secondary:
    "min-h-11 min-w-11 rounded-lg border border-stone-300 bg-white px-4 font-medium disabled:opacity-60",
  danger: "min-h-11 min-w-11 rounded-lg border border-red-300 bg-white px-3 font-medium text-red-700 disabled:opacity-60",
};

export const inputClass = "min-h-11 w-full min-w-0 rounded-lg border border-stone-300 bg-white px-3 text-base";

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="flex min-w-0 flex-col gap-1 font-medium">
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
      className={`min-h-11 min-w-11 rounded-lg border px-3 py-2 text-left font-medium ${
        pressed ? "border-emerald-700 bg-emerald-50 text-emerald-900" : "border-stone-300 bg-white"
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
      className={`${buttonClass.danger} ${armed ? "bg-red-50" : ""}`}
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
