"use client";

import Link from "next/link";
import { useState } from "react";
import { Status } from "@/components/Status";
import { Icon } from "@/components/shell/Icons";
import { buttonClass, Field, inputClass, Notice, Toggle } from "@/components/ui";
import { useServerState } from "@/components/useServerState";
import { addDays, formatDate, formatWeight, localToday } from "@/lib/pantry/amounts";
import { PREP_KIND_LABELS, PREP_KINDS, type PrepChoice, type PrepChoices } from "@/lib/prep/types";
import { dayName, weekDates } from "@/lib/plan/week";

const shortDate = (date: string) => formatDate(date).replace(/, \d{4}$/, "");
const dayLabel = (date: string) => `${dayName(date)}, ${shortDate(date)}`;

/** The chosen preps, as planning a week takes them. */
export interface PrepSelection {
  use: { id: number; day?: string }[];
  skip: number[];
}

/** Which preps the week is to be planned around. */
export function usePrepPicker(week: string) {
  const url = `/api/plan/preps?week=${week}`;
  const store = useServerState<PrepChoices | null>(null, url);
  const [ticked, setTicked] = useState<Record<number, boolean>>({});
  const [days, setDays] = useState<Record<number, string>>({});

  const today = localToday();
  /** Today if it is in this week, else the Monday: the soonest day left to cook. */
  const soonest = today > week && today <= addDays(week, 6) ? today : week;
  const chosen = (choice: PrepChoice) => ticked[choice.batchId] ?? choice.ticked;
  const dayOf = (choice: PrepChoice) => {
    const day = days[choice.batchId] ?? choice.makeOn ?? week;
    return day < soonest ? soonest : day;
  };

  function selection(): PrepSelection | undefined {
    const choices = store.value;
    if (!choices) return undefined;
    const all = [...choices.made, ...choices.planned];
    return {
      use: all
        .filter(chosen)
        .map((choice) => ({ id: choice.batchId, ...(choice.status === "planned" && { day: dayOf(choice) }) })),
      skip: all.filter((choice) => choice.onThisWeek && !chosen(choice)).map((choice) => choice.batchId),
    };
  }

  function add(recipeId: number, day: string, then: () => void) {
    void store.run("Adding the prep…", async () => {
      await store.request("POST", `/api/prep/batches?week=${week}`, { recipeId, scale: 1, day });
      store.accept(await store.request<PrepChoices>("GET", url));
      then();
    });
  }

  return {
    store,
    week,
    soonest,
    chosen,
    dayOf,
    selection,
    add,
    toggle: (choice: PrepChoice) => setTicked((now) => ({ ...now, [choice.batchId]: !chosen(choice) })),
    setDay: (id: number, day: string) => setDays((now) => ({ ...now, [id]: day })),
  };
}

type Picker = ReturnType<typeof usePrepPicker>;

function DaySelect({ picker, label, value, onChange }: { picker: Picker; label: string; value: string; onChange: (day: string) => void }) {
  return (
    <Field label={label}>
      <select className={inputClass} value={value} onChange={(event) => onChange(event.target.value)}>
        {weekDates(picker.week)
          .filter((date) => date >= picker.soonest)
          .map((date) => (
            <option key={date} value={date}>
              {dayLabel(date)}
            </option>
          ))}
      </select>
    </Field>
  );
}

