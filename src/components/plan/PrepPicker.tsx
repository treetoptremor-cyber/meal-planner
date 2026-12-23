"use client";

import Link from "next/link";
import { useState } from "react";
import { Status } from "@/components/Status";
import { Icon } from "@/components/shell/Icons";
import { buttonClass, Field, inputClass, LoadFailed, Notice, Sheet } from "@/components/ui";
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

function DaySelect({
  picker,
  label,
  value,
  onChange,
}: {
  picker: Picker;
  label: string;
  value: string;
  onChange: (day: string) => void;
}) {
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

function Choice({ picker, choice, details }: { picker: Picker; choice: PrepChoice; details: boolean }) {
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
    <li className="flex flex-col gap-1 border-b border-stone-200">
      <div className="flex items-center justify-between gap-2">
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
        {choice.status === "planned" && (
          <Link className="link shrink-0 !text-[13px]" href={`/prep?batch=${choice.batchId}&make=1&week=${picker.week}`}>
            {choice.readyDays ? "Started it" : "Made it"}
          </Link>
        )}
      </div>
      {details && on && choice.status === "planned" && (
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
  const [open, setOpen] = useState(false);
  const [recipe, setRecipe] = useState<number | null>(null);
  const [day, setDay] = useState(picker.soonest);
  const { templates } = picker.store.value!;
  const template = templates.find((entry) => entry.id === recipe);
  const close = () => {
    setOpen(false);
    setRecipe(null);
    setDay(picker.soonest);
  };
  return (
    <>
      <button type="button" className="link self-start" onClick={() => setOpen(true)}>
        <span aria-hidden="true">＋</span> Add a batch prep
      </button>
      <Sheet
        open={open}
        onClose={close}
        title={template?.name ?? "Add another prep"}
        kicker="Plan my week"
        focusKey={String(recipe)}
      >
        {template ? (
          <div className="flex flex-col gap-3">
            {template.breaks.length > 0 && <Notice tone="bad">Not safe for {template.breaks.join(" and ")}.</Notice>}
            {template.warning && <Notice>{template.warning}</Notice>}
            {template.readyDays > 0 && <Notice>Meals can use it {template.readyDays} days after you start it.</Notice>}
            <DaySelect picker={picker} label="Day to make it" value={day} onChange={setDay} />
            <div className="flex justify-between">
              <button type="button" className="link" onClick={() => setRecipe(null)}>
                Back
              </button>
              <button
                type="button"
                className={buttonClass.primary}
                disabled={picker.store.disabled}
                onClick={() => picker.add(template.id, day, close)}
              >
                Add prep
              </button>
            </div>
          </div>
        ) : (
          PREP_KINDS.map((kind) => {
            const group = templates.filter((entry) => entry.kind === kind);
            return group.length ? (
              <section key={kind}>
                <h3 className="section-head">{PREP_KIND_LABELS[kind]}</h3>
                {group.map((entry) => (
                  <button key={entry.id} type="button" className="row" onClick={() => setRecipe(entry.id)}>
                    <span className="main">
                      {entry.name}
                      <span className="quiet block">
                        {entry.readyDays > 0 ? `Ready in ${entry.readyDays} days` : "Ready the same day"}
                      </span>
                      {entry.breaks.length > 0 && (
                        <span className="block text-sm text-red-700">Not safe for {entry.breaks.join(" and ")}.</span>
                      )}
                    </span>
                    <Icon name="next" size={16} />
                  </button>
                ))}
              </section>
            ) : null;
          })
        )}
        {!templates.length && (
          <Link className="link" href="/prep">
            Create a prep
          </Link>
        )}
        <Status store={picker.store} inline />
      </Sheet>
    </>
  );
}

export function PrepPicker({ picker, details, onDetails }: { picker: Picker; details: boolean; onDetails: () => void }) {
  const choices = picker.store.value;
  return (
    <section className="flex flex-col gap-2" aria-label="This week's preps">
      {!details && <h2 className="section-head">Choose your batch preps</h2>}
      {choices ? (
        <>
          {!choices.made.length && !choices.planned.length && <p className="quiet">None yet.</p>}
          <div aria-label="Preps to plan around" role="group">
            {(
              [
                ["In the pantry", choices.made.filter((choice) => !choice.frozen)],
                ["In your freezer", choices.made.filter((choice) => choice.frozen)],
                [details ? "To make" : "Already planned", choices.planned],
              ] as const
            ).map(
              ([heading, group]) =>
                group.length > 0 && (
                  <section key={heading}>
                    <h3 className="kicker mt-4">{heading}</h3>
                    <ul className="rows" aria-label={heading}>
                      {group.map((choice) => (
                        <Choice key={choice.batchId} picker={picker} choice={choice} details={details} />
                      ))}
                    </ul>
                  </section>
                ),
            )}
          </div>
          {!details && <AddPrep picker={picker} />}
          <div className="tools">
            {!details && (
              <button className="link" type="button" onClick={onDetails}>
                Prep details
              </button>
            )}
            <Link href="/prep" className="link">
              Edit preps
            </Link>
          </div>
          <Status store={picker.store} />
        </>
      ) : picker.store.ready ? (
        <LoadFailed
          what="Your preps"
          disabled={picker.store.disabled}
          onRetry={() => void picker.store.send("GET", `/api/plan/preps?week=${picker.week}`, undefined, "Loading preps…")}
        />
      ) : (
        <p className="quiet">Loading preps…</p>
      )}
    </section>
  );
}
