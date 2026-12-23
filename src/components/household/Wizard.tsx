"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ActionBar } from "@/components/shell/ActionBar";
import { buttonClass, PageHead, Toggle, focusFirstInvalid, without } from "@/components/ui";
import type { Household, Person } from "@/lib/household/types";
import {
  kitchenBody,
  kitchenDraft,
  KitchenFields,
  kitchenProblem,
  type KitchenProblems,
  type TargetProblems,
  tasteDraft,
  TasteFields,
  tastePatch,
  type KitchenDraft,
  type TasteDraft,
} from "./fields";
import { AddPerson, PersonBasics } from "./PersonBasics";
import { AddRules, EMPTY_RULE_DRAFT, LabelNote, PendingSuggestions, RuleList, type RuleDraft } from "./Rules";
import { pageToTop } from "@/components/shell/scroll";
import { Status } from "@/components/Status";
import { useHousehold } from "./useHousehold";

const STEPS = ["Who eats?", "Hard rules", "Check the lists", "Tastes and targets", "Your kitchen"];
const [PEOPLE, RULES, REVIEW, TASTES, KITCHEN] = [1, 2, 3, 4, 5];

/** The painting beside each step's title. */
const STEP_DISH = [9, 3, 10, 4, 7] as const;

const hasRules = (household: Household) => household.people.some((person) => person.hardRules.length > 0);

function PersonSwitcher({
  people,
  selected,
  onSelect,
}: {
  people: Person[];
  selected: number;
  onSelect: (id: number) => void;
}) {
  return (
    <div role="group" aria-label="Choose a person" className="flex flex-wrap gap-2">
      {people.map((person) => (
        <Toggle key={person.id} pressed={person.id === selected} onClick={() => onSelect(person.id)}>
          {person.name}
        </Toggle>
      ))}
    </div>
  );
}

