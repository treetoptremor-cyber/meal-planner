"use client";

import { readNumber, type NumberRules } from "@/lib/number-input";
import { useId, useState, type FormEvent } from "react";
import { ActionBar } from "@/components/shell/ActionBar";
import { Icon } from "@/components/shell/Icons";
import { useNotebook } from "@/components/shell/context";
import { cardBody } from "@/lib/library/validation";
import { buttonClass, Field, focusFirstInvalid, inputClass, Toggle, PageHead, Notice } from "@/components/ui";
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
  const next = { qty: amount(row.qty) || null, unit: row.qty.trim() ? row.unit : null };
  if (row.grams !== null && !isWeightUnit(next.unit)) return row.grams;
  const same = row.base && row.base.name === row.name.trim() ? row.base : undefined;
  return text(gramsFor(next, same));
}

/** Tags the planner reads, offered as switches. */
const PLANNER_TAGS = [
  ["packs well", "Packs well for lunch"],
  ["doesn't keep", "Doesn't keep overnight"],
] as const;

const tagList = (value: string) =>
  value
    .split(",")
    .map((tag) => tag.trim())
    .filter(Boolean);
const hasTag = (value: string, tag: string) => tagList(value).some((other) => other.toLowerCase() === tag);
const withoutTag = (value: string, tag: string) => tagList(value).filter((other) => other.toLowerCase() !== tag);

/** A number above zero, `null` if the box is empty, or NaN if it holds something else. */
function amount(value: string): number | null {
  if (!value.trim()) return null;
  const read = readNumber(value, { what: "an amount" });
  return "value" in read ? read.value : NaN;
}

