"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useTakes } from "@/components/plan/Takes";
import { Status } from "@/components/Status";
import { Icon } from "@/components/shell/Icons";
import { buttonClass, focusFirstInvalid, inputClass, LoadFailed, Notice, Sheet, Toggle } from "@/components/ui";
import { readNumber } from "@/lib/number-input";
import { addDays, formatDate, localToday } from "@/lib/pantry/amounts";
import { newRequestId } from "@/lib/request-id";
import type { BatchView, MadePreview, MainTake, PartTake, Storage } from "@/lib/prep/types";
import { partUsed, takenOfMain, usualYield, type Takes } from "@/lib/prep/used";
import type { Unit } from "@/lib/pantry/types";
import { Conversion, measure, UnitSelect, type Edit } from "./Measures";
import type { PrepStore } from "./usePrep";

const grams = (value: number) => `${Math.round(value * 10) / 10} g`;

/**
 * How much of a grain, legume or protein is counted as used, which the amount taken decides.
 * Shown when the pantry is short of it, or when the amounts don't simply say.
 */
function CountedAsUsed({ main, takes }: { main: MainTake; takes: Takes }) {
  const taken = takenOfMain(main, takes);
  const recipe = main.grams === null ? null : grams(main.grams);
  const own = main.items.every((item) => item.own || !taken.names.includes(item.name));
  const ready = taken.cooked;
  let text: string | null = null;

  if (taken.grams !== null) {
    const counted = `${grams(taken.grams)} of ${taken.names.join(" and ")}`;
    if (main.short) {
      text = `Your pantry has less ${main.name} than this batch takes${recipe ? ` (${recipe})` : ""}. The amount you take is the amount counted as used: ${counted}. If you used more, change the amount to what you used.`;
    } else if (!own) {
      text = `Counted as used for ${main.name}: ${counted}.`;
    }
    if (ready.length) {
      text = `${text ? `${text} ` : ""}${ready.join(" and ")} ${ready.length > 1 ? "are" : "is"} already cooked, so ${
        ready.length > 1 ? "their" : "its"
      } weight is counted as the dry or raw ${main.name} it stands for, at the usual cooked-to-dry ratio.`;
    }
  } else if (recipe) {
    const why = taken.names.length
      ? `The weight of ${taken.names.join(" and ")} isn't known`
      : main.items.length
        ? `No ${main.name} is being taken`
        : `Your pantry has no ${main.name}`;
    text = `${why}, so the recipe's ${recipe} is counted as used. ${
      taken.names.length ? "" : "If you used another amount or food, enter it here."
    }`.trim();
  }

  return (
    text && (
      <p role="status" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-900">
        {text}
      </p>
    )
  );
}

/** Other inputs the pantry is short of, or that more was taken of: the amount taken is the amount used. */
function PartsCounted({ parts, takes }: { parts: PartTake[]; takes: Parameters<typeof partUsed>[1] }) {
  const changed = parts.filter((part) => partUsed(part, takes) !== part.grams);
  if (!changed.length) return null;
  return (
    <p role="status" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-900">
      The amount you take is the amount counted as used:{" "}
      {changed.map((part) => `${grams(partUsed(part, takes))} of ${part.name} (the recipe takes ${grams(part.grams)})`).join(", ")}.
      If you used more, change the amount to what you used.
    </p>
  );
}

/**
 * "Already cooked" or "Dry / raw", for food taken as the main ingredient. The code's guess from
 * the name and unit only sets where it starts: what is chosen here is what counts.
 */
function CookedSwitch({ name, cooked, onChange }: { name: string; cooked: boolean; onChange: (cooked: boolean) => void }) {
  return (
    <div role="group" aria-label={`Is ${name} already cooked?`} className="segment">
      <Toggle pressed={cooked} onClick={() => onChange(true)}>
        Already cooked
      </Toggle>
      <Toggle pressed={!cooked} onClick={() => onChange(false)}>
        Dry / raw
      </Toggle>
    </div>
  );
}

