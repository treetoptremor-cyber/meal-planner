"use client";

import Link from "next/link";
import { useState } from "react";
import { ActionBar } from "@/components/shell/ActionBar";
import { useNotebook, useSpread } from "@/components/shell/context";
import { RecordView } from "@/components/shell/Record";
import { RecordRow } from "@/components/shell/RecordRow";
import { Icon } from "@/components/shell/Icons";
import { buttonClass, focusFirstInvalid, Toggle, PageHead, Notice, without } from "@/components/ui";
import type { Household, Person } from "@/lib/household/types";
import { DAY_NAMES } from "@/lib/plan/week";
import {
  kitchenBody,
  kitchenDraft,
  KitchenFields,
  kitchenProblem,
  tasteDraft,
  TasteFields,
  tastePatch,
  type KitchenDraft,
  type TasteDraft,
  type KitchenProblems,
  type TargetProblems,
} from "./fields";
import { Account, accountDetail, type AccountView } from "./Account";
import { AddPerson, PersonBasics } from "./PersonBasics";
import { AddRules, EMPTY_RULE_DRAFT, LabelNote, PendingSuggestions, RuleList, TermList } from "./Rules";
import { Status } from "@/components/Status";
import { useHousehold, type HouseholdStore } from "./useHousehold";

type Section = "person" | "rules" | "tastes" | "blocked";
type View = { page: Section; person: number; rule?: string } | { page: "add" | "kitchen" | "packed" | "account" };

function PersonDetails({
  store,
  person,
  view,
  open,
  close,
}: {
  store: HouseholdStore;
  person: Person;
  view: View;
  open: (view: View) => void;
  close: () => void;
}) {
  const [name, setName] = useState<string>();
  const [rule, setRule] = useState(EMPTY_RULE_DRAFT);
  const [edit, setEdit] = useState<TasteDraft>();
  const [problems, setProblems] = useState<TargetProblems>({});
  const [saved, setSaved] = useState(false);
  const tastes = edit ?? tasteDraft(person);
  // With two pages the list of people is beside, so nothing here leads back to it.
  const spread = useSpread();
  const visit = (page: Section, key?: string) => open({ page, person: person.id, rule: key });
  const back = spread ? <span /> : (
    <button type="button" className="link" onClick={close}>
      Profile
    </button>
  );

  async function saveTastes() {
    const patch = tastePatch(tastes);
    setProblems(patch.problems ?? {});
    if (patch.problems) {
      requestAnimationFrame(() => focusFirstInvalid(document));
      return;
    }
    await store.send("PATCH", `/api/people/${person.id}`, patch.body, "Saving…", () => {
      setEdit((current) => (current === edit ? undefined : current));
      setSaved(true);
    });
  }

  if (view.page === "tastes")
    return (
      <>
        <PageHead kicker={person.name} title="Tastes and targets" dish={4} />
        {saved && !edit && (
          <Notice tone="good" role="status">
            Saved.
          </Notice>
        )}
        <TasteFields
          draft={tastes}
          problems={problems}
          onChange={(next, edited) => {
            if (edited) setProblems((current) => without(current, edited));
            setEdit(next);
            setSaved(false);
          }}
        />
        <ActionBar>
          {back}
          <button type="button" disabled={store.disabled} className={buttonClass.primary} onClick={() => void saveTastes()}>
            Save tastes for {person.name}
          </button>
        </ActionBar>
      </>
    );
  const blocked = view.page === "blocked" && person.hardRules.find((item) => item.key === view.rule);
  if (blocked)
    return (
      <>
        <PageHead kicker={person.name} title="Foods blocked" dish={3} />
        <h2 className="section-head">{blocked.label}</h2>
        <p className="field-help mb-3">{blocked.terms.length} foods blocked</p>
        <TermList store={store} person={person} rule={blocked} />
        <LabelNote />
        <button type="button" className="link" onClick={() => visit("rules")}>
          Hide list
        </button>
        {!spread && <ActionBar>{back}</ActionBar>}
      </>
    );
  if (view.page === "rules" || view.page === "blocked")
    return (
      <>
        <PageHead kicker={person.name} title="Hard rules" dish={3} />
        <h2 className="section-head">{person.name}’s rules</h2>
        <PendingSuggestions store={store} />
        <AddRules store={store} person={person} draft={rule} onDraft={setRule} onAdded={() => void store.suggest()} />
        <RuleList store={store} person={person} review removable onReview={(key) => visit("blocked", key)} />
        <LabelNote />
        {!spread && <ActionBar>{back}</ActionBar>}
      </>
    );
  return (
    <>
      <PageHead kicker="People" title={person.name} dish={4} />
      <PersonBasics store={store} person={person} draft={name} onDraft={setName} />
      <div className="record-index">
        <RecordRow
          title="Hard rules"
          detail={
            person.hardRules.map((item) => `${item.label} · ${item.terms.length} foods blocked`).join(", ") ||
            "No hard rules"
          }
          onOpen={() => visit("rules")}
        />
        <RecordRow title="Tastes and targets" onOpen={() => visit("tastes")} />
        {!spread && <RecordRow title="Close" onOpen={close} />}
      </div>
    </>
  );
}

