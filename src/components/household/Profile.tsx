"use client";

import Link from "next/link";
import { useState } from "react";
import { buttonClass } from "@/components/ui";
import type { Household, Person } from "@/lib/household/types";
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

export function Profile({ initial }: { initial: Household }) {
  const store = useHousehold(initial);
  const { people } = store.household;
  const [open, setOpen] = useState<number | null>(null);
  const [newName, setNewName] = useState("");

  return (
    <fieldset disabled={store.disabled} className="flex min-w-0 flex-col gap-6 pb-40">
      <h1 className="text-2xl font-semibold">Profile</h1>
      <PendingSuggestions store={store} />
      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-semibold">People</h2>
        {people.length === 0 && <p className="text-stone-600">No one added yet. Add everyone you cook for.</p>}
        {people.map((person) => (
          <div key={person.id} className="rounded-lg border border-stone-300 bg-white">
            <button
              type="button"
              aria-expanded={open === person.id}
              className="flex min-h-14 w-full items-center justify-between gap-3 p-3 text-left"
              onClick={() => setOpen(open === person.id ? null : person.id)}
            >
              <span className="min-w-0">
                <span className="block font-semibold">{person.name}</span>
                <span className="block text-sm text-stone-600">
                  {[person.isPrimary && "Primary", person.hardRules.map((rule) => rule.label).join(", ") || "No hard rules"]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </span>
              <span className="shrink-0 text-emerald-800">{open === person.id ? "Close" : "Edit"}</span>
            </button>
            {open === person.id && <PersonDetails store={store} person={person} />}
          </div>
        ))}
        <AddPerson store={store} value={newName} onChange={setNewName} />
      </section>
      <Kitchen store={store} />
      <Link href="/onboarding" className="inline-flex min-h-11 items-center text-emerald-800 underline">
        Go through setup again
      </Link>
      <Status store={store} />
    </fieldset>
  );
}