/** "Made it": what comes out of the pantry, and where the result goes. Nothing is saved until confirmed. */
export function MakePanel({ store, batch, onClose, onSaved = onClose }: {
  store: PrepStore;
  batch: BatchView;
  onClose: () => void;
  onSaved?: () => void;
}) {
  const url = `/api/prep/batches/${batch.id}/make`;
  const [preview, setPreview] = useState<MadePreview | null>(null);
  const [storage, setStorage] = useState<Storage>("fridge");
  const [weight, setWeight] = useState<Edit>();
  const [unit, setUnit] = useState<Unit>("g");
  const [picking, setPicking] = useState(false);
  const [yieldError, setYieldError] = useState<string | null>(null);
  const yieldField = useRef<HTMLDivElement>(null);
  const yieldId = useId();
  // The switch, by pantry entry. Until it is touched, an entry shows the code's guess.
  const [choice, setChoice] = useState<Record<number, boolean>>({});
  const mainItems = preview?.main?.items ?? [];
  /** The amounts taken, each main-ingredient entry with the form its switch shows. */
  const flagged = <Take extends { itemId: number }>(entered: Take[]): (Take & { cooked?: boolean })[] =>
    entered.map((take) => {
      const item = mainItems.find((one) => one.itemId === take.itemId);
      return item ? { ...take, cooked: choice[item.itemId] ?? item.ready } : take;
    });
  const takes = useTakes(
    preview,
    (entered) => (
      <>
        {preview?.main && <CountedAsUsed main={preview.main} takes={flagged(entered)} />}
        {preview && <PartsCounted parts={preview.parts} takes={entered} />}
      </>
    ),
    (line) => {
      const item = mainItems.find((one) => one.itemId === line.itemId);
      return (
        item && (
          <CookedSwitch
            name={item.name}
            cooked={choice[item.itemId] ?? item.ready}
            onChange={(cooked) => setChoice({ ...choice, [item.itemId]: cooked })}
          />
        )
      );
    },
    () => setPicking(true),
    (line) => {
      const info = preview?.measures[line.itemId];
      const item = mainItems.find((one) => one.itemId === line.itemId);
      return info && { ...info, cooked: choice[line.itemId] ?? item?.ready ?? info.cooked };
    },
  );

  const load = () => void store.run("Checking your pantry…", async () => setPreview(await store.request<MadePreview>("GET", url)));
  useEffect(() => {
    load();
    // Once, when the panel opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const close = () => {
    if (picking) return setPicking(false);
    if (store.busy) return;
    store.setFailure(null);
    onClose();
  };
  const cancel = <button type="button" className="link self-start" disabled={store.disabled} onClick={close}>Cancel</button>;
  const kicker = batch.recipe.kind === "ferment" ? "Started it" : "Made it";
  if (!preview) return (
    <Sheet open kicker={kicker} title={batch.recipe.name} onClose={close}>
      <div className="flex flex-col gap-3">
        {store.failure ? <>
          <Notice tone="bad">{store.failure.message}</Notice>
          <LoadFailed what="Your pantry" disabled={store.disabled} onRetry={load} />
        </> : <Status store={store} inline />}
        <button type="button" disabled className={buttonClass.primary}>Add to pantry</button>
        {cancel}
      </div>
    </Sheet>
  );

  const days = storage === "freezer" ? preview.freezerDays! : preview.fridgeDays;
  const ferment = preview.kind === "ferment";
  // Until a weight is typed, it follows the amount of the main ingredient taken.
  const entered = takes.read();
  const expected = "errors" in entered ? preview.yieldGrams : usualYield(preview.main, flagged(entered.takes), preview.yieldGrams, preview.parts);
  const output = measure("g", expected, weight, unit, 1, preview.yieldCup);

  function confirm() {
    // Everything is checked at once; focus goes to the first field that needs fixing.
    const read = takes.read();
    const grams = readNumber(weight?.text ?? String(expected), { what: "how much it made, in grams" });
    const wrongYield = "error" in grams ? grams.error
      : output.warning || !output.weight || output.weight > 100_000 ? (output.warning ?? "Enter a yield above zero and up to 100,000 g.")
      : null;
    setYieldError(wrongYield);
    if ("errors" in read) return takes.fail(read);
    if (wrongYield !== null || output.weight === null) {
      setTimeout(() => focusFirstInvalid(yieldField.current), 0);
      return;
    }
    const body = { ...read, takes: flagged(read.takes), storage, yieldGrams: output.weight, today: localToday(), requestId: newRequestId() };
    void store.send("POST", store.at(url), body, "Adding it to your pantry…", onSaved);
  }

  return (
    <Sheet open kicker={picking ? "Batch prep" : kicker} title={picking ? "What did you use?" : batch.recipe.name}
      focusKey={picking ? "other" : "make"} onClose={close}>
      {picking ? (
        <ul>
          {takes.others.map((item) => (
            <li key={item.itemId}>
              <button className="row" type="button" onClick={() => {
                takes.add(item.itemId);
                setPicking(false);
              }}>
                <span className="main first-letter:uppercase">{item.name}
                  <small>{item.have} {item.unit} in the pantry</small>
                </span>
                <Icon name="next" size={15} />
              </button>
            </li>
          ))}
        </ul>
      ) : (
      <div className="flex flex-col gap-3">
      <div>
        <h3 className="section-head !mt-0">Take from the pantry</h3>
        <p className="text-sm text-stone-600">Change anything that&apos;s different.</p>
      </div>
      {takes.fields}
      {preview.warning && (
        <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-900">{preview.warning}</p>
      )}
      {preview.safety && <p className="text-sm text-stone-700">{preview.safety}</p>}

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 font-semibold">Where is it going?</legend>
        <div className="segment">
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
      <div ref={yieldField}>
        {ferment && <p className="quiet">These dates don’t certify that a batch is safe.</p>}
        {/* Not a Field: the message goes below the box and its unit, so neither moves. */}
        <div className="flex min-w-0 flex-col gap-[5px]">
          <label className="field-label" htmlFor={yieldId}>
            {ferment ? "How much will it make?" : "How much did it make?"} ({unit === "g" ? "grams" : unit === "oz" ? "ounces" : "cups"})
          </label>
          <div className="flex items-start gap-2">
            <input
              id={yieldId}
              className={inputClass}
              inputMode="decimal"
              aria-invalid={yieldError && !output.warning ? true : undefined}
              aria-describedby={yieldError && !output.warning ? `${yieldId}-error` : undefined}
              value={output.shown}
              onChange={(event) => {
                setWeight({ unit, text: event.target.value });
                setYieldError(null);
              }}
            />
            <UnitSelect label="Yield unit" native="g" unit={unit} onChange={(next) => { setUnit(next); setYieldError(null); }} />
          </div>
        </div>
        <Conversion value={output} />
        {yieldError && !output.warning && (
          <p id={`${yieldId}-error`} role="alert" className="field-error">
            {yieldError}
          </p>
        )}
      </div>

      <Status store={store} inline />
      <button type="button" className={`${buttonClass.primary} self-center`} disabled={store.disabled} onClick={confirm}>
        Add to pantry
      </button>
      {cancel}
      </div>
      )}
    </Sheet>
  );
}
