"use client";

import { useState } from "react";
import { buttonClass, focusFirstInvalid } from "@/components/ui";
import type { ItemDraft, ParseResult } from "@/lib/pantry/types";
import { describeAmount, UseBy } from "./describe";
import { ItemFields, itemForm, readItemForm, type ItemErrors, type ItemForm } from "./ItemFields";
import type { PantryStore } from "./usePantry";

interface Row {
  key: number;
  base: ItemDraft;
  form: ItemForm;
  open: boolean;
  errors?: ItemErrors;
}

/** What was read, to check and correct. Nothing is saved until "Save". */
export function Review({
  store,
  result,
  onDone,
}: {
  store: PantryStore;
  result: ParseResult;
  onDone: (saved: boolean) => void;
}) {
  const [rows, setRows] = useState<Row[]>(() =>
    result.items.map((item, key) => ({ key, base: item, form: itemForm(item), open: false })),
  );
  const change = (key: number, patch: Partial<Row>) =>
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...patch } : row)));

  async function save() {
    const items: ItemDraft[] = [];
    for (const row of rows) {
      const read = readItemForm(row.form, row.base);
      if ("error" in read) {
        // Opened, with the message under its field and focus there; what was typed stays.
        change(row.key, { open: true, errors: { [read.field]: read.error } });
        setTimeout(() => focusFirstInvalid(document.querySelector(`[data-row="${row.key}"]`)), 0);
        return;
      }
      items.push(read.item);
    }
    await store.send("POST", "/api/pantry", { source: result.source, items }, "Saving…", () => onDone(true));
  }

  return (
    <section className="flex flex-col gap-3" aria-labelledby="review-heading">
      <h2 id="review-heading" className="text-xl font-semibold">
        Check before saving
      </h2>
      <p className="text-stone-600">
        {rows.length
          ? "Weights and use-by dates are estimates. Nothing is saved yet."
          : "No food found. Go back and try again, or add items by hand."}
      </p>
      <ul className="flex flex-col gap-2" aria-label="Items to save">
        {rows.map((row) => {
          const read = readItemForm(row.form, row.base);
          const item = "item" in read ? read.item : row.base;
          const name = row.form.name.trim() || "unnamed item";
          return (
            <li key={row.key} data-row={row.key} className="rounded-lg border border-stone-300 bg-white p-3">
              <p className="font-semibold first-letter:uppercase">{name}</p>
              <p className="text-sm text-stone-600">{describeAmount(item, store.pantry.units)}</p>
              <p className="text-sm">
                <UseBy date={item.useBy} />
              </p>
              {row.open && (
                <div className="mt-3">
                  <ItemFields form={row.form} base={row.base} onChange={(form) => change(row.key, { form, errors: {} })} errors={row.errors} />
                </div>
              )}
              <div className="mt-2 flex gap-2">
                <button
                  type="button"
                  className={buttonClass.secondary}
                  aria-expanded={row.open}
                  aria-label={`${row.open ? "Close" : "Edit"} ${name}`}
                  onClick={() => change(row.key, { open: !row.open })}
                >
                  {row.open ? "Close" : "Edit"}
                </button>
                <button
                  type="button"
                  className={buttonClass.danger}
                  aria-label={`Remove ${name}`}
                  onClick={() => setRows((current) => current.filter((other) => other.key !== row.key))}
                >
                  Remove
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      <div className="flex flex-wrap gap-2">
        {rows.length > 0 && (
          <button type="button" className={buttonClass.primary} disabled={store.disabled} onClick={() => void save()}>
            Save {rows.length} {rows.length === 1 ? "item" : "items"}
          </button>
        )}
        <button
          type="button"
          className={buttonClass.secondary}
          // Not while a save is on its way: it could not be called back.
          disabled={store.busy !== null}
          onClick={() => {
            // Also drops the "Try again" of a failed save, which would save after all.
            store.setFailure(null);
            onDone(false);
          }}
        >
          Cancel
        </button>
      </div>
    </section>
  );
}
