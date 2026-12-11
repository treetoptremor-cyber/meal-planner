"use client";

import { useState, type FormEvent } from "react";
import { buttonClass, Field, inputClass } from "@/components/ui";
import { formatWeight, gramsFor, isWeightUnit } from "@/lib/pantry/amounts";
import { PANTRY_LIMITS, UNITS, type Unit } from "@/lib/pantry/types";
import { KIDNEY_BEAN_WARNING, KIND_DEFAULTS, PREP_TABLE } from "@/lib/prep/table";
import {
  hasMainInput,
  PREP_KIND_LABELS,
  PREP_KINDS,
  PREP_LIMITS,
  type PrepInput,
  type PrepKind,
  type PrepRecipe,
  type TemplateDraft,
  type TemplateView,
} from "@/lib/prep/types";
import type { PrepStore } from "./Prep";

// Editable text, so inputs can hold half-typed values.
interface Row {
  key: number;
  name: string;
  qty: string;
  unit: Unit;
  /** Only what the user typed; `null` means "work it out". */
  grams: string | null;
  /** The input this row started as. */
  base?: PrepInput;
}

interface Form {
  name: string;
  kind: PrepKind;
  mainInput: string;
  rows: Row[];
  yield: string;
  /** Whether the user typed the yield. Otherwise it is worked out from the amounts. */
  yieldTyped: boolean;
  minutes: string;
  fridgeDays: string;
  freezerDays: string;
  note: string;
  guess: boolean;
}

const text = (value: number | null) => (value === null ? "" : String(value));
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

let keys = 0;
const rowOf = (input?: PrepInput): Row => ({
  key: ++keys,
  name: input?.name ?? "",
  qty: text(input?.qty ?? null),
  unit: input?.unit ?? "cup",
  grams: null,
  base: input,
});

const formOf = (recipe: PrepRecipe, yieldShown = true): Form => ({
  name: recipe.name,
  kind: recipe.kind,
  mainInput: recipe.mainInput,
  rows: recipe.inputs.map(rowOf),
  yield: yieldShown ? String(recipe.yieldGrams) : "",
  yieldTyped: false,
  minutes: String(recipe.minutes),
  fridgeDays: String(recipe.fridgeDays),
  freezerDays: text(recipe.freezerDays),
  note: recipe.note,
  guess: recipe.guess,
});

const blank = (kind: PrepKind): Form => {
  const { minutes, fridgeDays, freezerDays } = KIND_DEFAULTS[kind];
  return formOf(
    { name: "", kind, mainInput: "", inputs: [], yieldGrams: 1, minutes, fridgeDays, freezerDays, note: "", guess: false },
    false,
  );
};

/** A number above zero, `null` if the box is empty, or NaN if it holds something else. */
function amount(value: string): number | null {
  if (!value.trim()) return null;
  const number = Number(value.replace(",", "."));
  return number > 0 ? number : NaN;
}

/** The weight shown while untouched: exact for weights, otherwise scaled from before. */
function shownGrams(row: Row): string {
  const qty = amount(row.qty) || null;
  const next = { qty, unit: row.qty.trim() ? row.unit : null };
  if (row.grams !== null && !isWeightUnit(next.unit)) return row.grams;
  const base = row.base && same(row.base.name, row.name) ? row.base : undefined;
  return text(gramsFor(next, base));
}

function inputsOf(rows: Row[]): PrepInput[] | string {
  const inputs: PrepInput[] = [];
  for (const row of rows) {
    const name = row.name.trim();
    // A row added and never filled in is just dropped.
    if (!name && !row.qty.trim()) continue;
    if (!name) return "Every input needs a name.";
    const qty = amount(row.qty);
    const grams = amount(shownGrams(row));
    if (Number.isNaN(qty) || Number.isNaN(grams)) return `The amounts for ${name} must be numbers above zero, or empty.`;
    inputs.push({ name, qty, unit: qty === null ? null : row.unit, grams: qty === null ? null : grams });
  }
  return inputs;
}

/** The form as the server takes it, or what is wrong with it. */
function draftOf(form: Form): TemplateDraft | string {
  const inputs = inputsOf(form.rows);
  if (typeof inputs === "string") return inputs;
  const typed = form.yieldTyped ? amount(form.yield) : null;
  if (Number.isNaN(typed)) return "Give the yield in grams, or leave it empty.";
  const minutes = Number(form.minutes);
  const fridgeDays = Number(form.fridgeDays);
  const freezerDays = amount(form.freezerDays);
  if (!form.minutes.trim() || !Number.isInteger(minutes)) return "Give the time in whole minutes.";
  if (!Number.isInteger(fridgeDays) || fridgeDays < 1) return "Say how many days it keeps in the fridge.";
  if (Number.isNaN(freezerDays)) return "Give the freezer days as a number, or leave it empty.";
  const { name, kind, mainInput, note } = form;
  return { name, kind, mainInput, inputs, yieldGrams: typed, minutes, fridgeDays, freezerDays, note };
}

