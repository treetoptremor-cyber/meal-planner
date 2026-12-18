"use client";

import Link from "next/link";
import { useState } from "react";
import { RecordList, RecordView, useRecord } from "@/components/shell/Record";
import { buttonClass, Toggle } from "@/components/ui";
import type { Household, Person } from "@/lib/household/types";
import { DAY_NAMES } from "@/lib/plan/week";
import {
  kitchenBody,
  kitchenDraft,
  KitchenFields,
  tasteDraft,
  TasteFields,
  tastePatch,
  type KitchenDraft,
  type TasteDraft,
} from "./fields";
import { AddPerson, PersonBasics } from "./PersonBasics";
import { AddRules, EMPTY_RULE_DRAFT, LabelNote, PendingSuggestions, RuleList } from "./Rules";
import { Status } from "@/components/Status";
import { useHousehold, type HouseholdStore } from "./useHousehold";

function PersonDetails({ store, person }: { store: HouseholdStore; person: Person }) {
  const [name, setName] = useState<string>();
  const [rule, setRule] = useState(EMPTY_RULE_DRAFT);
  // Shows the saved values until the user starts editing.
  const [edit, setEdit] = useState<TasteDraft>();
  const tastes = edit ?? tasteDraft(person);
  const [saved, setSaved] = useState(false);

  async function saveTastes() {
    const patch = tastePatch(tastes);
    if (!patch.body) return store.setFailure({ message: patch.error });
    await store.send("PATCH", `/api/people/${person.id}`, patch.body, "Saving…", () => {
      // Keeps anything changed since this was sent, e.g. before tapping "Try again".
      setEdit((current) => (current === edit ? undefined : current));
      setSaved(true);
    });
  }

  return (
    <div className="flex flex-col gap-5 border-t border-stone-200 p-3">
      <PersonBasics store={store} person={person} draft={name} onDraft={setName} />
      <section className="flex flex-col gap-3">
        <h3 className="text-lg font-semibold">Hard rules</h3>
        <RuleList store={store} person={person} review removable />
        <LabelNote />
        <AddRules
          store={store}
          person={person}
          draft={rule}
          onDraft={setRule}
          // One call for whatever isn't cached; none for rules seen before.
          onAdded={() => void store.suggest()}
        />
      </section>
      <section className="flex flex-col gap-3">
        <h3 className="text-lg font-semibold">Tastes and targets</h3>
        <TasteFields
          draft={tastes}
          onChange={(draft) => {
            setEdit(draft);
            setSaved(false);
          }}
        />
        <button type="button" className={buttonClass.primary} onClick={() => void saveTastes()}>
          Save tastes for {person.name}
        </button>
        {saved && !edit && <p role="status">Saved.</p>}
      </section>
    </div>
  );
}

function Kitchen({ store }: { store: HouseholdStore }) {
  const [edit, setEdit] = useState<KitchenDraft>();
  const draft = edit ?? kitchenDraft(store.household.settings);
  const [saved, setSaved] = useState(false);
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-xl font-semibold">Kitchen and units</h2>
      <KitchenFields
        draft={draft}
        onChange={(next) => {
          setEdit(next);
          setSaved(false);
        }}
      />
      <button
        type="button"
        className={buttonClass.primary}
        onClick={() =>
          void store.send("PUT", "/api/settings", kitchenBody(draft), "Saving…", () => {
            setEdit((current) => (current === edit ? undefined : current));
            setSaved(true);
          })
        }
      >
        Save kitchen settings
      </button>
      {saved && !edit && <p role="status">Saved.</p>}
    </section>
  );
}

/** The weekdays a lunch of its own has to travel. Each tap saves. */
function PackedLunches({ store }: { store: HouseholdStore }) {
  const chosen = store.household.settings.packedLunchDays;
  const toggle = (day: number) =>
    void store.send("PUT", "/api/settings", {
      packedLunchDays: chosen.includes(day) ? chosen.filter((other) => other !== day) : [...chosen, day],
    });
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-xl font-semibold">Packed lunches</h2>
      <p className="text-stone-600">
        Pick the days lunch comes with you. On those days a lunch of its own is a prep bowl or something that packs well, and
        leftovers come from a dinner that keeps.
      </p>
      <fieldset className="min-w-0">
        <legend className="sr-only">Packed lunch days</legend>
        <div className="grid grid-cols-2 gap-2">
          {DAY_NAMES.map((name, day) => (
            <Toggle key={name} pressed={chosen.includes(day)} onClick={() => toggle(day)}>
              {name}
            </Toggle>
          ))}
        </div>
      </fieldset>
    </section>
  );
}

function PersonRow({ store, person }: { store: HouseholdStore; person: Person }) {
  const [open, setOpen] = useRecord(String(person.id));
  return (
    <div className="rounded-lg border border-stone-300 bg-white">
      <button
        type="button"
        aria-expanded={open}
        className="flex min-h-14 w-full items-center justify-between gap-3 p-3 text-left"
        onClick={() => setOpen(!open)}
      >
        <span className="min-w-0">
          <span className="block font-semibold">{person.name}</span>
          <span className="block text-sm text-stone-600">
            {[person.isPrimary && "Primary", person.hardRules.map((rule) => rule.label).join(", ") || "No hard rules"]
              .filter(Boolean)
              .join(" · ")}
          </span>
        </span>
        <span className="shrink-0 text-emerald-800">{open ? "Close" : "Edit"}</span>
      </button>
      <RecordView open={open} title={person.name}>
        <fieldset disabled={store.disabled} className="min-w-0">
          <PersonDetails store={store} person={person} />
        </fieldset>
      </RecordView>
    </div>
  );
}

export function Profile({ initial }: { initial: Household }) {
  const store = useHousehold(initial);
  const { people } = store.household;
  const [newName, setNewName] = useState("");

  return (
    <fieldset disabled={store.disabled} className="flex min-w-0 flex-col gap-6 pb-4">
      <h1 className="text-2xl font-semibold">Profile</h1>
      <PendingSuggestions store={store} />
      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-semibold">People</h2>
        {people.length === 0 && <p className="text-stone-600">No one added yet. Add everyone you cook for.</p>}
        <RecordList
          title="Profile"
          firstId={people[0] ? String(people[0].id) : null}
          empty={
            <div className="flex flex-col items-start gap-3">
              <h2 className="text-[22px]">Who do you cook for?</h2>
              <p className="text-stone-600">Add each person on the left. Their rules and tastes open here.</p>
            </div>
          }
        >
          {people.map((person) => (
            <PersonRow key={person.id} store={store} person={person} />
          ))}
        </RecordList>
        <AddPerson store={store} value={newName} onChange={setNewName} />
      </section>
      <Kitchen store={store} />
      <PackedLunches store={store} />
      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-semibold">Save button</h2>
        <p className="text-stone-600">Saves the recipe you&apos;re reading, from your own browser. You can also make a new save key there.</p>
        <div>
          <Link href="/library/save-button" className={`${buttonClass.secondary} inline-flex items-center`}>
            Set up the save button
          </Link>
        </div>
      </section>
      <Link href="/onboarding" className="inline-flex min-h-11 items-center text-emerald-800 underline">
        Go through setup again
      </Link>
      <Status store={store} />
    </fieldset>
  );
}
