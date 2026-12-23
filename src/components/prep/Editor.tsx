"use client";

import { readNumber, type NumberRules } from "@/lib/number-input";
import { useId, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { ActionBar } from "@/components/shell/ActionBar";
import { buttonClass, Field, focusFirstInvalid, inputClass, PageHead, Toggle, without } from "@/components/ui";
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

/** A message for each field that is wrong, by the field's key. */
type Problems = Record<string, string>;

const NEEDS_AMOUNT = "Enter an amount for this weight.";
/** The fields that stay in view beside the yield and keeping time; every other one is with the ingredients. */
const KEEPING_FIELDS = ["yield", "minutes", "readyDays", "fridgeDays", "freezerDays", "portions", "bowlGrams"];

function readOptional(text: string, rules: NumberRules) {
  return text.trim() ? readNumber(text, rules) : { value: null };
}

/** The number read, noting a refusal against its field. A draft with any refusal is never sent. */
function noting<T>(problems: Problems, field: string, read: { value: T } | { error: string }): T {
  if ("value" in read) return read.value;
  problems[field] = read.error;
  return null as T;
}

/** The inputs as typed, and every box among them that is wrong. */
function inputsOf(rows: Row[]): { inputs: PrepInput[]; problems: Problems } {
  const inputs: PrepInput[] = [];
  const problems: Problems = {};
  rows.forEach((row, index) => {
    const name = row.name.trim();
    if (!name && !row.qty.trim() && !row.grams?.trim()) return;
    const label = name || `input ${index + 1}`;
    if (!name) problems[`name-${row.key}`] = "Every input needs a name.";
    const qty = readOptional(row.qty, { what: `the amount of ${label}`, max: PANTRY_LIMITS.maxQty });
    if ("error" in qty) problems[`qty-${row.key}`] = qty.error;
    // A weight typed as the amount is refused once, under the amount.
    const grams = readOptional(shownGrams(row), { what: `the weight of ${label}`, max: PANTRY_LIMITS.maxGrams });
    if ("error" in grams) problems[`${isWeightUnit(row.unit) ? "qty" : "grams"}-${row.key}`] ??= grams.error;
    if ("error" in qty || "error" in grams) return;
    if (qty.value === null && grams.value !== null) problems[`qty-${row.key}`] = NEEDS_AMOUNT;
    else if (name) inputs.push({ name, qty: qty.value, unit: qty.value === null ? null : row.unit, grams: grams.value });
  });
  return { inputs, problems };
}

function draftOf(form: Form): { draft: TemplateDraft } | { problems: Problems } {
  const { name, kind, mainInput, note } = form;
  const problems: Problems = {};
  if (hasMainInput(kind) && !mainInput.trim()) problems.main = "Choose a main ingredient.";
  if (!name.trim()) problems.name = "Give it a name.";
  const rows = inputsOf(form.rows);
  Object.assign(problems, rows.problems);
  if (!rows.inputs.length && !Object.keys(rows.problems).length) problems.inputs = "Add at least one ingredient.";

  const yieldGrams = noting(problems, "yield",
    readOptional(form.yieldTyped ? form.yield : "", { what: "the yield in grams", max: PREP_LIMITS.maxYield }));
  const ferment = kind === "ferment";
  const minutes = noting(problems, "minutes",
    readNumber(form.minutes, { what: "the time in minutes", whole: true, allowZero: true, max: PREP_LIMITS.maxMinutes }));
  const readyDays = noting(problems, "readyDays", readNumber(ferment ? form.readyDays : "0", {
    what: "the days to ferment", whole: true, allowZero: !ferment, max: PREP_LIMITS.maxReadyDays,
  }));
  const fridgeDays = noting(problems, "fridgeDays",
    readNumber(form.fridgeDays, { what: "the days in the fridge", whole: true, max: maxFridgeDays(kind) }));
  const freezerDays = noting(problems, "freezerDays", readOptional(fridgeOnly(kind) ? "" : form.freezerDays, {
    what: "the days in the freezer", whole: true, max: PREP_LIMITS.maxFreezerDays,
  }));
  const portions = noting(problems, "portions", form.breakfast
    ? readNumber(form.portions, { what: "the number of servings", min: 1, max: PREP_LIMITS.maxPortions })
    : { value: null });
  const bowlGrams = noting(problems, "bowlGrams",
    readOptional(inBowls(kind) && !form.breakfast ? form.bowlGrams : "", { what: "the weight in a bowl", max: 2000 }));
  if (Object.keys(problems).length) return { problems };
  return {
    draft: {
      name, kind, mainInput, inputs: rows.inputs, note, yieldGrams, minutes, fridgeDays, freezerDays, bowlGrams,
      ...(form.breakfast && { breakfast: true, portions }), ...(form.method && { method: form.method }),
      ...(ferment && { readyDays }),
    },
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
  const [problems, setProblems] = useState<Problems>({});
  const error = (field: string) => problems[field];
  const clear = (...fields: string[]) => setProblems((now) => fields.reduce((left, field) => without(left, field), now));
  const fail = (found: Problems) => {
    setProblems(found);
    if (Object.keys(found).some((field) => !KEEPING_FIELDS.includes(field))) setKeeping(false);
    requestAnimationFrame(() => {
      // "Add an ingredient" is a button, so it can't be marked invalid. Only main and name come before it.
      if (found.inputs && !found.main && !found.name) document.getElementById(formId + "-add")?.focus();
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
    const { inputs, problems: wrong } = inputsOf(form.rows);
    if (Object.keys(wrong).length) return fail({ ...("mainInput" in change ? without(problems, "main") : problems), ...wrong });
    // The amounts and times are about to be replaced; the name and bowl weight stay as typed.
    setProblems(({ name, bowlGrams }) => ({ ...(name && { name }), ...(bowlGrams && { bowlGrams }) }));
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
    const read = draftOf(form);
    if ("problems" in read) return fail(read.problems);
    setProblems({});
    const url = template ? `/api/prep/templates/${template.id}` : "/api/prep/templates";
    void store.send(template ? "PUT" : "POST", store.at(url), read.draft, "Saving…", onClose);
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
    <form id={formId} ref={root} className="flex flex-col gap-3" onSubmit={save} noValidate>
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
              setProblems({});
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
              clear("main");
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
          onChange={(event) => { set({ name: event.target.value }); clear("name"); }}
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
                  onChange={(event) => { setRow(row.key, { name: event.target.value }); clear(`name-${row.key}`); }}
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
                    onChange={(event) => {
                      setRow(row.key, { qty: event.target.value, grams: null });
                      clear(`qty-${row.key}`, `grams-${row.key}`);
                    }}
                  />
                </Field>
                <Field label="Unit">
                  <select
                    className={inputClass}
                    aria-label={`Unit of ${label}`}
                    value={row.unit}
                    onChange={(event) => {
                      setRow(row.key, { unit: event.target.value as Unit, grams: null });
                      clear(`qty-${row.key}`, `grams-${row.key}`);
                    }}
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
                    onChange={(event) => {
                      setRow(row.key, { grams: event.target.value });
                      // The amount's "needs a weight" message is about this box too.
                      clear(`grams-${row.key}`, ...(error(`qty-${row.key}`) === NEEDS_AMOUNT ? [`qty-${row.key}`] : []));
                    }}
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
                  onClick={() => {
                    set({ rows: form.rows.filter((other) => other.key !== row.key) });
                    clear(`name-${row.key}`, `qty-${row.key}`, `grams-${row.key}`);
                  }}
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
          onClick={() => { set({ rows: [...form.rows, rowOf()] }); clear("inputs"); }}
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
            onChange={(event) => { set({ yield: event.target.value, yieldTyped: !!event.target.value.trim() }); clear("yield"); }}
          />
        </Field>
        {ferment ? (
          <Field label="Days to ferment" error={error("readyDays")}>
            <input
              className={inputClass}
              inputMode="numeric"
              value={form.readyDays}
              onChange={(event) => { set({ readyDays: event.target.value }); clear("readyDays"); }}
            />
          </Field>
        ) : (
          <Field label="Time (minutes)" error={error("minutes")}>
            <input
              className={inputClass}
              inputMode="numeric"
              value={form.minutes}
              onChange={(event) => { set({ minutes: event.target.value }); clear("minutes"); }}
            />
          </Field>
        )}
        <Field label="Days in fridge" error={error("fridgeDays")}>
          <input
            className={inputClass}
            inputMode="numeric"
            value={form.fridgeDays}
            onChange={(event) => { set({ fridgeDays: event.target.value }); clear("fridgeDays"); }}
          />
        </Field>
        {fridgeOnly(form.kind) ? <p className="quiet self-end">Don’t freeze</p> : (
          <Field label="Days in freezer" error={error("freezerDays")}>
            <input
              className={inputClass}
              inputMode="numeric"
              placeholder="Don't freeze"
              value={form.freezerDays}
              onChange={(event) => { set({ freezerDays: event.target.value }); clear("freezerDays"); }}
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
        <Toggle pressed={form.breakfast} onClick={() => { set({ breakfast: !form.breakfast }); clear("portions", "bowlGrams"); }}>
          Eat it for breakfast
        </Toggle>
        {form.breakfast && (
          <Field label="Servings in one batch" error={error("portions")} hint="Each breakfast takes one serving for each person eating.">
            <input
              className={inputClass}
              inputMode="decimal"
              value={form.portions}
              onChange={(event) => { set({ portions: event.target.value }); clear("portions"); }}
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
            onChange={(event) => { set({ bowlGrams: event.target.value }); clear("bowlGrams"); }}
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
