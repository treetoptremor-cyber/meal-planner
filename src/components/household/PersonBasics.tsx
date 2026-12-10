"use client";

import { buttonClass, ConfirmButton, inputClass, Toggle } from "@/components/ui";
import { LIMITS, type Person } from "@/lib/household/types";
import type { HouseholdStore } from "./useHousehold";

/** Rename, choose the primary person, or remove. */
export function PersonBasics({
  store,
  person,
  draft,
  onDraft,
}: {
  store: HouseholdStore;
  person: Person;
  /** Unsaved name, if the user is editing it. */
  draft: string | undefined;
  onDraft: (name: string | undefined) => void;
}) {
  const name = draft ?? person.name;
  const url = `/api/people/${person.id}`;
  return (
    <div className="flex flex-col gap-2">
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void store.send("PATCH", url, { name }, "Saving…", () => onDraft(undefined));
        }}
      >
        <input
          aria-label={`Name of ${person.name}`}
          className={inputClass}
          value={name}
          maxLength={LIMITS.nameLength}
          onChange={(event) => onDraft(event.target.value)}
        />
        {name !== person.name && (
          <button type="submit" className={`${buttonClass.secondary} shrink-0`}>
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
}: {
  store: HouseholdStore;
  value: string;
  onChange: (name: string) => void;
}) {
  return (
    <form
      className="flex items-end gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (value.trim()) void store.send("POST", "/api/people", { name: value }, "Saving…", () => onChange(""));
      }}
    >
      <label className="flex min-w-0 flex-1 flex-col gap-1 font-medium">
        Add a person
        <input
          className={inputClass}
          value={value}
          placeholder="Name"
          maxLength={LIMITS.nameLength}
          onChange={(event) => onChange(event.target.value)}
        />
      </label>
      <button type="submit" className={buttonClass.secondary}>
        Add
      </button>
    </form>
  );
}
