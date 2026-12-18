"use client";

import { readNumber } from "@/lib/number-input";
import { useState, type FormEvent } from "react";
import { buttonClass, Field, inputClass, Toggle } from "@/components/ui";
import type { useServerState } from "@/components/useServerState";
import {
  COURSE_LABELS,
  COURSES,
  LIBRARY_LIMITS,
  MEAL_TYPE_LABELS,
  MEAL_TYPES,
  type CardDraft,
  type Course,
  type LibraryCard,
  type LibraryState,
} from "@/lib/library/types";
import { gramsFor, isWeightUnit } from "@/lib/pantry/amounts";
import { PANTRY_LIMITS, UNITS, type Unit } from "@/lib/pantry/types";

export type LibraryStore = ReturnType<typeof useServerState<LibraryState>>;

// Editable text, so inputs can hold half-typed values.
interface Row {
  key: number;
  name: string;
  qty: string;
  unit: Unit;
  /** Only what the user typed; `null` means "work it out". */
  grams: string | null;
  /** The ingredient this row started as. */
  base?: LibraryCard["ingredients"][number];
}

const text = (value: number | null) => (value === null ? "" : String(value));

const rowsOf = (card: LibraryCard): Row[] =>
  card.ingredients.map((item, key) => ({
    key,
    name: item.name,
    qty: text(item.qty),
    unit: item.unit ?? "item",
    grams: null,
    base: item,
  }));

/** The weight shown while untouched: exact for weights, otherwise scaled from before. */
function shownGrams(row: Row): string {
  const next = { qty: Number(row.qty) || null, unit: row.qty.trim() ? row.unit : null };
  if (row.grams !== null && !isWeightUnit(next.unit)) return row.grams;
  const same = row.base && row.base.name === row.name.trim() ? row.base : undefined;
  return text(gramsFor(next, same));
}

/** Tags the planner reads, offered as switches. */
const PLANNER_TAGS = [
  ["packs well", "Packs well for lunch"],
  ["doesn't keep", "Doesn't keep overnight"],
] as const;

const tagList = (value: string) => value.split(",").map((tag) => tag.trim()).filter(Boolean);
const hasTag = (value: string, tag: string) => tagList(value).some((other) => other.toLowerCase() === tag);
const withoutTag = (value: string, tag: string) => tagList(value).filter((other) => other.toLowerCase() !== tag);

/** A number above zero, `null` if the box is empty, or NaN if it holds something else. */
function amount(value: string): number | null {
  if (!value.trim()) return null;
  const read = readNumber(value, { what: "an amount" });
  return "value" in read ? read.value : NaN;
}