/** First-run setup. Each step saves as it goes, so a reload loses nothing already added. */
export function Wizard({ initial, initialStep }: { initial: Household; initialStep: number }) {
  const router = useRouter();
  const store = useHousehold(initial);
  const { household, latest, send, setFailure } = store;
  const { people } = household;

  const [wanted, setStep] = useState(initialStep);
  const step = people.length ? Math.min(Math.max(wanted, PEOPLE), KITCHEN) : PEOPLE;
  const [working, setWorking] = useState(false);
  const [selected, setSelected] = useState(initial.people[0]?.id ?? 0);
  const person = people.find((candidate) => candidate.id === selected) ?? people[0];

  const [newName, setNewName] = useState("");
  const [names, setNames] = useState<Record<number, string | undefined>>({});
  const [ruleDrafts, setRuleDrafts] = useState<Record<number, RuleDraft>>({});
  const [tastes, setTastes] = useState<Record<number, TasteDraft>>({});
  const [nameErrors, setNameErrors] = useState<Record<number, string>>({});
  const [targetErrors, setTargetErrors] = useState<Record<number, TargetProblems>>({});
  const [kitchenErrors, setKitchenErrors] = useState<KitchenProblems>({});
  const [kitchenEdit, setKitchen] = useState<KitchenDraft>();
  const kitchen = kitchenEdit ?? kitchenDraft(household.settings);

  function go(next: number) {
    setStep(next);
    setSelected(latest.current.people[0]?.id ?? 0);
    window.history.replaceState(null, "", `?step=${next}`);
    pageToTop();
  }

  // A step can take several requests, so its "Try again" presses Next again. That finishes
  // the step with what is on screen now; whatever already saved has left its draft.
  const pressNext = useRef(() => {});
  async function save(...request: Parameters<typeof send>) {
    const saved = await send(...request);
    if (!saved) setFailure((failure) => failure && { ...failure, retry: () => pressNext.current() });
    return saved;
  }

  const toFirstInvalid = () => requestAnimationFrame(() => focusFirstInvalid(document));

  // Each "save" also commits anything typed but not yet added, so nothing is silently dropped.
  async function savePeople() {
    const blank = latest.current.people.filter((member) => names[member.id]?.trim() === "");
    if (blank.length) {
      setNameErrors(Object.fromEntries(blank.map((member) => [member.id, "Enter a name."])));
      return void toFirstInvalid();
    }
    if (newName.trim()) {
      if (!(await save("POST", "/api/people", { name: newName }))) return;
      setNewName("");
    }
    for (const member of latest.current.people) {
      const name = names[member.id];
      if (name !== undefined && name !== member.name) {
        if (!(await save("PATCH", `/api/people/${member.id}`, { name }))) return;
      }
    }
    setNames({});
    if (!latest.current.people.length) return setFailure({ message: "Add at least one person first." });
    go(RULES);
  }

  async function saveRules() {
    for (const member of latest.current.people) {
      const draft = ruleDrafts[member.id];
      if (!draft?.text.trim()) continue;
      if (!(await save("POST", `/api/people/${member.id}/rules`, draft))) return setSelected(member.id);
      setRuleDrafts((current) => ({ ...current, [member.id]: { ...draft, text: "" } }));
    }
    if (!hasRules(latest.current)) return go(TASTES);
    // One AI call covers everyone. If it fails, the next step offers to retry.
    const failed = latest.current.pendingSuggestions > 0 && !(await store.suggest());
    go(REVIEW);
    if (failed) {
      setFailure({
        message: "AI suggestions aren't available right now. The built-in lists still apply.",
        retry: () => void store.suggest(),
      });
    }
  }

  async function saveTastes() {
    // Everyone is checked before anyone is saved, so every field to fix is marked at once.
    const patches = latest.current.people.flatMap((member) => {
      const draft = tastes[member.id];
      return draft ? [{ id: member.id, patch: tastePatch(draft) }] : [];
    });
    const errors = Object.fromEntries(patches.flatMap(({ id, patch }) => (patch.problems ? [[id, patch.problems]] : [])));
    setTargetErrors(errors);
    const wrong = latest.current.people.find((member) => errors[member.id]);
    if (wrong) {
      if (!errors[selected]) setSelected(wrong.id);
      return void toFirstInvalid();
    }
    for (const { id, patch } of patches) {
      if (!(await save("PATCH", `/api/people/${id}`, patch.body))) return setSelected(id);
    }
    setTastes({});
    go(KITCHEN);
  }

  async function finish() {
    const problems = kitchenProblem(kitchen);
    if (problems) {
      setKitchenErrors(problems);
      return void toFirstInvalid();
    }
    if (!(await save("PUT", "/api/settings", kitchenBody(kitchen)))) return;
    if (!(await save("POST", "/api/onboarding/complete"))) return;
    router.push("/");
    router.refresh();
  }

  async function next() {
    setWorking(true);
    try {
      if (step === PEOPLE) await savePeople();
      else if (step === RULES) await saveRules();
      else if (step === REVIEW) go(TASTES);
      else if (step === TASTES) await saveTastes();
      else await finish();
    } finally {
      setWorking(false);
    }
  }

  useEffect(() => {
    pressNext.current = () => void next();
  });

  const back = () => {
    // A "Try again" belongs to the step being left.
    setFailure(null);
    go(step === TASTES && !hasRules(latest.current) ? RULES : step - 1);
  };

  return (
    <fieldset disabled={store.disabled || working} className="flex min-w-0 flex-col gap-5 pb-4">
      <PageHead kicker={`Step ${step} of ${STEPS.length}`} title={STEPS[step - 1]} dish={STEP_DISH[step - 1]} />

      {step === PEOPLE && (
        <>
          <p className="text-stone-600">
            Add everyone you cook for. The primary person (usually you) is shown first in tracking.
          </p>
          {people.map((member) => (
            <div key={member.id} className="border-b border-stone-200 pb-3">
              <PersonBasics
                store={store}
                person={member}
                draft={names[member.id]}
                error={nameErrors[member.id]}
                onDraft={(name) => {
                  setNameErrors((current) => without(current, member.id));
                  setNames((current) => ({ ...current, [member.id]: name }));
                }}
              />
            </div>
          ))}
          <AddPerson store={store} value={newName} onChange={setNewName} />
        </>
      )}

      {step === RULES && person && (
        <>
          <p className="text-stone-600">
            Allergies, never-eat foods and strict diets. Meals that break them are never shown. Skip if there are none.
          </p>
          <PersonSwitcher people={people} selected={person.id} onSelect={setSelected} />
          <h2 className="section-head !mt-0">{person.name}’s rules</h2>
          <RuleList store={store} person={person} removable />
          <AddRules
            key={person.id}
            store={store}
            person={person}
            draft={ruleDrafts[person.id] ?? EMPTY_RULE_DRAFT}
            onDraft={(draft) => setRuleDrafts((current) => ({ ...current, [person.id]: draft }))}
          />
        </>
      )}

      {step === REVIEW && (
        <>
          <p className="text-stone-600">These are the foods each rule blocks. Open a list to add or remove foods.</p>
          <PendingSuggestions store={store} />
          {people
            .filter((member) => member.hardRules.length)
            .map((member) => (
              <section key={member.id} className="flex flex-col gap-2">
                <h2 className="section-head !mt-0">{member.name}</h2>
                <RuleList store={store} person={member} review />
              </section>
            ))}
          <LabelNote />
        </>
      )}

      {step === TASTES && person && (
        <>
          <p className="text-stone-600">All optional. These guide suggestions but never block a meal.</p>
          <PersonSwitcher people={people} selected={person.id} onSelect={setSelected} />
          <h2 className="section-head !mt-0">{person.name}</h2>
          <TasteFields
            key={person.id}
            draft={tastes[person.id] ?? tasteDraft(person)}
            problems={targetErrors[person.id]}
            onChange={(draft, edited) => {
              if (edited) setTargetErrors((current) => ({ ...current, [person.id]: without(current[person.id] ?? {}, edited) }));
              setTastes((current) => ({ ...current, [person.id]: draft }));
            }}
          />
        </>
      )}

      {step === KITCHEN && (
        <KitchenFields
          draft={kitchen}
          problems={kitchenErrors}
          onChange={(next, edited) => {
            if (edited) setKitchenErrors((current) => without(current, edited));
            setKitchen(next);
          }}
        />
      )}

      <Status store={store} />
      <ActionBar>
        {step > PEOPLE ? (
          <button type="button" className="link" disabled={store.disabled || working} onClick={back}>
            Back
          </button>
        ) : (
          <span />
        )}
        <button
          type="button"
          className={buttonClass.primary}
          disabled={store.disabled || working}
          onClick={() => void next()}
        >
          {step === KITCHEN ? "Finish setup" : "Next"}
        </button>
      </ActionBar>
    </fieldset>
  );
}
