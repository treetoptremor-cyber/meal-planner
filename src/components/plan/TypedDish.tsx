"use client";

import { useRef, useState, type ReactNode } from "react";
import { ActionBar } from "@/components/shell/ActionBar";
import { buttonClass, ConfirmButton, Field, focusFirstInvalid, inputClass, Notice, Sheet } from "@/components/ui";
import { PLAN_LIMITS, type MealView, type PlanState, type TypedBreak, type TypedResult } from "@/lib/plan/types";
import { dayName } from "@/lib/plan/week";
import { dropDrafts, setDraft, useDrafts } from "./typedDrafts";
import type { PlanStore } from "./Week";

const mealName = (meal: Pick<MealView, "date" | "slot">) => `${dayName(meal.date)} ${meal.slot}`;
const dishes = (count: number) => `${count} ${count === 1 ? "dish" : "dishes"}`;

/** Typing a dish in. It is only kept as a draft: Save writes every draft at once. */
export function TypedDishForm({ plan, meal, close }: { plan: PlanState; meal: MealView; close: () => void }) {
  const before = useDrafts(plan).get(meal.id);
  const [text, setText] = useState(before ?? "");
  const [error, setError] = useState<string | null>(null);
  const form = useRef<HTMLFormElement>(null);
  return (
    <form
      ref={form}
      className="flex flex-col gap-4"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (!/\p{L}/u.test(text)) {
          setError("Type the name of a dish.");
          requestAnimationFrame(() => focusFirstInvalid(form.current));
          return;
        }
        setDraft(plan.week, meal.id, text.trim());
        close();
      }}
    >
      <Field label="Your dish" hint="A name is enough. Add ingredients or amounts if you want them kept." error={error}>
        <textarea
          className={`${inputClass} py-2`}
          rows={3}
          maxLength={PLAN_LIMITS.typed}
          placeholder="Mum’s lentil soup with 2 carrots and spinach"
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setError(null);
          }}
        />
      </Field>
      {meal.kind === "leftover" && <p className="quiet">This lunch gets its own dish instead of leftovers.</p>}
      <p className="quiet">When you save, AI writes the recipe card and it joins your library.</p>
      {plan.aiMock && <Notice tone="good">No AI key is set, so the card will be a made-up example.</Notice>}
      <div className="flex justify-center">
        <button type="submit" className={buttonClass.primary}>
          Use this dish
        </button>
      </div>
    </form>
  );
}

/** The form in a sheet of its own, for a meal with no other sheet open. */
export function TypedDishSheet(props: { plan: PlanState; meal: MealView; close: () => void }) {
  return (
    <Sheet open onClose={props.close} kicker={mealName(props.meal)} title="Type your own dish">
      <TypedDishForm {...props} />
    </Sheet>
  );
}

/** An open meal with a dish typed in for it and not saved yet. */
export function DraftDetails({ plan, meal, disabled }: { plan: PlanState; meal: MealView; disabled: boolean }) {
  const [editing, setEditing] = useState(false);
  return (
    <div className="more meal-detail">
      <p className="quiet">
        {meal.title ? `Replaces ${meal.title} when you save.` : "Goes on your plan when you save."}
      </p>
      <div className="tools">
        <button type="button" className="link" disabled={disabled} aria-haspopup="dialog" onClick={() => setEditing(true)}>
          Edit your dish
        </button>
        <button type="button" className="link" disabled={disabled} onClick={() => dropDrafts(plan.week, [meal.id])}>
          {meal.title ? "Keep the planned meal" : "Remove your dish"}
        </button>
      </div>
      {editing && <TypedDishSheet plan={plan} meal={meal} close={() => setEditing(false)} />}
    </div>
  );
}

const who = (item: TypedBreak) =>
  `${item.name}: ${item.label} (${item.kind === "allergy" ? "allergy, " : ""}found “${item.term}”)`;

