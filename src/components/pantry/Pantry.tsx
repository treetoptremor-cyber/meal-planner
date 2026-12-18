"use client";

import { useRef, useState } from "react";
import { useRefreshWhenSaved } from "@/components/shell/sync";
import { Status } from "@/components/Status";
import { buttonClass, ConfirmButton, focusFirstInvalid, PageHead, Toggle } from "@/components/ui";
import { formatDate, localToday } from "@/lib/pantry/amounts";
import {
  CATEGORIES,
  CATEGORY_LABELS,
  STOCK_LABELS,
  STOCK_LEVELS,
  type PantryItem,
  type PantryState,
} from "@/lib/pantry/types";
import { describeAmount, UseBy } from "./describe";
import { Intake, type IntakeMode } from "./Intake";
import { ItemFields, itemForm, readItemForm, type ItemErrors, type ItemForm } from "./ItemFields";
import { usePantry, type PantryStore } from "./usePantry";

function ItemEditor({ store, item, onClose }: { store: PantryStore; item: PantryItem; onClose: () => void }) {
  const [form, setForm] = useState<ItemForm>(() => itemForm(item));
  const [errors, setErrors] = useState<ItemErrors>({});
  const root = useRef<HTMLDivElement>(null);

  async function save() {
    const read = readItemForm(form, item);
    if ("error" in read) {
      // The typed values stay as they are; the message goes under its field and focus moves there.
      setErrors({ [read.field]: read.error });
      setTimeout(() => focusFirstInvalid(root.current), 0);
      return;
    }
    setErrors({});
    await store.send("PATCH", `/api/pantry/${item.id}`, read.item, "Saving…", onClose);
  }

  return (
    <div ref={root} className="mt-1 flex flex-col gap-3 pb-3">
      <ItemFields form={form} base={item} onChange={setForm} errors={errors} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button type="button" className={buttonClass.primary} disabled={store.disabled} onClick={() => void save()}>
          Save changes
        </button>
        <ConfirmButton
          label="Delete"
          confirm="Tap again to delete"
          onConfirm={() => void store.send("DELETE", `/api/pantry/${item.id}`)}
        />
      </div>
    </div>
  );
}

function ItemRow({ store, item, today }: { store: PantryStore; item: PantryItem; today?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <li className="border-b border-stone-200 last:border-b-0">
      <button
        type="button"
        className="row !border-b-0 !items-start"
        aria-expanded={open}
        disabled={store.disabled}
        onClick={() => setOpen(!open)}
      >
        <span className="main">
          <span className="block first-letter:uppercase">{item.name}</span>
          <span className="block text-[14px] text-stone-600">{describeAmount(item, store.pantry.units)}</span>
          <span className="block text-[14px]">
            <UseBy date={item.useBy} today={today} />
          </span>
          {item.madeFrom && (
            <span className="block text-[14px] text-stone-600 [overflow-wrap:anywhere]">
              Made from {item.madeFrom.inputs.map((input) => input.name).join(", ")}
              {item.madeFrom.readyOn && today && item.madeFrom.readyOn > today && `. Ready on ${formatDate(item.madeFrom.readyOn)}`}
            </span>
          )}
        </span>
      </button>
      {item.kind === "staple" && !open && (
        <div className="flex gap-2 pb-3" role="group" aria-label={`Stock of ${item.name}`}>
          {STOCK_LEVELS.map((level) => (
            <Toggle
              key={level}
              pressed={item.status === level}
              disabled={store.disabled}
              onClick={() => void store.send("PATCH", `/api/pantry/${item.id}`, { status: level })}
            >
              {STOCK_LABELS[level]}
            </Toggle>
          ))}
        </div>
      )}
      {open && <ItemEditor store={store} item={item} onClose={() => setOpen(false)} />}
    </li>
  );
}

export function Pantry({ initial, initialMode }: { initial: PantryState; initialMode: IntakeMode | null }) {
  const store = usePantry(initial);
  const [reviewing, setReviewing] = useState(false);
  const { items } = store.pantry;
  // Ticking food off the shopping list beside this page puts it in the pantry.
  useRefreshWhenSaved("/api/plan", () => void store.send("GET", "/api/pantry", undefined, ""));
  // Only once the page is live, so it is the phone's date and not the server's.
  const today = store.ready ? localToday() : undefined;

  return (
    <div className="flex flex-col gap-4 pb-4">
      <PageHead kicker="Your kitchen" title="Pantry" dish={3} />
      <Intake store={store} initialMode={initialMode} onReviewing={setReviewing} />
      {!reviewing &&
        (items.length === 0 ? (
          <p className="text-stone-600">Your pantry is empty. Add what you have above.</p>
        ) : (
          CATEGORIES.map((category) => {
            // The list arrives sorted by use-by date, so each group is too.
            const group = items.filter((item) => item.category === category);
            if (!group.length) return null;
            return (
              <section key={category} className="flex flex-col">
                <h2 className="section-head !mt-0">{CATEGORY_LABELS[category]}</h2>
                <ul className="flex flex-col" aria-label={CATEGORY_LABELS[category]}>
                  {group.map((item) => (
                    <ItemRow key={item.id} store={store} item={item} today={today} />
                  ))}
                </ul>
              </section>
            );
          })
        ))}
      <Status store={store} />
    </div>
  );
}