function Choice({ picker, choice }: { picker: Picker; choice: PrepChoice }) {
  const on = picker.chosen(choice);
  const units = picker.store.value!.units;
  const facts =
    choice.status === "made"
      ? [
          choice.frozen ? "In your freezer" : "In your pantry",
          choice.grams !== null && formatWeight(choice.grams, units),
          choice.readyOn && choice.readyOn > localToday() && `ready ${shortDate(choice.readyOn)}`,
          choice.useBy && `use by ${shortDate(choice.useBy)}`,
        ]
      : [
          choice.onThisWeek ? "To make" : "Planned earlier, not made yet",
          choice.readyDays > 0 && `ready ${choice.readyDays} days after you start it`,
        ];
  return (
    <li className="flex flex-col gap-1 border-b border-stone-200 pb-2">
      <button type="button" className="row !border-b-0" aria-pressed={on} onClick={() => picker.toggle(choice)}>
        <span className="check-box" aria-hidden="true" data-checked={on}>
          {on && <Icon name="check" size={14} />}
        </span>
        <span className="main [overflow-wrap:anywhere]">
          <span className="block first-letter:uppercase">{choice.name}</span>
          <span className="block text-[14px] text-stone-600">{facts.filter(Boolean).join(" · ")}</span>
          {choice.breaks.length > 0 && (
            <span className="block text-[14px] text-red-700">Not safe for {choice.breaks.join(" and ")}.</span>
          )}
        </span>
      </button>
      {on && choice.status === "planned" && (
        <DaySelect
          picker={picker}
          label={`Day to make ${choice.name}`}
          value={picker.dayOf(choice)}
          onChange={(day) => picker.setDay(choice.batchId, day)}
        />
      )}
    </li>
  );
}

function AddPrep({ picker }: { picker: Picker }) {
  const [recipe, setRecipe] = useState("");
  const [day, setDay] = useState<string | null>(null);
  const { templates } = picker.store.value!;
  const template = templates.find((entry) => String(entry.id) === recipe);
  const when = day ?? picker.soonest;
  return (
    <div className="flex flex-col gap-2">
      <Field label="Add another prep">
        <select className={inputClass} value={recipe} onChange={(event) => setRecipe(event.target.value)}>
          <option value="">Choose one…</option>
          {PREP_KINDS.map((kind) => {
            const group = templates.filter((entry) => entry.kind === kind);
            return group.length ? (
              <optgroup key={kind} label={PREP_KIND_LABELS[kind]}>
                {group.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.name}
                  </option>
                ))}
              </optgroup>
            ) : null;
          })}
        </select>
      </Field>
      {template && (
        <>
          {template.breaks.length > 0 && (
            <Notice tone="bad">Not safe for {template.breaks.join(" and ")}.</Notice>
          )}
          {template.warning && (
            <Notice tone="warning">{template.warning}</Notice>
          )}
          {template.readyDays > 0 && (
            <p className="text-sm text-stone-600">Meals can use it {template.readyDays} days after you start it.</p>
          )}
          <DaySelect picker={picker} label="Day to make it" value={when} onChange={setDay} />
          <button
            type="button"
            className={buttonClass.secondary}
            disabled={picker.store.disabled}
            onClick={() => picker.add(template.id, when, () => setRecipe(""))}
          >
            Add prep
          </button>
        </>
      )}
    </div>
  );
}

/** The first part of planning a week: preps are chosen, and the meals are planned to use them. */
export function PrepPicker({ picker }: { picker: Picker }) {
  const choices = picker.store.value;
  const all = choices ? [...choices.made, ...choices.planned] : [];
  return (
    <section className="flex flex-col gap-3 border-t border-stone-200 pt-2" aria-labelledby="preps-heading">
      <div>
        <h3 id="preps-heading" className="section-head !mt-1">
          This week&apos;s preps
        </h3>
        <p className="text-stone-600">Meals are planned to use up the ones you tick, while they keep.</p>
      </div>
      {choices ? (
        <>
          {all.length > 0 ? (
            <ul className="flex flex-col gap-3" aria-label="Preps to plan around">
              {all.map((choice) => (
                <Choice key={choice.batchId} picker={picker} choice={choice} />
              ))}
            </ul>
          ) : (
            <p className="text-sm text-stone-600">None yet.</p>
          )}
          <AddPrep picker={picker} />
          <Link href="/prep" className="link self-start">
            Edit preps
          </Link>
        </>
      ) : (
        <p className="text-sm text-stone-600">{picker.store.ready ? "Your preps didn't load." : "Loading preps…"}</p>
      )}
      <Status store={picker.store} />
    </section>
  );
}
