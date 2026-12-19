"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { ActionBar } from "@/components/shell/ActionBar";
import { readNumber } from "@/lib/number-input";
import { Status } from "@/components/Status";
import {
  buttonClass,
  ConfirmButton,
  Field,
  focusFirstInvalid,
  inputClass,
  LoadFailed,
  Notice,
  PageHead,
  Sheet,
  Toggle,
} from "@/components/ui";
import type { Failure } from "@/components/useServerState";

/**
 * The shared controls: fields with a label above and an error below, chips, notices, the saving
 * strip in each of its states, a failed first read, and a sheet whose edit Cancel throws away.
 */
export function Controls() {
  const form = useRef<HTMLFormElement>(null);
  const [name, setName] = useState("Alex");
  const [guests, setGuests] = useState("0");
  const [errors, setErrors] = useState<{ name?: string; guests?: string }>({});
  const [day, setDay] = useState(1);
  const [strip, setStrip] = useState<"idle" | "busy" | "failed">("idle");
  const [failure, setFailure] = useState<Failure | null>(null);
  const [sheet, setSheet] = useState(false);
  const [draft, setDraft] = useState("");
  const [note, setNote] = useState("Pack the dressing separately.");

  const submit = () => {
    const next: typeof errors = {};
    if (!name.trim()) next.name = "Enter a name.";
    const count = readNumber(guests, { what: "the number of guests", allowZero: true, max: 20, whole: true });
    if ("error" in count) next.guests = count.error;
    setErrors(next);
    // Focus moves once the errors have drawn.
    if (Object.keys(next).length) setTimeout(() => focusFirstInvalid(form.current), 0);
  };

  return (
    <div className="flex flex-col gap-4 pb-4">
      <PageHead kicker="This Week" title="Fields and controls" dish={1} />
      <form
        ref={form}
        noValidate
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <Field label="Name" error={errors.name}>
          <input className={inputClass} value={name} onChange={(event) => setName(event.target.value)} />
        </Field>
        <Field label="Your note">
          <textarea className={inputClass} rows={3} value={note} onChange={(event) => setNote(event.target.value)} />
        </Field>
        <Field label="Search">
          <input type="search" className={inputClass} placeholder="Name, ingredient or tag" />
        </Field>
        <div className="flex items-end gap-2">
          <div className="min-w-0 flex-1">
            <Field label="Guests" hint="A whole number, from 0 to 20." error={errors.guests}>
              <input
                className={inputClass}
                inputMode="numeric"
                value={guests}
                onChange={(event) => setGuests(event.target.value)}
              />
            </Field>
          </div>
          {[-1, 1].map((step) => {
            const next = Number(guests) + step;
            return (
              <button
                type="button"
                key={step}
                className="counter-button"
                aria-label={step < 0 ? "Subtract one" : "Add one"}
                disabled={!Number.isInteger(next) || next < 0 || next > 20}
                onClick={() => {
                  setGuests(String(next));
                  setErrors({ ...errors, guests: undefined });
                }}
              >
                {step < 0 ? "−" : "+"}
              </button>
            );
          })}
        </div>
        <div role="group" aria-label="Day" className="flex flex-wrap gap-2">
          {["Monday", "Tuesday", "Wednesday"].map((label, index) => (
            <Toggle key={label} pressed={day === index} onClick={() => setDay(index)}>
              {label}
            </Toggle>
          ))}
        </div>
        <div className="flex justify-center">
          <button type="submit" className={buttonClass.primary}>
            Save changes
          </button>
        </div>
      </form>

      <section className="flex min-h-[100svh] flex-col gap-4" aria-label="Warnings and errors">
        <PageHead kicker="This Week" title="Warnings and errors" dish={1} />
        <Notice tone="warning">Not counted: lemon dressing.</Notice>
        <Notice tone="bad">Something went wrong. Please try again.</Notice>
        <Notice tone="bad">
          <b>Always check labels</b>
        </Notice>
        <Notice tone="bad">Not safe for Alex.</Notice>
        <Notice tone="good">Saved.</Notice>

        <LoadFailed what="The plan" disabled={false} onRetry={() => {}} />

        <div className="flex flex-wrap gap-2">
          <button type="button" className={buttonClass.secondary} onClick={() => setStrip("busy")}>
            Show saving
          </button>
          <button
            type="button"
            className={buttonClass.secondary}
            onClick={() => {
              setStrip("failed");
              setFailure({ message: "Couldn't save the portion. Try again.", retry: () => setStrip("busy") });
            }}
          >
            Show a failure
          </button>
          <button type="button" className={buttonClass.secondary} onClick={() => setStrip("idle")}>
            Clear
          </button>
          <ConfirmButton label="Delete" confirm="Tap again to delete" onConfirm={() => {}} />
          <button type="button" className={buttonClass.secondary} onClick={() => setSheet(true)}>
            Edit in a sheet
          </button>
        </div>
      </section>
      <Sheet
        open={sheet}
        onClose={() => {
          // Cancel and Close throw an unsaved edit away.
          setSheet(false);
          setDraft("");
        }}
        kicker="This Week"
        title="Edit the note"
      >
        <Field label="Note">
          <input className={inputClass} value={draft || note} onChange={(event) => setDraft(event.target.value)} />
        </Field>
        <div className="mt-4 flex justify-center gap-3">
          <button
            type="button"
            className={buttonClass.secondary}
            onClick={() => {
              setSheet(false);
              setDraft("");
            }}
          >
            Cancel
          </button>
          <button
            type="button"
            className={buttonClass.primary}
            onClick={() => {
              setNote(draft || note);
              setDraft("");
              setSheet(false);
            }}
          >
            Save note
          </button>
        </div>
      </Sheet>

      <ActionBar>
        <Link className="link" href="/">
          This Week
        </Link>
        <Link className="link" href="/plan">
          Plan my week
        </Link>
      </ActionBar>
      <Status
        store={{
          busy: strip === "busy" ? "Saving…" : null,
          progress: null,
          failure: strip === "failed" ? failure : null,
          setFailure: () => setStrip("idle"),
        }}
      />
    </div>
  );
}