function Kitchen({ store, close }: { store: HouseholdStore; close: () => void }) {
  const [edit, setEdit] = useState<KitchenDraft>();
  const draft = edit ?? kitchenDraft(store.household.settings);
  const [saved, setSaved] = useState(false);
  const [problems, setProblems] = useState<KitchenProblems>({});
  const spread = useSpread();
  function save() {
    const wrong = kitchenProblem(draft);
    setProblems(wrong ?? {});
    if (wrong) {
      requestAnimationFrame(() => focusFirstInvalid(document));
      return;
    }
    void store.send("PUT", "/api/settings", kitchenBody(draft), "Saving…", () => {
      setEdit((current) => (current === edit ? undefined : current));
      setSaved(true);
    });
  }
  return (
    <>
      <PageHead kicker="Profile" title="Kitchen and units" dish={3} />
      {saved && !edit && (
        <Notice tone="good" role="status">
          Saved.
        </Notice>
      )}
      <KitchenFields
        draft={draft}
        problems={problems}
        onChange={(next, edited) => {
          if (edited) setProblems((current) => without(current, edited));
          setEdit(next);
          setSaved(false);
        }}
      />
      <ActionBar>
        {spread ? <span /> : (
          <button type="button" className="link" onClick={close}>
            Profile
          </button>
        )}
        <button type="button" className={buttonClass.primary} disabled={store.disabled} onClick={save}>
          Save kitchen settings
        </button>
      </ActionBar>
    </>
  );
}

function PackedLunches({ store }: { store: HouseholdStore }) {
  const chosen = store.household.settings.packedLunchDays;
  const toggle = (day: number) =>
    void store.send("PUT", "/api/settings", {
      packedLunchDays: chosen.includes(day) ? chosen.filter((other) => other !== day) : [...chosen, day],
    });
  return (
    <>
      <PageHead kicker="Profile" title="Packed lunches" dish={3} />
      <p>
        Pick the days lunch comes with you. On those days a lunch of its own is a prep bowl or something that packs well, and
        leftovers come from a dinner that keeps.
      </p>
      <fieldset className="mt-4 flex flex-wrap gap-2">
        <legend className="sr-only">Packed lunch days</legend>
        {DAY_NAMES.map((name, day) => (
          <Toggle key={name} pressed={chosen.includes(day)} onClick={() => toggle(day)}>
            {name}
          </Toggle>
        ))}
      </fieldset>
    </>
  );
}

