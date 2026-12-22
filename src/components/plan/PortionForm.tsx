"use client";

import { useState } from "react";
import { buttonClass, Field, focusFirstInvalid, Notice } from "@/components/ui";
import {
  displayAmount, measuredBasis, portionError, UNKNOWN_BASE, UNKNOWN_CUP, weightOf, type PortionUnit,
} from "@/lib/plan/portion";
import { readNumber, type NumberRules } from "@/lib/number-input";
import type { MealView } from "@/lib/plan/types";
import type { PortionEdit } from "@/lib/plan/validation";
import type { PlanStore } from "./Week";

/** What a box holds: the number, or what is wrong with it. Zero is left to the range checks. */
function numberOf(text: string, what = "an amount") {
  const rules: NumberRules = { what, allowZero: true };
  const read = readNumber(text, rules);
  return "value" in read ? { value: read.value, error: null } : { value: null, error: read.error };
}

/** "6 oz (170 g)": the recipe's serving in the unit being typed, with grams beside ounces and cups. */
function serving(baseGrams: number, unit: PortionUnit, perUnit: number | null) {
  const grams = `${displayAmount(baseGrams)} g`;
  if (unit === "g" || !perUnit) return grams;
  const amount = Number((baseGrams / perUnit).toFixed(unit === "oz" ? 1 : 2));
  return `${amount} ${unit === "oz" ? "oz" : amount === 1 ? "cup" : "cups"} (${grams})`;
}

export function PortionForm({ meal, store, onClose }: { meal: MealView; store: PlanStore; onClose: () => void }) {
  const portion = meal.portion!;
  const { current, measured } = portion;
  // A meal with a portion keeps its unit; otherwise it starts on the household's.
  const [unit, setUnit] = useState<PortionUnit>(current?.unit ?? (store.plan?.units === "us" ? "oz" : "g"));
  const [entry, setEntry] = useState({
    text: current ? displayAmount(current.amount) : "",
    amount: current?.amount ?? null,
    from: unit,
  });
  const [weight, setWeight] = useState(measured ? String(measured.grams) : "");
  const [volume, setVolume] = useState(measured?.cups ? String(measured.cups) : "");
  const [submitted, setSubmitted] = useState(false);
  const [showYield, setShowYield] = useState(!portion.baseGrams);
  const weightRead = numberOf(weight, "the weight in grams");
  const volumeRead = numberOf(volume, "the number of cups");
  const grams = weightRead.value;
  const cups = volumeRead.value;
  const badWeight = !!(weight.trim() || volume.trim() || !portion.baseGrams) && (!grams || grams < 1 || grams > 5000);
  const badVolume = !!volume.trim() && (!cups || cups < 0.001 || cups > 5000);
  const yieldData = !badWeight && !badVolume && grams ? { grams, cups } : undefined;
  const basis = yieldData ? measuredBasis(yieldData, portion.cup?.source === "measured" ? null : portion.cup) : portion;
  const { baseGrams, cup } = basis;
  const from = weightOf(entry.from, cup);
  const to = weightOf(unit, cup);
  const total = entry.amount !== null && from ? entry.amount * from : null;
  const display = unit === entry.from || total === null || !to ? entry.text : displayAmount(total / to);
  const unknownCup = !to || (!from && entry.amount !== null);
  // What is wrong with the amount itself shows whether or not the cup weight is known.
  const amountError = submitted && entry.amount === null
    ? numberOf(entry.text).error
    : submitted && entry.amount === 0
      ? portionError(0)
      : unknownCup && !badWeight && !badVolume
        ? UNKNOWN_CUP
        : submitted && !unknownCup ? portionError(total) : null;
  const weightError = !baseGrams && !weight.trim() ? UNKNOWN_BASE
    : submitted && badWeight ? (weight.trim() && weightRead.error) || "Enter 1 to 5,000 g." : null;
  const volumeError = submitted && badVolume ? volumeRead.error || "Enter 0.001 to 5,000 cups." : null;
  const save = (edit: PortionEdit) =>
    void store.send("PATCH", `/api/plan/meals/${meal.id}/portion`, edit, "Saving portion…", onClose);
  function changed() {
    setSubmitted(false);
    store.setFailure(null);
  }
  return (
    <form
      className="flex flex-col gap-3"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        setSubmitted(true);
        if (store.disabled) return;
        if (!baseGrams || badWeight || badVolume || unknownCup || portionError(total) || !entry.amount) {
          const form = event.currentTarget;
          if (badWeight || badVolume) setShowYield(true);
          requestAnimationFrame(() => focusFirstInvalid(form));
          return;
        }
        save({ action: "set", amount: entry.amount, from: entry.from, unit, measured: yieldData });
      }}
    >
      <p className="text-[var(--muted)]">{meal.title}</p>
      <div>
        <div className="portion-amount">
          <Field label="Amount per person" error={amountError}>
            <input
              className="input"
              type="text"
              inputMode="decimal"
              placeholder="Amount"
              value={display}
              disabled={store.disabled}
              onChange={(event) => {
                const text = event.target.value;
                changed();
                setEntry({ text, amount: numberOf(text).value, from: unit });
              }}
            />
          </Field>
          <Field label="Unit">
            <select
              className="input"
              value={unit}
              aria-label="Portion unit"
              disabled={store.disabled}
              onChange={(event) => { changed(); setUnit(event.target.value as PortionUnit); }}
            >
              <option value="g">grams</option>
              <option value="oz">ounces</option>
              <option value="cup">cups</option>
            </select>
          </Field>
        </div>
        <div aria-live="polite">
          {baseGrams && (
            <p className="field-help mt-1.5">
              One serving is {serving(baseGrams, unit, to)}.{" "}
              {unit === "cup" && cup && (
                <span>{cup.source === "estimated" ? "Estimated at " : cup.source === "measured" ? "Measured at " : ""}
                  {displayAmount(cup.grams)} g per cup.</span>
              )}
            </p>
          )}
        </div>
      </div>
      <details open={showYield} onToggle={(event) => setShowYield(event.currentTarget.open)}>
        <summary className="link cursor-pointer">Recipe yield</summary>
        <p className="field-help">Measured yield for one serving of this recipe. Leave cups blank if unknown.</p>
        <div className="mt-2 grid grid-cols-2 gap-3">
          <Field label="Grams per serving" error={weightError}>
            <input className="input" inputMode="decimal" value={weight} disabled={store.disabled}
              onChange={(event) => { changed(); setWeight(event.target.value); }} />
          </Field>
          <Field label="Cups per serving" error={volumeError}>
            <input className="input" inputMode="decimal" value={volume} disabled={store.disabled}
              onChange={(event) => { changed(); setVolume(event.target.value); }} />
          </Field>
        </div>
      </details>
      <Notice tone="good">{meal.status === "planned"
        ? "Ingredients, nutrition and your shopping list change together."
        : "Only nutrition changes for this meal."}</Notice>
      <div className="flex justify-center">
        <button className={buttonClass.primary} type="submit" disabled={store.disabled}>
          {store.busy ? "Saving…" : "Save portion"}
        </button>
      </div>
      {current && <button className="link self-start" type="button" disabled={store.disabled}
        onClick={() => save({ action: "remove" })}>Remove portion</button>}
    </form>
  );
}