/** Asked before a dish that breaks a hard rule goes on the plan. Nothing has been saved yet. */
function ConfirmBreaks({ breaks, disabled, back, save }: { breaks: TypedBreak[]; disabled: boolean; back: () => void; save: () => void }) {
  const meals = [...new Set(breaks.map((item) => item.meal))].map((meal) => breaks.filter((item) => item.meal === meal));
  const names = [...new Set(breaks.map((item) => item.name))];
  return (
    <Sheet open onClose={back} kicker="Nothing saved yet" title={`Not safe for ${names.join(" and ")}`}>
      <div className="flex flex-col gap-4">
        {meals.map((items) => (
          <Notice key={items[0].meal} tone="bad" role="note">
            <b>
              {items[0].title} · {mealName(items[0])}
            </b>
            {items.map((item) => (
              <span key={`${item.person}:${item.rule}`} className="block">
                {who(item)}
              </span>
            ))}
          </Notice>
        ))}
        <p>
          Meals follow everyone&apos;s restrictions, whoever is eating. You can plan {meals.length === 1 ? "it" : "them"}{" "}
          anyway, and the warning stays on the meal. To keep {names.length === 1 ? names[0] : "everyone"} safe, go back
          and edit the dish.
        </p>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button type="button" className="link danger" disabled={disabled} onClick={save}>
            Plan {meals.length === 1 ? "it" : "them"} anyway
          </button>
          <button type="button" className={buttonClass.primary} onClick={back}>
            Go back
          </button>
        </div>
      </div>
    </Sheet>
  );
}

/**
 * A plan page's bottom actions. While typed dishes wait to be saved, they give way to one Save for
 * all of them.
 */
export function PlanActionBar({
  store,
  plan,
  saveLabel,
  onSaved,
  children,
}: {
  store: PlanStore;
  plan: PlanState;
  /** Left out: "Save 2 dishes". */
  saveLabel?: string;
  onSaved?: () => void;
  children: ReactNode;
}) {
  const drafts = useDrafts(plan);
  const [breaks, setBreaks] = useState<TypedBreak[] | null>(null);
  const [notes, setNotes] = useState<string[]>([]);

  function save(accepted: TypedBreak[]) {
    const { week } = plan;
    const typed = [...drafts].map(([meal, text]) => ({ meal, text }));
    setBreaks(null);
    void store.run(`Writing ${typed.length === 1 ? "your dish" : "your dishes"}…`, async () => {
      const result = await store.request<TypedResult>("POST", "/api/plan/typed", {
        week,
        dishes: typed,
        accepted: accepted.map(({ meal, person, rule }) => ({ meal, person, rule })),
      });
      if (result.status === "confirm") return setBreaks(result.breaks);
      store.accept(result.plan);
      dropDrafts(week, typed.map(({ meal }) => meal));
      // What else changed is read first, before moving on.
      if (result.notes.length) setNotes(result.notes);
      else onSaved?.();
    });
  }
  function readNotes() {
    setNotes([]);
    onSaved?.();
  }

  if (!drafts.size)
    return (
      <>
        <ActionBar>{children}</ActionBar>
        {notes.length > 0 && (
          <Sheet open onClose={readNotes} title="Lunch changed too">
            <div className="flex flex-col gap-4">
              {notes.map((note) => (
                <p key={note}>{note}</p>
              ))}
              <div className="flex justify-center">
                <button type="button" className={buttonClass.primary} onClick={readNotes}>
                  Got it
                </button>
              </div>
            </div>
          </Sheet>
        )}
      </>
    );
  return (
    <>
      <ActionBar>
        <ConfirmButton
          label="Discard"
          confirm={`Discard ${dishes(drafts.size)}?`}
          onConfirm={() => dropDrafts(plan.week, [...drafts.keys()])}
        />
        <button type="button" className={buttonClass.primary} disabled={store.disabled} onClick={() => save([])}>
          {saveLabel ?? `Save ${dishes(drafts.size)}`}
        </button>
      </ActionBar>
      {breaks && (
        <ConfirmBreaks breaks={breaks} disabled={store.disabled} back={() => setBreaks(null)} save={() => save(breaks)} />
      )}
    </>
  );
}
