"use client";

import {
  cloneElement,
  isValidElement,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import type { DishNumber } from "@/art";
import { buttonClass, inputClass } from "@/components/classes";
import { Dish } from "@/components/Painting";
import { Icon } from "@/components/shell/Icons";
import { useLeafSide, useNotebook } from "@/components/shell/context";

// Shared phone-first controls, after the design guide's "Fields, feedback and sheets".
// Everything tappable is at least 44 px, input text is 16 px and help text 13 px.

export { buttonClass, inputClass };

type ControlProps = { id?: string; "aria-invalid"?: boolean; "aria-describedby"?: string };

/**
 * A label above the control, optional help text under the label, and an error under the field.
 * An error is announced when it appears and marks the control invalid, so a screen reader hears it
 * and `focusFirstInvalid` can find it.
 */
export function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint?: string;
  error?: string | null;
  children: ReactNode;
}) {
  const errorId = useId();
  const control = isValidElement<ControlProps>(children)
    ? cloneElement(children as ReactElement<ControlProps>, {
        ...(error ? { "aria-invalid": true, "aria-describedby": errorId } : {}),
      })
    : children;
  return (
    <div className="flex min-w-0 flex-col">
      <label className="field-label">
        {label}
        {hint && <span className="field-help">{hint}</span>}
        {control}
      </label>
      {error && (
        <p id={errorId} role="alert" className="field-error">
          {error}
        </p>
      )}
    </div>
  );
}

/** The problems left once one field has been edited. */
export function without<T extends object>(problems: T, key: keyof T): T {
  const rest = { ...problems };
  delete rest[key];
  return rest;
}

/** Moves focus to the first field inside `root` that is marked invalid. Call it after a failed check. */
export function focusFirstInvalid(root: ParentNode | null | undefined): boolean {
  const field = root?.querySelector<HTMLElement>('[aria-invalid="true"]');
  field?.focus();
  return Boolean(field);
}

/** A choice that shows when it is pressed: by its fill, by a tick, and with aria-pressed. */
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
    <button type="button" aria-pressed={pressed} disabled={disabled} onClick={onClick} className="chip">
      {pressed && <span aria-hidden="true">✓ </span>}
      {children}
    </button>
  );
}

