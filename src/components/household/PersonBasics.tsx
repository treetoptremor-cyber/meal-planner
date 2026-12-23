"use client";

import { ConfirmButton, Field, inputClass, Toggle } from "@/components/ui";
import { LIMITS, type Person } from "@/lib/household/types";
import { useState } from "react";
import type { HouseholdStore } from "./useHousehold";

/** Rename, choose the primary person, or remove. */
export function PersonBasics({
  store,
  person,
  draft,
  onDraft,
  error,
}: {
  store: HouseholdStore;
  person: Person;
  /** Unsaved name, if the user is editing it. */
  draft: string | undefined;
  onDraft: (name: string | undefined) => void;
  /** What a form this sits in found wrong with the name. */
  error?: string;
}) {
  const [refused, setRefused] = useState<string>();
  const name = draft ?? person.name;
  const url = `/api/people/${person.id}`;
  return (
    <div className="flex flex-col gap-2">
      <form
        className="flex flex-col gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (!name.trim()) {
            setRefused("Enter a name.");
            return event.currentTarget.querySelector("input")?.focus();
          }
          void store.send("PATCH", url, { name }, "Saving…", () => onDraft(undefined));
        }}
      >
        <Field label="Name" error={error ?? refused}>
          <input
            aria-label={`Name of ${person.name}`}
            className={inputClass}
            value={name}
            maxLength={LIMITS.nameLength}
            onChange={(event) => {
              setRefused(undefined);
              onDraft(event.target.value);
            }}
          />
        </Field>
        {name !== person.name && (
          <button type="submit" className="link shrink-0 min-w-14 justify-center">
            Save
          </button>
        )}
      </form>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Toggle pressed={person.isPrimary} onClick={() => void store.send("PATCH", url, { isPrimary: true })}>
          {person.isPrimary ? "Primary person" : `Make ${person.name} primary`}
        </Toggle>
        {store.household.people.length > 1 && (
          <ConfirmButton
            label={`Remove ${person.name}`}
            confirm={`Tap again to remove ${person.name}`}
            onConfirm={() => void store.send("DELETE", url)}
          />
        )}
      </div>
    </div>
  );
}

export function AddPerson({
  store,
  value,
  onChange,
  heading = true,
}: {
  store: HouseholdStore;
  value: string;
  onChange: (name: string) => void;
  heading?: boolean;
}) {
  return (
    <form
      className="flex flex-col"
      onSubmit={(event) => {
        event.preventDefault();
        if (value.trim()) void store.send("POST", "/api/people", { name: value }, "Saving…", () => onChange(""));
      }}
    >
      {heading && <h2 className="section-head">Add a person</h2>}
      <Field label="Name">
        <input
          aria-label="Add a person"
          className={inputClass}
          value={value}
          maxLength={LIMITS.nameLength}
          onChange={(event) => onChange(event.target.value)}
        />
      </Field>
      <div className="tools mt-2">
        <button type="submit" className="link">
          Add
        </button>
      </div>
    </form>
  );
}
