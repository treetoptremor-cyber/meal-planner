"use client";

import { Field, inputClass, Toggle } from "@/components/ui";
import { readNumber } from "@/lib/number-input";
import { gramsFor, isWeightUnit } from "@/lib/pantry/amounts";
import {
  CATEGORIES,
  CATEGORY_LABELS,
  isStapleCategory,
  PANTRY_LIMITS,
  STOCK_LABELS,
  STOCK_LEVELS,
  UNITS,
  type Category,
  type ItemDraft,
  type Unit,
} from "@/lib/pantry/types";

// Editable text for one item, so inputs can hold half-typed values.
export interface ItemForm {
  name: string;
  category: Category;
  kind: ItemDraft["kind"];
  qty: string;
  unit: Unit;
  /** Only what the user typed; `null` means "keep the estimate". */
  grams: string | null;
  status: ItemDraft["status"];
  useBy: string;
}

export const EMPTY_ITEM: ItemDraft = {
  name: "",
  category: "produce",
  kind: "tracked",
  qty: 1,
  unit: "item",
  grams: null,
  status: "in",
  useBy: null,
};

export const itemForm = (item: ItemDraft): ItemForm => ({
  name: item.name,
  category: item.category,
  kind: item.kind,
  qty: item.qty?.toString() ?? "1",
  unit: item.unit ?? "item",
  grams: null,
  status: item.status,
  useBy: item.useBy ?? "",
});

const estimate = (form: ItemForm, base: ItemDraft) => {
  if (form.kind === "staple") return base.grams;
  const typed = readNumber(form.qty, { what: "an amount" });
  const next = { qty: "value" in typed ? typed.value : null, unit: form.unit };
  // A staple has no amount to scale from, so its estimate carries over unchanged.
  return gramsFor(next, base.kind === "staple" ? { ...next, grams: base.grams } : base);
};

/** The field a message belongs under. */
export type ItemErrors = Partial<Record<"name" | "qty" | "grams", string>>;

/** The messages still to show after an edit: those under fields that weren't touched. */
export const stillWrong = (errors: ItemErrors, before: ItemForm, after: ItemForm): ItemErrors =>
  Object.fromEntries(Object.entries(errors).filter(([field]) => before[field as keyof ItemErrors] === after[field as keyof ItemErrors]));

/** The item a form describes, or what to fix under every field that needs it. `base` is what it started as. */
export function readItemForm(form: ItemForm, base: ItemDraft): { item: ItemDraft } | { errors: ItemErrors } {
  const name = form.name.trim();
  const errors: ItemErrors = {};
  if (!name) errors.name = "Enter a name.";
  const tracked = form.kind === "tracked";
  let qty: number | null = null;
  if (tracked) {
    const read = readNumber(form.qty, { what: `an amount for ${name || "this item"}`, max: PANTRY_LIMITS.maxQty });
    if ("error" in read) errors.qty = read.error;
    else qty = read.value;
  }
  let grams = estimate(form, base);
  if (tracked && !isWeightUnit(form.unit) && form.grams !== null) {
    const typed = form.grams.trim();
    if (typed) {
      const read = readNumber(typed, { what: `the weight of ${name || "this item"} in grams`, max: PANTRY_LIMITS.maxGrams });
      if ("error" in read) errors.grams = read.error;
      else grams = read.value;
    } else {
      grams = null;
    }
  }
  if (Object.keys(errors).length) return { errors };
  return {
    item: {
      name,
      category: form.category,
      kind: form.kind,
      qty,
      unit: tracked ? form.unit : null,
      grams,
      status: tracked ? "in" : form.status,
      useBy: form.useBy || null,
    },
  };
}

export function ItemFields({
  form,
  base,
  onChange,
  errors = {},
}: {
  form: ItemForm;
  base: ItemDraft;
  onChange: (form: ItemForm) => void;
  errors?: ItemErrors;
}) {
  const set = (patch: Partial<ItemForm>) => onChange({ ...form, ...patch });
  const exactWeight = isWeightUnit(form.unit);
  const shownGrams = exactWeight || form.grams === null ? (estimate(form, base)?.toString() ?? "") : form.grams;
  return (
    <div className="flex flex-col gap-3">
      <Field label="Name" error={errors.name}>
        <input
          className={inputClass}
          value={form.name}
          maxLength={PANTRY_LIMITS.nameLength}
          onChange={(event) => set({ name: event.target.value })}
        />
      </Field>
      <Field label="Category">
        <select
          className={inputClass}
          value={form.category}
          onChange={(event) => {
            const category = event.target.value as Category;
            // Moving into or out of spices and condiments switches the usual way of tracking.
            const changed = isStapleCategory(category) !== isStapleCategory(form.category);
            set({ category, kind: changed ? (isStapleCategory(category) ? "staple" : "tracked") : form.kind });
          }}
        >
          {CATEGORIES.map((category) => (
            <option key={category} value={category}>
              {CATEGORY_LABELS[category]}
            </option>
          ))}
        </select>
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Toggle pressed={form.kind === "tracked"} onClick={() => set({ kind: "tracked" })}>
          By amount
        </Toggle>
        <Toggle pressed={form.kind === "staple"} onClick={() => set({ kind: "staple" })}>
          Staple
        </Toggle>
      </div>
      {form.kind === "tracked" ? (
        <>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Amount" error={errors.qty}>
              <input
                className={inputClass}
                inputMode="decimal"
                value={form.qty}
                onChange={(event) => set({ qty: event.target.value })}
              />
            </Field>
            <Field label="Unit">
              <select
                className={inputClass}
                value={form.unit}
                onChange={(event) => set({ unit: event.target.value as Unit, grams: null })}
              >
                {UNITS.map((unit) => (
                  <option key={unit} value={unit}>
                    {unit}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <Field label="Weight in grams" hint={exactWeight ? "Set by the unit above." : "An estimate."} error={errors.grams}>
            <input
              className={`${inputClass} read-only:bg-stone-100`}
              inputMode="decimal"
              readOnly={exactWeight}
              value={shownGrams}
              onChange={(event) => set({ grams: event.target.value })}
            />
          </Field>
        </>
      ) : (
        <fieldset className="min-w-0">
          <legend className="mb-2 font-medium">Stock</legend>
          <div className="grid grid-cols-3 gap-2">
            {STOCK_LEVELS.map((level) => (
              <Toggle key={level} pressed={form.status === level} onClick={() => set({ status: level })}>
                {STOCK_LABELS[level]}
              </Toggle>
            ))}
          </div>
        </fieldset>
      )}
      <Field label="Use by">
        <input
          className={inputClass}
          type="date"
          value={form.useBy}
          onChange={(event) => set({ useBy: event.target.value })}
        />
      </Field>
    </div>
  );
}