/** A coloured edge and explicit words: ochre for estimates and warnings, madder for failure and allergy risk. */
export function Notice({
  tone = "warning",
  children,
  role,
}: {
  tone?: "warning" | "bad" | "good";
  children: ReactNode;
  role?: "alert" | "status" | "note";
}) {
  const className = tone === "bad" ? "notice notice-bad" : tone === "good" ? "notice notice-good" : "notice";
  return (
    <div className={className} role={role ?? (tone === "bad" ? "alert" : "note")}>
      {children}
    </div>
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
      className={`link danger ${armed ? "font-bold" : ""}`}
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

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

/**
 * A sheet that rises over the notebook. It dims and blocks both pages, is at most 93% of the screen
 * tall and scrolls inside. Focus moves in on open, Tab stays inside, and Escape or Close hands focus
 * back to what opened it. The page underneath is never touched, so its scroll position stays.
 */
export function Sheet({
  open,
  onClose,
  title,
  kicker,
  focusKey,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  kicker?: string;
  /** Changes when the sheet swaps its contents, which takes focus back to the sheet. */
  focusKey?: string;
  children: ReactNode;
}) {
  const notebook = useNotebook();
  const side = useLeafSide();
  const book = notebook?.book ?? null;
  const dialog = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const titleId = useId();
  const onCloseRef = useRef(onClose);
  useLayoutEffect(() => {
    onCloseRef.current = onClose;
  });

  // Remember what opened it before focus moves.
  useLayoutEffect(() => {
    if (!open) return;
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }, [open]);

  // Focus moves in on open, and again when the sheet swaps what it shows (what had focus is gone).
  useEffect(() => {
    if (open) dialog.current?.focus({ preventScroll: true });
  }, [open, focusKey]);

  useEffect(() => {
    if (!open) return;
    // Everything behind the sheet stops taking focus, clicks and screen-reader attention.
    const overlay = dialog.current?.parentElement;
    const covered = [...(book ?? document.body).querySelectorAll<HTMLElement>(
      ":scope > .leaf, :scope > .sheet-overlay, :scope > .book",
    )].filter((node) => node !== overlay && !node.inert);
    covered.forEach((leaf) => leaf.setAttribute("inert", ""));
    // When what had focus is replaced (a sheet that swaps its contents), focus falls to the page.
    // Escape and Tab still belong to the sheet then.
    const lost = (event: globalThis.KeyboardEvent) => {
      const box = dialog.current;
      if (!box || box.closest("[inert]") || box.contains(document.activeElement)) return;
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
      } else if (event.key === "Tab") {
        event.preventDefault();
        const first = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].find((element) => element.getClientRects().length > 0);
        (first ?? box).focus();
      }
    };
    document.addEventListener("keydown", lost);
    return () => {
      document.removeEventListener("keydown", lost);
      covered.forEach((leaf) => leaf.removeAttribute("inert"));
      const back = opener.current;
      if (back?.isConnected) back.focus({ preventScroll: true });
    };
  }, [open, book]);

  if (!open || typeof document === "undefined") return null;

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (!dialog.current?.contains(event.target as Node)) return;
    if (event.key === "Escape") {
      event.stopPropagation();
      onCloseRef.current();
      return;
    }
    if (event.key !== "Tab") return;
    const focusable = [...dialog.current!.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
      (element) => element.getClientRects().length > 0,
    );
    if (!focusable.length) return event.preventDefault();
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || active === dialog.current)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  }

  return createPortal(
    <div
      className="sheet-overlay"
      data-side={side}
      data-fixed={book ? undefined : "true"}
      onMouseDown={(event) => event.target === event.currentTarget && onCloseRef.current()}
    >
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="sheet"
        onKeyDown={onKeyDown}
      >
        <button type="button" className="sheet-close" aria-label="Close" onClick={() => onCloseRef.current()}>
          <Icon name="close" size={20} />
        </button>
        {kicker && <span className="kicker max-w-[85%]">{kicker}</span>}
        <h2 id={titleId} className="mb-4 mr-8 mt-1 text-[29px] leading-[1.1]">
          {title}
        </h2>
        {children}
      </div>
    </div>,
    book ?? document.body,
  );
}

/**
 * The title block at the top of a page: a kicker, a serif title and a small painting at the right,
 * over a hairline. `level` 1 is for the page's own heading.
 */
export function PageHead({
  kicker,
  title,
  dish,
  children,
  level = 1,
}: {
  kicker?: string;
  title: string;
  dish?: DishNumber;
  children?: ReactNode;
  level?: 1 | 2;
}) {
  const Heading = level === 1 ? "h1" : "h2";
  return (
    <header className={`page-head ${dish ? "" : "plain"}`}>
      <div>
        {kicker && <span className="kicker">{kicker}</span>}
        <Heading>{title}</Heading>
        {children}
      </div>
      {dish && <Dish n={dish} size={110} />}
    </header>
  );
}

/** A row of small text links, as the handoff's actions under an open record. */
export function Tools({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <div className="tools" role={label ? "group" : undefined} aria-label={label}>
      {children}
    </div>
  );
}

/** A small text-link button. */
export function ToolButton({
  children,
  onClick,
  disabled,
  danger,
  type = "button",
  "aria-label": label,
  "aria-expanded": expanded,
}: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  danger?: boolean;
  type?: "button" | "submit";
  "aria-label"?: string;
  "aria-expanded"?: boolean;
}) {
  return (
    <button
      type={type}
      className={`link ${danger ? "danger" : ""} disabled:opacity-50 disabled:no-underline`}
      disabled={disabled}
      onClick={onClick}
      aria-label={label}
      aria-expanded={expanded}
    >
      {children}
    </button>
  );
}

/** One of a set of choices, shown as a segmented control. Only one can be pressed. */
export function Segment({
  value,
  options,
  onChange,
  label,
  disabled,
}: {
  value: string;
  options: readonly { value: string; label: string }[];
  onChange: (value: string) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <div role="group" aria-label={label} className="segment">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={value === option.value}
          disabled={disabled}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