export function Profile({ initial, account, showAccount }: { initial: Household; account: AccountView; showAccount: boolean }) {
  const store = useHousehold(initial);
  const { people, settings } = store.household;
  const notebook = useNotebook();
  const spread = notebook?.spread;
  const [chosen, setChosen] = useState<View | undefined>(showAccount ? { page: "account" } : undefined);
  const [newName, setNewName] = useState("");
  const person = chosen && "person" in chosen ? people.find((item) => item.id === chosen.person) : undefined;
  const view: View | undefined =
    chosen && (!("person" in chosen) || person)
      ? chosen
      : spread
        ? people.length
          ? { page: "person", person: people[0].id }
          : { page: "add" }
        : undefined;
  const active = person ?? (view && "person" in view ? people[0] : undefined);
  function open(next?: View) {
    setChosen(next);
    if (!store.busy) store.setFailure(null);
    notebook?.[spread ? "right" : "left"].body?.scrollTo({ top: 0 });
  }
  const close = () => open();
  return (
    <>
      {(spread || !view) && (
        <fieldset disabled={store.disabled} className="min-w-0 record-index record-view">
          <PageHead kicker="Your kitchen" title="Profile" dish={9} />
          <PendingSuggestions store={store} />
          <RecordRow
            title="Account"
            detail={accountDetail(account)}
            onOpen={() => open({ page: "account" })}
            selected={view?.page === "account"}
          />
          <h2 className="section-head">People</h2>
          <p className="field-help">
            Everyone&apos;s allergies and dietary restrictions apply to every meal, whoever is eating. Only a dish you type
            in yourself can break one, after a warning.
          </p>
          {people.map((member) => (
            <RecordRow
              key={member.id}
              selected={active?.id === member.id}
              title={member.name}
              detail={[member.isPrimary && "Primary", member.hardRules.map((item) => item.label).join(", "), "Edit"]
                .filter(Boolean)
                .join(" · ")}
              onOpen={() => open({ page: "person", person: member.id })}
            />
          ))}
          <RecordRow title="Add a person" onOpen={() => open({ page: "add" })} selected={view?.page === "add"} />
          <RecordRow
            title="Kitchen and units"
            detail={`${settings.units === "us" ? "US" : "Metric"} · ${settings.maxCookMinutesWeekday} min weekdays`}
            onOpen={() => open({ page: "kitchen" })}
            selected={view?.page === "kitchen"}
          />
          <RecordRow
            title="Packed lunches"
            detail={settings.packedLunchDays.map((day) => DAY_NAMES[day]).join(", ") || "No days selected"}
            onOpen={() => open({ page: "packed" })}
            selected={view?.page === "packed"}
          />
          {account.owner && (
            <Link href="/library/save-button" className="sheet-row">
              <span className="flex-1">
                Save button<span className="field-help">Set up the save button</span>
              </span>
              <Icon name="next" size={16} />
            </Link>
          )}
          <Link href="/onboarding" className="link">
            Go through setup again
          </Link>
        </fieldset>
      )}
      <RecordView open={!!view} title="Profile" heading={false}>
        <fieldset disabled={store.disabled} className="record-view min-w-0">
          {active && view && (
            <PersonDetails key={active.id} person={active} store={store} view={view} open={open} close={close} />
          )}
          {view?.page === "kitchen" && <Kitchen store={store} close={close} />}
          {view?.page === "packed" && <PackedLunches store={store} />}
          {view?.page === "account" && <Account account={account} onBack={spread ? null : close} />}
          {view?.page === "add" && (
            <>
              <PageHead kicker="Profile" title="Add a person" dish={4} />
              {!people.length && <p>Add each person you cook for.</p>}
              <AddPerson store={store} value={newName} onChange={setNewName} heading={false} />
              {people.map((member) => (
                <RecordRow key={member.id} title={member.name} onOpen={() => open({ page: "person", person: member.id })} />
              ))}
            </>
          )}
          {!spread && (view?.page === "add" || view?.page === "packed") && (
            <ActionBar>
              <button type="button" className="link" onClick={close}>
                Profile
              </button>
            </ActionBar>
          )}
        </fieldset>
        <Status store={store} />
      </RecordView>
      {!view && <Status store={store} />}
    </>
  );
}
