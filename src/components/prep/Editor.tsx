"use client";

import { readNumber, type NumberRules } from "@/lib/number-input";
import { useId, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { ActionBar } from "@/components/shell/ActionBar";
import { buttonClass, Field, focusFirstInvalid, inputClass, PageHead, Toggle } from "@/components/ui";
import { formatWeight, gramsFor, isWeightUnit } from "@/lib/pantry/amounts";
import { PANTRY_LIMITS, UNITS, type Unit } from "@/lib/pantry/types";
import { fridgeLimit, safetyNote, warningFor } from "@/lib/prep/safety";
import { BOWL_GRAMS, KIND_DEFAULTS, PREP_TABLE } from "@/lib/prep/table";
import {
  fridgeOnly,
  hasMainInput,
  inBowls,
  maxFridgeDays,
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
import type { PrepStore } from "./usePrep";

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

interface Refusal { field: string; error: string }

function readOptional(text: string, rules: NumberRules) {
  return text.trim() ? readNumber(text, rules) : { value: null };
}

function inputsOf(rows: Row[]): PrepInput[] | Refusal {
  const inputs: PrepInput[] = [];
  for (const row of rows) {
    const name = row.name.trim();
    if (!name && !row.qty.trim() && !row.grams?.trim()) continue;
    if (!name) return { field: `name-${row.key}`, error: "Every input needs a name." };
    const qty = readOptional(row.qty, { what: `the amount of ${name}`, max: PANTRY_LIMITS.maxQty });
    if ("error" in qty) return { field: `qty-${row.key}`, error: qty.error };
    const grams = readOptional(shownGrams(row), { what: `the weight of ${name}`, max: PANTRY_LIMITS.maxGrams });
    if ("error" in grams) return { field: `${isWeightUnit(row.unit) ? "qty" : "grams"}-${row.key}`, error: grams.error };
    if (qty.value === null && grams.value !== null) return { field: `qty-${row.key}`, error: "Enter an amount for this weight." };
    inputs.push({ name, qty: qty.value, unit: qty.value === null ? null : row.unit, grams: grams.value });
  }
  return inputs;
}

function draftOf(form: Form): TemplateDraft | Refusal {
  const { name, kind, mainInput, note } = form;
  if (hasMainInput(kind) && !mainInput.trim()) return { field: "main", error: "Choose a main ingredient." };
  if (!name.trim()) return { field: "name", error: "Give it a name." };
  const inputs = inputsOf(form.rows);
  if (!Array.isArray(inputs)) return inputs;
  if (!inputs.length) return { field: "inputs", error: "Add at least one ingredient." };

  const typed = readOptional(form.yieldTyped ? form.yield : "", { what: "the yield in grams", max: PREP_LIMITS.maxYield });
  if ("error" in typed) return { field: "yield", error: typed.error };
  const ferment = kind === "ferment";
  const minutes = readNumber(form.minutes, { what: "the time in minutes", whole: true, allowZero: true, max: PREP_LIMITS.maxMinutes });
  if ("error" in minutes) return { field: "minutes", error: minutes.error };
  const readyDays = readNumber(ferment ? form.readyDays : "0", {
    what: "the days to ferment", whole: true, allowZero: !ferment, max: PREP_LIMITS.maxReadyDays,
  });
  if ("error" in readyDays) return { field: "readyDays", error: readyDays.error };
  const fridgeDays = readNumber(form.fridgeDays, { what: "the days in the fridge", whole: true, max: maxFridgeDays(kind) });
  if ("error" in fridgeDays) return { field: "fridgeDays", error: fridgeDays.error };
  const freezerDays = readOptional(fridgeOnly(kind) ? "" : form.freezerDays, {
    what: "the days in the freezer", whole: true, max: PREP_LIMITS.maxFreezerDays,
  });
  if ("error" in freezerDays) return { field: "freezerDays", error: freezerDays.error };
  const portions = form.breakfast
    ? readNumber(form.portions, { what: "the number of servings", min: 1, max: PREP_LIMITS.maxPortions })
    : { value: null };
  if ("error" in portions) return { field: "portions", error: portions.error };
  const bowlGrams = readOptional(inBowls(kind) && !form.breakfast ? form.bowlGrams : "", { what: "the weight in a bowl", max: 2000 });
  if ("error" in bowlGrams) return { field: "bowlGrams", error: bowlGrams.error };
  return {
    name, kind, mainInput, inputs, note, yieldGrams: typed.value, minutes: minutes.value,
    fridgeDays: fridgeDays.value, freezerDays: freezerDays.value, bowlGrams: bowlGrams.value,
    ...(form.breakfast && { breakfast: true, portions: portions.value }), ...(form.method && { method: form.method }),
    ...(ferment && { readyDays: readyDays.value }),
  };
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
  const formId = useId();
  const root = useRef<HTMLFormElement>(null);
  const [keeping, setKeeping] = useState(false);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const error = (field: string) => refusal?.field === field ? refusal.error : undefined;
  const fail = (problem: Refusal) => {
    setRefusal(problem);
    if (!["yield", "minutes", "readyDays", "fridgeDays", "freezerDays", "portions", "bowlGrams"].includes(problem.field)) {
      setKeeping(false);
    }
    requestAnimationFrame(() => {
      if (problem.field === "inputs") document.getElementById(formId + "-add")?.focus();
      else focusFirstInvalid(root.current);
    });
  };
  useLayoutEffect(() => {
    root.current?.closest(".leaf-scroll")?.scrollTo({ top: 0 });
  }, [keeping]);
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
    if (!Array.isArray(inputs)) return fail(inputs);
    setRefusal(null);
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
    if ("error" in draft) return fail(draft);
    setRefusal(null);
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
    <form id={formId} ref={root} className="flex flex-col gap-3" onSubmit={save}
      onChange={() => setRefusal(null)} noValidate>
      <PageHead kicker="Prep" dish={ferment ? 3 : 9}
        title={keeping ? "Yield and keeping time" : !template ? "New template" : ferment ? "Days to ferment" : "Edit template"} />
      <div className={keeping ? "hidden" : "contents"}>
        <Field label="Kind">
          <select
            className={inputClass}
            value={form.kind}
            disabled={!!template}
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

      {(choices.length > 0 || locked) && (
        <Field label="Main ingredient" error={error("main")} hint="Changing it updates the water, yield, time and keeping time.">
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

      <Field label="Name" error={error("name")}>
        <input
          className={inputClass}
          value={form.name}
          maxLength={PREP_LIMITS.name}
          onChange={(event) => set({ name: event.target.value })}
        />
      </Field>

      <fieldset className="flex min-w-0 flex-col gap-3">
        <legend className="section-head">For one batch</legend>
        {form.rows.map((row, index) => {
          const main = locked && !!form.mainInput && same(row.name, form.mainInput) && !!row.base;
          const label = row.name.trim() || `input ${index + 1}`;
          return (
            <div key={row.key} className="flex flex-col gap-2 rounded-lg border border-stone-200 p-2">
              <Field label="Name" error={error(`name-${row.key}`)}>
                <input
                  className={`${inputClass} ${main ? "!bg-stone-100" : ""}`}
                  aria-label={`Name of input ${index + 1}`}
                  placeholder="Ingredient"
                  readOnly={main}
                  value={row.name}
                  maxLength={PANTRY_LIMITS.nameLength}
                  onChange={(event) => setRow(row.key, { name: event.target.value })}
                />
              </Field>
              <div className="grid grid-cols-3 gap-2">
                <Field label="Amount" error={error(`qty-${row.key}`)}>
                  <input
                    className={inputClass}
                    inputMode="decimal"
                    aria-label={`Amount of ${label}`}
                    placeholder="Amount"
                    value={row.qty}
                    onChange={(event) => setRow(row.key, { qty: event.target.value, grams: null })}
                  />
                </Field>
                <Field label="Unit">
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
                </Field>
                <Field label="Grams" error={error(`grams-${row.key}`)}>
                  <input
                    className={inputClass}
                    inputMode="decimal"
                    aria-label={`Weight of ${label} in grams`}
                    placeholder="Grams"
                    disabled={isWeightUnit(row.unit)}
                    value={shownGrams(row)}
                    onChange={(event) => setRow(row.key, { grams: event.target.value })}
                  />
                </Field>
              </div>
              {mix && row.base && same(row.name, row.base.name) && !SEASONING.test(row.name) && (
                <Field label="Swap for">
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
                </Field>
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
          id={formId + "-add"}
          aria-describedby={error("inputs") ? formId + "-inputs" : undefined}
          disabled={form.rows.length >= PREP_LIMITS.inputs}
          onClick={() => set({ rows: [...form.rows, rowOf()] })}
        >
          Add an ingredient
        </button>
        {error("inputs") && <p className="field-error" role="alert" id={formId + "-inputs"}>{error("inputs")}</p>}
      </fieldset>

      {warning && <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-900">{warning}</p>}
      {safety && <p className="text-sm text-stone-700">{safety}</p>}
      {form.guess && (
        <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-900">
          The water, yield, time and keeping time here are guesses. Check them and change any that are off.
        </p>
      )}
      <button type="button" className="link" onClick={() => setKeeping(true)}>Yield and keeping time</button>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Makes (grams)" error={error("yield")}>
          <input
            className={inputClass}
            inputMode="decimal"
            placeholder="Worked out"
            value={form.yield}
            onChange={(event) => set({ yield: event.target.value, yieldTyped: !!event.target.value.trim() })}
          />
        </Field>
        {ferment ? (
          <Field label="Days to ferment" error={error("readyDays")}>
            <input
              className={inputClass}
              inputMode="numeric"
              value={form.readyDays}
              onChange={(event) => set({ readyDays: event.target.value })}
            />
          </Field>
        ) : (
          <Field label="Time (minutes)" error={error("minutes")}>
            <input
              className={inputClass}
              inputMode="numeric"
              value={form.minutes}
              onChange={(event) => set({ minutes: event.target.value })}
            />
          </Field>
        )}
        <Field label="Days in fridge" error={error("fridgeDays")}>
          <input
            className={inputClass}
            inputMode="numeric"
            value={form.fridgeDays}
            onChange={(event) => set({ fridgeDays: event.target.value })}
          />
        </Field>
        {fridgeOnly(form.kind) ? <p className="quiet self-end">Don’t freeze</p> : (
          <Field label="Days in freezer" error={error("freezerDays")}>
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
          <Field label="Servings in one batch" error={error("portions")} hint="Each breakfast takes one serving for each person eating.">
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
          label="In a lunch bowl (grams per person)" error={error("bowlGrams")}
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
      {keeping && <button type="button" className="link" onClick={() => setKeeping(false)}>Back to ingredients</button>}
      <ActionBar>
        <button type="button" className="link" disabled={store.disabled} onClick={() => {
          store.setFailure(null);
          onClose();
        }}>Cancel</button>
        <button type="submit" form={formId} className={buttonClass.primary} disabled={store.disabled}>Save template</button>
      </ActionBar>
    </form>
  );
}