const OTHER = "other";

export function Editor({
  store,
  template,
  onClose,
}: {
  store: PrepStore;
  /** Absent for a new one. */
  template?: TemplateView;
  onClose: () => void;
}) {
  const [form, setForm] = useState(() => (template ? formOf(template) : blank("grain")));
  const set = (patch: Partial<Form>) => setForm((now) => ({ ...now, ...patch }));
  const setRow = (key: number, patch: Partial<Row>) =>
    setForm((now) => ({ ...now, rows: now.rows.map((row) => (row.key === key ? { ...row, ...patch } : row)) }));

  const choices = PREP_TABLE.filter((row) => row.kind === form.kind).map((row) => row.name);
  const known = choices.find((choice) => same(choice, form.mainInput));
  const [chosen, setChosen] = useState(() => (known ?? (form.mainInput ? OTHER : "")));
  const [typed, setTyped] = useState(() => (known ? "" : form.mainInput));
  const locked = hasMainInput(form.kind);

  /** Another main ingredient: the table says what changes with it. */
  function swapTo(main: string) {
    const inputs = inputsOf(form.rows);
    if (typeof inputs === "string") return store.setFailure({ message: inputs });
    const figures = KIND_DEFAULTS[form.kind];
    const whole = (value: string, fallback: number) => (Number.isInteger(Number(value)) && Number(value) > 0 ? Number(value) : fallback);
    const recipe = {
      name: form.name,
      kind: form.kind,
      mainInput: form.mainInput,
      inputs,
      yieldGrams: null,
      minutes: whole(form.minutes, figures.minutes),
      fridgeDays: whole(form.fridgeDays, figures.fridgeDays),
      freezerDays: amount(form.freezerDays) || null,
      note: form.note,
    };
    void store.run("Updating the amounts…", async () => {
      const next = await store.request<PrepRecipe>("POST", "/api/prep/adapt", { recipe, mainInput: main });
      setForm(formOf(next));
    });
  }

  function save(event: FormEvent) {
    event.preventDefault();
    const draft = draftOf(form);
    if (typeof draft === "string") return store.setFailure({ message: draft });
    const url = template ? `/api/prep/templates/${template.id}` : "/api/prep/templates";
    void store.send(template ? "PUT" : "POST", store.at(url), draft, "Saving…", onClose);
  }

  const yieldGrams = amount(form.yield);
  // Cans and cooked beans are already boiled.
  const dryKidneyBeans = form.rows.some(
    (row) =>
      /\b(?:kidney beans?|cannellini)\b/i.test(row.name) &&
      !/\b(?:canned|cooked|tinned|jarred)\b/i.test(row.name) &&
      row.unit !== "can" &&
      row.unit !== "jar",
  );

  return (
    <form className="flex flex-col gap-3 border-t border-stone-200 pt-3" onSubmit={save} noValidate>
      {!template && (
        <Field label="Kind">
          <select
            className={inputClass}
            value={form.kind}
            onChange={(event) => {
              setForm({ ...blank(event.target.value as PrepKind), name: form.name });
              setChosen("");
              setTyped("");
            }}
          >
            {PREP_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {PREP_KIND_LABELS[kind]}
              </option>
            ))}
          </select>
        </Field>
      )}

      {(choices.length > 0 || locked) && (
        <Field label="Main ingredient" hint="Changing it updates the water, yield, time and keeping time.">
          <select
            className={inputClass}
            value={chosen}
            disabled={store.disabled}
            onChange={(event) => {
              setChosen(event.target.value);
              if (event.target.value && event.target.value !== OTHER) swapTo(event.target.value);
            }}
          >
            <option value="">Choose…</option>
            {choices.map((choice) => (
              <option key={choice} value={choice}>
                {choice}
              </option>
            ))}
            <option value={OTHER}>Something else…</option>
          </select>
        </Field>
      )}
      {chosen === OTHER && (
        <div className="flex items-end gap-2">
          <div className="min-w-0 flex-1">
            <Field label="Which ingredient?">
              <input
                className={inputClass}
                value={typed}
                maxLength={PANTRY_LIMITS.nameLength}
                onChange={(event) => setTyped(event.target.value)}
              />
            </Field>
          </div>
          <button
            type="button"
            className={buttonClass.secondary}
            disabled={store.disabled || !typed.trim()}
            onClick={() => swapTo(typed.trim())}
          >
            Use it
          </button>
        </div>
      )}

      <Field label="Name">
        <input
          className={inputClass}
          value={form.name}
          maxLength={PREP_LIMITS.name}
          onChange={(event) => set({ name: event.target.value })}
        />
      </Field>

      <fieldset className="flex min-w-0 flex-col gap-3">
        <legend className="mb-1 font-medium">For one batch</legend>
        {form.rows.map((row, index) => {
          const main = locked && !!form.mainInput && same(row.name, form.mainInput) && !!row.base;
          const label = row.name.trim() || `input ${index + 1}`;
          return (
            <div key={row.key} className="flex flex-col gap-2 rounded-lg border border-stone-200 p-2">
              <input
                className={`${inputClass} ${main ? "!bg-stone-100" : ""}`}
                aria-label={`Name of input ${index + 1}`}
                placeholder="Ingredient"
                readOnly={main}
                value={row.name}
                maxLength={PANTRY_LIMITS.nameLength}
                onChange={(event) => setRow(row.key, { name: event.target.value })}
              />
              <div className="grid grid-cols-3 gap-2">
                <input
                  className={inputClass}
                  inputMode="decimal"
                  aria-label={`Amount of ${label}`}
                  placeholder="Amount"
                  value={row.qty}
                  onChange={(event) => setRow(row.key, { qty: event.target.value, grams: null })}
                />
                <select
                  className={inputClass}
                  aria-label={`Unit of ${label}`}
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
                  className={inputClass}
                  inputMode="decimal"
                  aria-label={`Weight of ${label} in grams`}
                  placeholder="Grams"
                  disabled={isWeightUnit(row.unit)}
                  value={shownGrams(row)}
                  onChange={(event) => setRow(row.key, { grams: event.target.value })}
                />
              </div>
              {!main && (
                <button
                  type="button"
                  className={`${buttonClass.secondary} self-start`}
                  onClick={() => set({ rows: form.rows.filter((other) => other.key !== row.key) })}
                >
                  Remove {label}
                </button>
              )}
            </div>
          );
        })}
        <button
          type="button"
          className={buttonClass.secondary}
          disabled={form.rows.length >= PREP_LIMITS.inputs}
          onClick={() => set({ rows: [...form.rows, rowOf()] })}
        >
          Add an ingredient
        </button>
      </fieldset>

      {dryKidneyBeans && (
        <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-900">{KIDNEY_BEAN_WARNING}</p>
      )}
      {form.guess && (
        <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-900">
          The water, yield, time and keeping time here are guesses. Check them and change any that are off.
        </p>
      )}
      <div className="grid grid-cols-2 gap-2">
        <Field label="Makes (grams)">
          <input
            className={inputClass}
            inputMode="decimal"
            placeholder="Worked out"
            value={form.yield}
            onChange={(event) => set({ yield: event.target.value, yieldTyped: !!event.target.value.trim() })}
          />
        </Field>
        <Field label="Time (minutes)">
          <input
            className={inputClass}
            inputMode="numeric"
            value={form.minutes}
            onChange={(event) => set({ minutes: event.target.value })}
          />
        </Field>
        <Field label="Days in fridge">
          <input
            className={inputClass}
            inputMode="numeric"
            value={form.fridgeDays}
            onChange={(event) => set({ fridgeDays: event.target.value })}
          />
        </Field>
        <Field label="Days in freezer">
          <input
            className={inputClass}
            inputMode="numeric"
            placeholder="Don't freeze"
            value={form.freezerDays}
            onChange={(event) => set({ freezerDays: event.target.value })}
          />
        </Field>
      </div>
      {yieldGrams !== null && yieldGrams > 0 && (
        <p className="text-sm text-stone-600">Yield: about {formatWeight(yieldGrams, store.units)}.</p>
      )}
      {Number(form.fridgeDays) > 4 && (
        <p className="text-sm text-amber-800">
          US food-safety guidance for cooked food is 3 to 4 days in the fridge. Keep it longer only if you know it is safe.
        </p>
      )}
      <Field label="Note" hint="Anything short to remember. Not cooking steps.">
        <input
          className={inputClass}
          value={form.note}
          maxLength={PREP_LIMITS.note}
          onChange={(event) => set({ note: event.target.value })}
        />
      </Field>
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={buttonClass.primary} disabled={store.disabled}>
          Save template
        </button>
        <button type="button" className={buttonClass.secondary} onClick={onClose}>
          Cancel
        </button>
      </div>
    </form>
  );
}