export function CardEditor({ store, card, onClose }: { store: LibraryStore; card: LibraryCard; onClose: () => void }) {
  const [form, setForm] = useState({
    title: card.title,
    summary: card.summary,
    creator: card.creator ?? "",
    cuisine: card.cuisine ?? "",
    tags: card.tags.join(", "),
    cookMinutes: text(card.cookMinutes),
    note: card.note,
    mealTypes: card.mealTypes,
    course: card.course,
    servings: text(card.servings),
  });
  const [rows, setRows] = useState(() => rowsOf(card));
  const [nextKey, setNextKey] = useState(card.ingredients.length);
  const set = (patch: Partial<typeof form>) => setForm({ ...form, ...patch });
  const setRow = (key: number, patch: Partial<Row>) =>
    setRows(rows.map((row) => (row.key === key ? { ...row, ...patch } : row)));

  function save(event: FormEvent) {
    event.preventDefault();
    const fail = (message: string) => store.setFailure({ message });
    if (!form.title.trim()) return fail("Enter a title.");
    const cookMinutes = amount(form.cookMinutes);
    if (Number.isNaN(cookMinutes)) return fail("Give the time in minutes, or leave it empty.");
    const servings = amount(form.servings);
    if (Number.isNaN(servings)) return fail("Give the servings as a number, or leave it empty.");
    const ingredients: CardDraft["ingredients"] = [];
    for (const row of rows) {
      const name = row.name.trim();
      // A row added and never filled in is just dropped.
      if (!name && !row.qty.trim()) continue;
      if (!name) return fail("Every ingredient needs a name.");
      const qty = amount(row.qty);
      const grams = isWeightUnit(row.unit) || row.grams === null ? null : amount(row.grams);
      if (Number.isNaN(qty) || Number.isNaN(grams)) {
        return fail(`The amounts for ${name} must be numbers above zero, or empty.`);
      }
      ingredients.push({ name, qty, unit: qty === null ? null : row.unit, grams });
    }
    const draft: CardDraft = {
      title: form.title,
      summary: form.summary,
      creator: form.creator || null,
      cuisine: form.cuisine || null,
      tags: tagList(form.tags),
      cookMinutes,
      mealTypes: form.mealTypes,
      note: form.note,
      ingredients,
      course: form.course,
      servings,
    };
    void store.send("PUT", `/api/library/${card.id}`, draft, "Saving…", onClose);
  }

  return (
    <form className="mt-3 flex flex-col gap-3 border-t border-stone-200 pt-3" onSubmit={save} noValidate>
      <Field label="Title">
        <input
          className={inputClass}
          value={form.title}
          maxLength={LIBRARY_LIMITS.title}
          onChange={(event) => set({ title: event.target.value })}
        />
      </Field>
      <Field label="Summary" hint="One or two sentences about the dish.">
        <textarea
          className={`${inputClass} py-2`}
          rows={3}
          maxLength={LIBRARY_LIMITS.summary}
          value={form.summary}
          onChange={(event) => set({ summary: event.target.value })}
        />
      </Field>
      <fieldset className="min-w-0">
        <legend className="mb-2 font-medium">Good for</legend>
        <div className="grid grid-cols-3 gap-2">
          {MEAL_TYPES.map((type) => (
            <Toggle
              key={type}
              pressed={form.mealTypes.includes(type)}
              onClick={() =>
                set({
                  mealTypes: form.mealTypes.includes(type)
                    ? form.mealTypes.filter((other) => other !== type)
                    : [...form.mealTypes, type],
                })
              }
            >
              {MEAL_TYPE_LABELS[type]}
            </Toggle>
          ))}
        </div>
      </fieldset>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Kind">
          <select className={inputClass} value={form.course} onChange={(event) => set({ course: event.target.value as Course })}>
            {COURSES.map((course) => (
              <option key={course} value={course}>
                {COURSE_LABELS[course]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Makes (servings)">
          <input
            className={inputClass}
            inputMode="numeric"
            value={form.servings}
            onChange={(event) => set({ servings: event.target.value })}
          />
        </Field>
      </div>
      {form.course !== "main" && (
        <p className="text-sm text-stone-600">An extra is never planned as a meal on its own. You add it to a meal, a day or the week.</p>
      )}
      <div className="grid grid-cols-2 gap-2">
        <Field label="Total minutes">
          <input
            className={inputClass}
            inputMode="numeric"
            value={form.cookMinutes}
            onChange={(event) => set({ cookMinutes: event.target.value })}
          />
        </Field>
        <Field label="Cuisine">
          <input
            className={inputClass}
            value={form.cuisine}
            maxLength={LIBRARY_LIMITS.cuisine}
            onChange={(event) => set({ cuisine: event.target.value })}
          />
        </Field>
      </div>

      <fieldset className="flex min-w-0 flex-col gap-2">
        <legend className="mb-1 font-medium">Ingredients for one serving</legend>
        <p className="text-sm text-stone-600">Amount, unit and weight in grams.</p>
        {rows.map((row, index) => (
          <div key={row.key} className="flex flex-col gap-2 rounded-lg border border-stone-200 p-2">
            <input
              className={inputClass}
              aria-label={`Ingredient ${index + 1} name`}
              placeholder="Name"
              value={row.name}
              maxLength={PANTRY_LIMITS.nameLength}
              onChange={(event) => setRow(row.key, { name: event.target.value })}
            />
            <div className="grid grid-cols-3 gap-2">
              <input
                className={inputClass}
                aria-label={`Ingredient ${index + 1} amount`}
                placeholder="Amount"
                inputMode="decimal"
                value={row.qty}
                onChange={(event) => setRow(row.key, { qty: event.target.value })}
              />
              <select
                className={inputClass}
                aria-label={`Ingredient ${index + 1} unit`}
                value={row.unit}
                onChange={(event) => setRow(row.key, { unit: event.target.value as Unit, grams: null })}
              >
                {UNITS.map((unit) => (
                  <option key={unit} value={unit}>
                    {unit}
                  </option>
                ))}
              </select>
              <input
                className={`${inputClass} read-only:bg-stone-100`}
                aria-label={`Ingredient ${index + 1} grams`}
                placeholder="Grams"
                inputMode="decimal"
                readOnly={isWeightUnit(row.unit)}
                value={shownGrams(row)}
                onChange={(event) => setRow(row.key, { grams: event.target.value })}
              />
            </div>
            <button
              type="button"
              className={`${buttonClass.danger} self-start`}
              aria-label={`Remove ingredient ${index + 1}`}
              onClick={() => setRows(rows.filter((other) => other.key !== row.key))}
            >
              Remove
            </button>
          </div>
        ))}
        <button
          type="button"
          className={buttonClass.secondary}
          disabled={rows.length >= LIBRARY_LIMITS.ingredients}
          onClick={() => {
            setRows([...rows, { key: nextKey, name: "", qty: "", unit: "item", grams: null }]);
            setNextKey(nextKey + 1);
          }}
        >
          Add ingredient
        </button>
      </fieldset>

      <Field label="Tags" hint="Separate with commas.">
        <input className={inputClass} value={form.tags} onChange={(event) => set({ tags: event.target.value })} />
      </Field>
      <div className="grid grid-cols-2 gap-2">
        {PLANNER_TAGS.map(([tag, label]) => (
          <Toggle
            key={tag}
            pressed={hasTag(form.tags, tag)}
            onClick={() => set({ tags: [...withoutTag(form.tags, tag), ...(hasTag(form.tags, tag) ? [] : [tag])].join(", ") })}
          >
            {label}
          </Toggle>
        ))}
      </div>
      <Field label="Creator">
        <input
          className={inputClass}
          value={form.creator}
          maxLength={LIBRARY_LIMITS.creator}
          onChange={(event) => set({ creator: event.target.value })}
        />
      </Field>
      <Field label="Your note">
        <textarea
          className={`${inputClass} py-2`}
          rows={2}
          maxLength={LIBRARY_LIMITS.note}
          value={form.note}
          onChange={(event) => set({ note: event.target.value })}
        />
      </Field>
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={buttonClass.primary} disabled={store.disabled}>
          Save card
        </button>
        <button type="button" className={buttonClass.secondary} onClick={onClose}>
          Cancel
        </button>
      </div>
    </form>
  );
}
