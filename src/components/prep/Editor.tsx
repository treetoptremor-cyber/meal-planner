"use client";

import { readNumber } from "@/lib/number-input";
import { useState, type FormEvent } from "react";
import { buttonClass, Field, inputClass, Toggle } from "@/components/ui";
import { formatWeight, gramsFor, isWeightUnit } from "@/lib/pantry/amounts";
import { PANTRY_LIMITS, UNITS, type Unit } from "@/lib/pantry/types";
import { fridgeLimit, safetyNote, warningFor } from "@/lib/prep/safety";
import { BOWL_GRAMS, KIND_DEFAULTS, PREP_TABLE } from "@/lib/prep/table";
import {
  fridgeOnly,
  hasMainInput,
  inBowls,
  METHOD_LABELS,
  PREP_KIND_LABELS,
  PREP_KINDS,
  PREP_LIMITS,
  type Method,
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
  /** Empty until chosen, which leaves it to the household's equipment. */
  method: Method | "";
  /** The methods that suit it. */
  methods: Method[];
  mainInput: string;
  rows: Row[];
  yield: string;
  /** Whether the user typed the yield. Otherwise it is worked out from the amounts. */
  yieldTyped: boolean;
  minutes: string;
  readyDays: string;
  fridgeDays: string;
  freezerDays: string;
  note: string;
  guess: boolean;
  /** Made to be eaten at breakfast, and how many servings a batch makes. */
  breakfast: boolean;
  portions: string;
  /** Grams of it in one person's lunch bowl. Empty for the usual figure. */
  bowlGrams: string;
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

const methodsOfKind = (kind: PrepKind) => Object.keys(KIND_DEFAULTS[kind].methods) as Method[];

const formOf = (recipe: PrepRecipe, methods: Method[], yieldShown = true): Form => ({
  name: recipe.name,
  kind: recipe.kind,
  method: recipe.method,
  methods,
  mainInput: recipe.mainInput,
  rows: recipe.inputs.map(rowOf),
  yield: yieldShown ? String(recipe.yieldGrams) : "",
  yieldTyped: false,
  minutes: String(recipe.minutes),
  readyDays: String(recipe.readyDays),
  fridgeDays: String(recipe.fridgeDays),
  freezerDays: text(recipe.freezerDays),
  note: recipe.note,
  guess: recipe.guess,
  breakfast: !!recipe.breakfast,
  portions: text(recipe.portions ?? null),
  bowlGrams: text(recipe.bowlGrams ?? null),
});

const blank = (kind: PrepKind): Form => {
  const defaults = KIND_DEFAULTS[kind];
  const methods = methodsOfKind(kind);
  return {
    name: "",
    kind,
    method: "",
    methods,
    mainInput: "",
    rows: [],
    yield: "",
    yieldTyped: false,
    minutes: String(defaults.methods[methods[0]]!.minutes),
    readyDays: String(defaults.readyDays ?? 0),
    fridgeDays: String(defaults.fridgeDays),
    freezerDays: text(defaults.freezerDays),
    note: "",
    guess: false,
    breakfast: false,
    portions: "",
    bowlGrams: "",
  };
};

/** A number above zero, `null` if the box is empty, or NaN if it holds something else. */
function amount(value: string): number | null {
  if (!value.trim()) return null;
  const read = readNumber(value, { what: "an amount" });
  return "value" in read ? read.value : NaN;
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
  const ferment = form.kind === "ferment";
  const minutes = Number(form.minutes);
  const readyDays = Number(form.readyDays);
  const fridgeDays = Number(form.fridgeDays);
  const freezerDays = fridgeOnly(form.kind) ? null : amount(form.freezerDays);
  if (!form.minutes.trim() || !Number.isInteger(minutes)) return "Give the time in whole minutes.";
  if (ferment && (!Number.isInteger(readyDays) || readyDays < 1)) return "Say how many days it takes to ferment.";
  if (!Number.isInteger(fridgeDays) || fridgeDays < 1) return "Say how many days it keeps in the fridge.";
  if (Number.isNaN(freezerDays)) return "Give the freezer days as a number, or leave it empty.";
  const { name, kind, mainInput, note } = form;
  const portions = form.breakfast ? amount(form.portions) : null;
  if (form.breakfast && (portions === null || Number.isNaN(portions))) return "Say how many servings a batch makes.";
  const bowlGrams = inBowls(kind) ? amount(form.bowlGrams) : null;
  if (Number.isNaN(bowlGrams)) return "Give the amount in a bowl in grams, or leave it empty.";
  const draft = { name, kind, mainInput, inputs, yieldGrams: typed, minutes, fridgeDays, freezerDays, note, bowlGrams };
  return { ...draft, ...(form.breakfast && { breakfast: true, portions }), ...(form.method && { method: form.method }), ...(ferment && { readyDays }) };
}

const OTHER = "other";

/** The inputs of a roasted mix that can be traded for another vegetable. */
const VEGETABLES = PREP_TABLE.filter((row) => row.kind === "roasted_veg").map((row) => row.name);
const SEASONING = /\b(?:oil|salt|pepper flakes|black pepper|vinegar|sauce|paste|honey|syrup|water|garlic powder|cumin|paprika)\b/i;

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
  const [form, setForm] = useState(() => (template ? formOf(template, template.methods) : blank("grain")));
  const set = (patch: Partial<Form>) => setForm((now) => ({ ...now, ...patch }));
  const setRow = (key: number, patch: Partial<Row>) =>
    setForm((now) => ({ ...now, rows: now.rows.map((row) => (row.key === key ? { ...row, ...patch } : row)) }));

  // A roasted mix is built around nothing in particular: each vegetable swaps on its own.
  const mix = form.kind === "roasted_veg";
  const ferment = form.kind === "ferment";
  const choices = mix ? [] : PREP_TABLE.filter((row) => row.kind === form.kind).map((row) => row.name);
  const known = choices.find((choice) => same(choice, form.mainInput));
  const [chosen, setChosen] = useState(() => (known ?? (form.mainInput ? OTHER : "")));
  const [typed, setTyped] = useState(() => (known ? "" : form.mainInput));
  const locked = hasMainInput(form.kind);

  /** One change the table has figures for: the amounts and times come back from the server. */
  function adapt(change: { mainInput: string } | { method: Method } | { swap: { from: string; to: string } }) {
    const inputs = inputsOf(form.rows);
    if (typeof inputs === "string") return store.setFailure({ message: inputs });
    const defaults = KIND_DEFAULTS[form.kind];
    const whole = (value: string, fallback: number) => (Number.isInteger(Number(value)) && Number(value) > 0 ? Number(value) : fallback);
    const recipe = {
      name: form.name,
      kind: form.kind,
      ...(form.method && { method: form.method }),
      mainInput: form.mainInput,
      inputs,
      yieldGrams: null,
      minutes: whole(form.minutes, 0),
      readyDays: whole(form.readyDays, defaults.readyDays ?? 0),
      fridgeDays: whole(form.fridgeDays, defaults.fridgeDays),
      freezerDays: amount(form.freezerDays) || null,
      note: form.note,
      ...(form.breakfast && { breakfast: true, portions: amount(form.portions) || null }),
    };
    void store.run("Updating the amounts…", async () => {
      const next = await store.request<PrepRecipe & { methods: Method[] }>("POST", "/api/prep/adapt", { recipe, ...change });
      setForm({ ...formOf(next, next.methods), bowlGrams: form.bowlGrams });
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
  // Checked as it is typed: kidney beans, and the salt in a ferment.
  const warning = warningFor(
    form.rows
      .filter((row) => row.name.trim())
      .map((row) => ({ name: row.name, unit: row.unit, grams: amount(shownGrams(row)) || null })),
    form.kind,
  );
  const safety = safetyNote(form.kind, form.mainInput, form.rows);
  const limit = fridgeLimit(form.kind, form.mainInput);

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
              if (event.target.value && event.target.value !== OTHER) adapt({ mainInput: event.target.value });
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
            onClick={() => adapt({ mainInput: typed.trim() })}
          >
            Use it
          </button>
        </div>
      )}

      {(form.methods.length > 1 || form.methods[0] !== "none") && (
        <Field label="Cooking method" hint="Changing it updates the water, time and yield.">
          <select
            className={inputClass}
            value={form.method}
            disabled={store.disabled}
            onChange={(event) => {
              const method = event.target.value as Method;
              // With nothing listed yet there is nothing to work out again.
              if (form.rows.length) adapt({ method });
              else set({ method });
            }}
          >
            {!form.method && <option value="">Choose…</option>}
            {form.methods.map((method) => (
              <option key={method} value={method}>
                {METHOD_LABELS[method]}
              </option>
            ))}
          </select>
        </Field>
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
              {mix && row.base && same(row.name, row.base.name) && !SEASONING.test(row.name) && (
                <select
                  className={inputClass}
                  aria-label={`Swap ${label} for`}
                  value=""
                  disabled={store.disabled}
                  onChange={(event) => adapt({ swap: { from: row.base!.name, to: event.target.value } })}
                >
                  <option value="">Swap {label} for…</option>
                  {VEGETABLES.filter((name) => !same(name, row.name)).map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              )}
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

      {warning && <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-900">{warning}</p>}
      {safety && <p className="text-sm text-stone-700">{safety}</p>}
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
        {ferment ? (
          <Field label="Days to ferment">
            <input
              className={inputClass}
              inputMode="numeric"
              value={form.readyDays}
              onChange={(event) => set({ readyDays: event.target.value })}
            />
          </Field>
        ) : (
          <Field label="Time (minutes)">
            <input
              className={inputClass}
              inputMode="numeric"
              value={form.minutes}
              onChange={(event) => set({ minutes: event.target.value })}
            />
          </Field>
        )}
        <Field label="Days in fridge">
          <input
            className={inputClass}
            inputMode="numeric"
            value={form.fridgeDays}
            onChange={(event) => set({ fridgeDays: event.target.value })}
          />
        </Field>
        {!fridgeOnly(form.kind) && (
          <Field label="Days in freezer">
            <input
              className={inputClass}
              inputMode="numeric"
              placeholder="Don't freeze"
              value={form.freezerDays}
              onChange={(event) => set({ freezerDays: event.target.value })}
            />
          </Field>
        )}
      </div>
      {yieldGrams !== null && yieldGrams > 0 && (
        <p className="text-sm text-stone-600">Yield: about {formatWeight(yieldGrams, store.units)}.</p>
      )}
      {limit && Number(form.fridgeDays) > limit.days && <p className="text-sm text-amber-800">{limit.text}</p>}
      <fieldset className="flex min-w-0 flex-col gap-2">
        <legend className="mb-1 font-medium">Breakfast</legend>
        <Toggle pressed={form.breakfast} onClick={() => set({ breakfast: !form.breakfast })}>
          Eat it for breakfast
        </Toggle>
        {form.breakfast && (
          <Field label="Servings in one batch" hint="Each breakfast takes one serving for each person eating.">
            <input
              className={inputClass}
              inputMode="decimal"
              value={form.portions}
              onChange={(event) => set({ portions: event.target.value })}
            />
          </Field>
        )}
      </fieldset>
      {inBowls(form.kind) && !form.breakfast && (
        <Field
          label="In a lunch bowl (grams per person)"
          hint={`A rough amount for one person's prep bowl. Left empty, about ${BOWL_GRAMS[form.kind]} g.`}
        >
          <input
            className={inputClass}
            inputMode="decimal"
            placeholder={`About ${BOWL_GRAMS[form.kind]}`}
            value={form.bowlGrams}
            onChange={(event) => set({ bowlGrams: event.target.value })}
          />
        </Field>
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