/** As `amount`, but saying what is wrong. Every box here may be left empty. */
function optionalNumber(value: string, rules: NumberRules): { value: number | null; error?: string } {
  if (!value.trim()) return { value: null };
  const read = readNumber(value, rules);
  return "value" in read ? { value: read.value } : { value: null, error: read.error };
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
  const [ingredientsOpen, setIngredientsOpen] = useState(false);
  /** A message for each field that needs fixing, by field. */
  const [errors, setErrors] = useState<Record<string, string>>({});
  // Editing a field takes its message away and leaves the others.
  const edited = (keys: string[]) =>
    setErrors((current) => Object.fromEntries(Object.entries(current).filter(([key]) => !keys.includes(key))));
  const set = (patch: Partial<typeof form>) => {
    edited(Object.keys(patch));
    setForm({ ...form, ...patch });
  };
  const setRow = (key: number, patch: Partial<Row>) => {
    edited(Object.keys(patch).map((field) => `row:${key}:${field}`));
    setRows(rows.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  };
  const rowsWrong = Object.keys(errors).some((key) => key.startsWith("row:"));
  const formId = useId();
  const notebook = useNotebook();
  const body = notebook?.[notebook.spread ? "right" : "left"].body;
  const showIngredients = (show: boolean) => {
    setIngredientsOpen(show);
    body?.scrollTo({ top: 0 });
  };
  const errorAt = (key: string) => errors[key] ?? null;

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const root = event.currentTarget;
    const wrong: Record<string, string> = {};
    const note = (key: string, message: string | undefined) => {
      if (message) wrong[key] ??= message;
    };
    const ingredients: CardDraft["ingredients"] = [];
    const rowKeys: number[] = [];
    for (const row of rows) {
      const name = row.name.trim();
      if (!name && !row.qty.trim() && !row.grams?.trim()) continue;
      const qty = optionalNumber(row.qty, { what: "the amount" });
      const grams = optionalNumber(isWeightUnit(row.unit) ? "" : (row.grams ?? ""), { what: "the weight in grams" });
      note(`row:${row.key}:qty`, qty.error);
      note(`row:${row.key}:grams`, grams.error);
      rowKeys.push(row.key);
      ingredients.push({ name, qty: qty.value, unit: qty.value === null ? null : row.unit, grams: grams.value });
    }
    const cookMinutes = optionalNumber(form.cookMinutes, { what: "the total time in minutes", whole: true, max: LIBRARY_LIMITS.cookMinutes });
    const servings = optionalNumber(form.servings, { what: "the servings", whole: true, max: 1000 });
    note("cookMinutes", cookMinutes.error);
    note("servings", servings.error);
    const draft: CardDraft = {
      title: form.title,
      summary: form.summary,
      creator: form.creator || null,
      cuisine: form.cuisine || null,
      tags: tagList(form.tags),
      cookMinutes: cookMinutes.value,
      mealTypes: form.mealTypes,
      note: form.note,
      ingredients,
      course: form.course,
      servings: servings.value,
    };
    for (const issue of cardBody.safeParse(draft).error?.issues ?? []) {
      const [field, index, part] = issue.path;
      note(field === "ingredients" ? `row:${rowKeys[Number(index)]}:${String(part)}` : String(field), issue.message);
    }
    setErrors(wrong);
    const keys = Object.keys(wrong);
    if (keys.length) {
      // The ingredients are a view of their own: open it when everything to fix is in there.
      setIngredientsOpen(keys.every((key) => key.startsWith("row:")));
      requestAnimationFrame(() => focusFirstInvalid(root));
      return;
    }
    void store.send("PUT", `/api/library/${card.id}`, draft, "Saving…", onClose);
  }

  return (
    <form id={formId} className="flex flex-col gap-3" onSubmit={save} noValidate>
      <PageHead
        kicker="Recipe library"
        title={ingredientsOpen ? "Ingredients for one serving" : form.course === "main" ? "Edit card" : "Extra"}
        dish={form.course === "main" ? 3 : 5}
      />
      {!ingredientsOpen && (
        <>
          <Field error={errorAt("title")} label="Title">
            <input
              className={inputClass}
              value={form.title}
              maxLength={LIBRARY_LIMITS.title}
              onChange={(event) => set({ title: event.target.value })}
            />
          </Field>
          <Field error={errorAt("summary")} label="Summary" hint="One or two sentences about the dish.">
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
            <fieldset className="col-span-2 min-w-0">
              <legend className="mb-2 font-medium">Kind</legend>
              <div className="flex gap-2">
                <Toggle pressed={form.course === "main"} onClick={() => set({ course: "main" })}>
                  Main
                </Toggle>
                <Toggle
                  pressed={form.course !== "main"}
                  onClick={() => set({ course: form.course === "main" ? "side" : form.course })}
                >
                  Extra
                </Toggle>
              </div>
            </fieldset>
            {form.course !== "main" && (
              <div className="col-span-2">
                <Field label="Kind of extra">
                  <select
                    className={inputClass}
                    value={form.course}
                    onChange={(event) => set({ course: event.target.value as Course })}
                  >
                    {COURSES.filter((course) => course !== "main").map((course) => (
                      <option key={course} value={course}>
                        {COURSE_LABELS[course]}
                      </option>
                    ))}
                  </select>
                </Field>
                <Notice tone="good">
                  An extra is never planned as a meal on its own. You add it to a meal, a day or the week.
                </Notice>
              </div>
            )}
            <Field error={errorAt("servings")} label="Makes (servings)">
              <input
                className={inputClass}
                inputMode="numeric"
                value={form.servings}
                onChange={(event) => set({ servings: event.target.value })}
              />
            </Field>
            <Field error={errorAt("cookMinutes")} label="Total minutes">
              <input
                className={inputClass}
                inputMode="numeric"
                value={form.cookMinutes}
                onChange={(event) => set({ cookMinutes: event.target.value })}
              />
            </Field>
          </div>
          <div>
            <Field error={errorAt("cuisine")} label="Cuisine">
              <input
                className={inputClass}
                value={form.cuisine}
                maxLength={LIBRARY_LIMITS.cuisine}
                onChange={(event) => set({ cuisine: event.target.value })}
              />
            </Field>
          </div>

          <button type="button" className="row justify-between" onClick={() => showIngredients(true)}>
            Ingredients for one serving <Icon name="next" size={14} />
          </button>
          {rowsWrong && <p role="alert" className="field-error">Check the ingredients.</p>}
          <Field error={errorAt("tags")} label="Tags" hint="Separate with commas.">
            <input className={inputClass} value={form.tags} onChange={(event) => set({ tags: event.target.value })} />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            {PLANNER_TAGS.map(([tag, label]) => (
              <Toggle
                key={tag}
                pressed={hasTag(form.tags, tag)}
                onClick={() =>
                  set({ tags: [...withoutTag(form.tags, tag), ...(hasTag(form.tags, tag) ? [] : [tag])].join(", ") })
                }
              >
                {label}
              </Toggle>
            ))}
          </div>
          <Field error={errorAt("creator")} label="Creator">
            <input
              className={inputClass}
              value={form.creator}
              maxLength={LIBRARY_LIMITS.creator}
              onChange={(event) => set({ creator: event.target.value })}
            />
          </Field>
          <Field error={errorAt("note")} label="Your note">
            <textarea
              className={`${inputClass} py-2`}
              rows={2}
              maxLength={LIBRARY_LIMITS.note}
              value={form.note}
              onChange={(event) => set({ note: event.target.value })}
            />
          </Field>
        </>
      )}
      {ingredientsOpen && (
        <>
          <fieldset className="flex min-w-0 flex-col gap-2">
            <legend className="sr-only">Ingredients for one serving</legend>
            <p className="text-sm text-stone-600">Amount, unit and weight in grams.</p>
            {rows.map((row, index) => (
              <div key={row.key} className="flex flex-col gap-2 rounded-lg border border-stone-200 p-2">
                <Field label="Name" error={errorAt(`row:${row.key}:name`)}>
                  <input
                    className={inputClass}
                    aria-label={`Ingredient ${index + 1} name`}
                    placeholder="Name"
                    value={row.name}
                    maxLength={PANTRY_LIMITS.nameLength}
                    onChange={(event) => setRow(row.key, { name: event.target.value })}
                  />
                </Field>
                <div className="grid grid-cols-3 gap-2">
                  <Field label="Amount" error={errorAt(`row:${row.key}:qty`)}>
                    <input
                      className={inputClass}
                      aria-label={`Ingredient ${index + 1} amount`}
                      placeholder="Amount"
                      inputMode="decimal"
                      value={row.qty}
                      onChange={(event) => setRow(row.key, { qty: event.target.value })}
                    />
                  </Field>
                  <Field label="Unit" error={errorAt(`row:${row.key}:unit`)}>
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
                  </Field>
                  <Field label="Grams" error={errorAt(`row:${row.key}:grams`)}>
                    <input
                      className={`${inputClass} read-only:bg-stone-100`}
                      aria-label={`Ingredient ${index + 1} grams`}
                      placeholder="Grams"
                      inputMode="decimal"
                      readOnly={isWeightUnit(row.unit)}
                      value={shownGrams(row)}
                      onChange={(event) => setRow(row.key, { grams: event.target.value })}
                    />
                  </Field>
                </div>
                <button
                  type="button"
                  className={`${buttonClass.danger} self-start`}
                  aria-label={`Remove ingredient ${index + 1}`}
                  onClick={() => {
                    edited(["name", "qty", "unit", "grams"].map((field) => `row:${row.key}:${field}`));
                    setRows(rows.filter((other) => other.key !== row.key));
                  }}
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

          <button type="button" className="link" onClick={() => showIngredients(false)}>
            Back to card
          </button>
        </>
      )}
      <ActionBar>
        <button type="button" className={buttonClass.secondary} disabled={store.disabled} onClick={onClose}>
          Cancel
        </button>
        <button type="submit" form={formId} className={buttonClass.primary} disabled={store.disabled}>
          Save card
        </button>
      </ActionBar>
    </form>
  );
}
