"use client";

import { useRef, useState } from "react";
import { ActionBar } from "@/components/shell/ActionBar";
import { buttonClass, focusFirstInvalid, Notice, PageHead } from "@/components/ui";
import type { ItemDraft, ParseResult } from "@/lib/pantry/types";
import { describeAmount, UseBy } from "./describe";
import { ItemFields, itemForm, readItemForm, stillWrong, type ItemErrors, type ItemForm } from "./ItemFields";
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
  planAction,
  onManual,
}: {
  store: PantryStore;
  result: ParseResult;
  onDone: (saved: boolean) => void;
  planAction?: { run: () => void; disabled: boolean };
  onManual: () => void;
}) {
  const [rows, setRows] = useState<Row[]>(() =>
    result.items.map((item, key) => ({ key, base: item, form: itemForm(item), open: false })),
  );
  const change = (key: number, patch: Partial<Row>) =>
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...patch } : row)));

  const list = useRef<HTMLUListElement>(null);

  async function save() {
    const read = rows.map((row) => ({ row, result: readItemForm(row.form, row.base) }));
    if (read.some(({ result }) => "errors" in result)) {
      // Each row that needs it is opened, with its messages under the fields; what was typed stays.
      setRows(read.map(({ row, result }) => ("errors" in result ? { ...row, open: true, errors: result.errors } : row)));
      setTimeout(() => focusFirstInvalid(list.current), 0);
      return;
    }
    const items: ItemDraft[] = read.flatMap(({ result }) => ("item" in result ? [result.item] : []));
    await store.send("POST", "/api/pantry", { source: result.source, items }, "Saving…", () => onDone(true));
  }

  const cancel = () => {
    store.setFailure(null);
    onDone(false);
  };
  const actions = (
    <>
      <button
        type="button"
        className={planAction ? "link" : buttonClass.secondary}
        disabled={store.busy !== null}
        onClick={cancel}
      >
        Cancel
      </button>
      {rows.length > 0 ? (
        <button type="button" className={buttonClass.primary} disabled={store.disabled} onClick={() => void save()}>
          Save {rows.length} {rows.length === 1 ? "item" : "items"}
        </button>
      ) : (
        planAction && (
          <button
            type="button"
            className={buttonClass.primary}
            disabled={planAction.disabled}
            onClick={() => {
              cancel();
              planAction.run();
            }}
          >
            Make the plan
          </button>
        )
      )}
    </>
  );
  const title = rows.length ? "Check before saving" : "No food found";
  return (
    <section className="flex flex-col gap-3" aria-label={title}>
      {planAction ? (
        <PageHead kicker="Plan my week" title={title} dish={3} />
      ) : (
        <h2 className="text-xl font-semibold">{title}</h2>
      )}
      {rows.length ? (
        <p className="text-stone-600">Weights and use-by dates are estimates. Nothing is saved yet.</p>
      ) : (
        <>
          <Notice>Go back and try again, or add items by hand.</Notice>
          <button
            type="button"
            className="link self-start"
            onClick={() => {
              store.setFailure(null);
              onManual();
            }}
          >
            By hand
          </button>
        </>
      )}
      <ul ref={list} className="flex flex-col gap-2" aria-label="Items to save">
        {rows.map((row) => {
          const read = readItemForm(row.form, row.base);
          const item = "item" in read ? read.item : row.base;
          const name = row.form.name.trim() || "unnamed item";
          return (
            <li key={row.key} data-row={row.key} className="border-b border-stone-300 py-2">
              <p className="font-semibold first-letter:uppercase">{name}</p>
              <p className="text-sm text-stone-600">{describeAmount(item, store.pantry.units)}</p>
              <p className="text-sm">
                <UseBy date={item.useBy} />
              </p>
              {row.open && (
                <div className="mt-3">
                  <ItemFields
                    form={row.form}
                    base={row.base}
                    onChange={(form) => change(row.key, { form, errors: stillWrong(row.errors ?? {}, row.form, form) })}
                    errors={row.errors}
                  />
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
      {planAction ? <ActionBar>{actions}</ActionBar> : <div className="flex flex-wrap gap-2">{actions}</div>}
    </section>
  );
}
