"use client";

import { useEffect, useState } from "react";
import { useTakes } from "@/components/plan/Takes";
import { buttonClass, Field, inputClass, Toggle } from "@/components/ui";
import { addDays, formatDate, localToday } from "@/lib/pantry/amounts";
import type { BatchView, MadePreview, Storage } from "@/lib/prep/types";
import { usualYield } from "@/lib/prep/used";
import type { PrepStore } from "./Prep";

/** "Made it": what comes out of the pantry, and where the result goes. Nothing is saved until confirmed. */
export function MakePanel({ store, batch, onClose }: { store: PrepStore; batch: BatchView; onClose: () => void }) {
  const url = `/api/prep/batches/${batch.id}/make`;
  const [preview, setPreview] = useState<MadePreview | null>(null);
  const [storage, setStorage] = useState<Storage>("fridge");
  const [weight, setWeight] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const takes = useTakes(preview);

  useEffect(() => {
    void store.run("Checking your pantry…", async () => setPreview(await store.request<MadePreview>("GET", url)));
    // Once, when the panel opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const cancel = (
    <button type="button" className={buttonClass.secondary} disabled={store.disabled} onClick={onClose}>
      Cancel
    </button>
  );
  if (!preview) return <div className="flex flex-col items-start border-t border-stone-200 pt-3">{cancel}</div>;

  const days = storage === "freezer" ? preview.freezerDays! : preview.fridgeDays;
  const ferment = preview.kind === "ferment";
  // Until a weight is typed, it follows the amount of the main ingredient taken.
  const entered = takes.read();
  const expected = "error" in entered ? preview.yieldGrams : usualYield(preview.main, entered.takes, preview.yieldGrams);
  const shown = weight ?? String(expected);

  function confirm() {
    const read = takes.read();
    if ("error" in read) return setProblem(read.error);
    const grams = Number(shown.replace(",", "."));
    if (!(grams > 0)) return setProblem("Say how much it made, in grams.");
    setProblem(null);
    const body = { ...read, storage, yieldGrams: grams, today: localToday() };
    void store.send("POST", store.at(url), body, "Adding it to your pantry…", onClose);
  }

  return (
    <div className="flex flex-col gap-4 border-t border-stone-200 pt-3">
      <div>
        <h4 className="font-semibold">Take from the pantry</h4>
        <p className="text-sm text-stone-600">Change anything that&apos;s different.</p>
      </div>
      {takes.fields}
      {preview.warning && (
        <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-900">{preview.warning}</p>
      )}
      {preview.safety && <p className="text-sm text-stone-700">{preview.safety}</p>}

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 font-semibold">Where is it going?</legend>
        <div className="grid grid-cols-2 gap-2">
          <Toggle pressed={storage === "fridge"} onClick={() => setStorage("fridge")}>
            Fridge
          </Toggle>
          <Toggle pressed={storage === "freezer"} disabled={preview.freezerDays === null} onClick={() => setStorage("freezer")}>
            Freezer
          </Toggle>
        </div>
        <p className="text-sm text-stone-600">
          {preview.readyDays > 0 && `Ready on ${formatDate(addDays(localToday(), preview.readyDays))}. `}
          Use by {formatDate(addDays(localToday(), preview.readyDays + days))}.
          {preview.freezerDays === null && " This one isn't for the freezer."}
        </p>
      </fieldset>
      <Field label={ferment ? "How much will it make? (grams)" : "How much did it make? (grams)"}>
        <input className={inputClass} inputMode="decimal" value={shown} onChange={(event) => setWeight(event.target.value)} />
      </Field>

      {problem && (
        <p role="alert" className="text-red-700">
          {problem}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={buttonClass.primary} disabled={store.disabled} onClick={confirm}>
          Add to pantry
        </button>
        {cancel}
      </div>
    </div>
  );
}
