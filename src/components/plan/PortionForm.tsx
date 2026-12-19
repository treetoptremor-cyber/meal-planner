"use client";

import { useId, useState } from "react";
import { buttonClass, Field, Notice } from "@/components/ui";
import {
  displayAmount, measuredBasis, portionError, UNKNOWN_BASE, UNKNOWN_CUP, weightOf, type PortionUnit,
} from "@/lib/plan/portion";
import type { MealView } from "@/lib/plan/types";
import type { PortionEdit } from "@/lib/plan/validation";
import type { PlanStore } from "./Week";

const numberOf = (text: string) => /^(?:\d+\.?\d*|\.\d+)$/.test(text.trim()) ? Number(text) : null;

export function PortionForm({ meal, store, onClose }: { meal: MealView; store: PlanStore; onClose: () => void }) {
  const field = useId();
  const portion = meal.portion!;
  const { current, measured } = portion;
  const [unit, setUnit] = useState<PortionUnit>(current?.unit ?? "g");
  const [entry, setEntry] = useState({
    text: current ? displayAmount(current.amount) : "",
    amount: current?.amount ?? null,
    from: unit,
  });
  const [weight, setWeight] = useState(measured ? String(measured.grams) : "");
  const [volume, setVolume] = useState(measured?.cups ? String(measured.cups) : "");
  const [submitted, setSubmitted] = useState(false);
  const grams = numberOf(weight);
  const cups = numberOf(volume);
  const badWeight = !!(weight || volume || !portion.baseGrams) && (!grams || grams < 1 || grams > 5000);
  const badVolume = !!volume && (!cups || cups < 0.001 || cups > 5000);
  const yieldData = !badWeight && !badVolume && grams ? { grams, cups } : undefined;
  const basis = yieldData ? measuredBasis(yieldData, portion.cup?.source === "measured" ? null : portion.cup) : portion;
  const { baseGrams, cup } = basis;
  const from = weightOf(entry.from, cup);
  const to = weightOf(unit, cup);
  const total = entry.amount !== null && from ? entry.amount * from : null;
  const display = unit === entry.from || total === null || !to ? entry.text : displayAmount(total / to);
  const unknownCup = !to || (!from && entry.amount !== null);
  const error = unknownCup ? UNKNOWN_CUP : !baseGrams ? UNKNOWN_BASE : submitted ? portionError(total) : null;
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
        if (store.disabled || !baseGrams || badWeight || badVolume || unknownCup || portionError(total) || !entry.amount) return;
        save({ action: "set", amount: entry.amount, from: entry.from, unit, measured: yieldData });
      }}
    >
      <p className="text-[var(--muted)]">{meal.title}</p>
      <div>
        <label className="field-label mb-1" htmlFor={field}>Amount per person</label>
        <div className="portion-amount">
          <input
            id={field}
            type="text"
            inputMode="decimal"
            placeholder="Amount"
            value={display}
            aria-invalid={!!error}
            aria-describedby={field + "-help"}
            disabled={store.disabled}
            onChange={(event) => {
              const text = event.target.value;
              changed();
              setEntry({ text, amount: numberOf(text), from: unit });
            }}
          />
          <select
            value={unit}
            aria-label="Portion unit"
            disabled={store.disabled}
            onChange={(event) => { changed(); setUnit(event.target.value as PortionUnit); }}
          >
            <option value="g">grams</option>
            <option value="oz">ounces</option>
            <option value="cup">cups</option>
          </select>
        </div>
        <div id={field + "-help"} aria-live="polite">
          {error && <p className="field-error" role="alert">{error}</p>}
          {baseGrams && (
            <p className="field-help mt-1.5">
              One serving is {displayAmount(baseGrams)} g.{" "}
              {unit === "cup" && cup && (
                <span>{cup.source === "estimated" ? "Estimated at " : cup.source === "measured" ? "Measured at " : ""}
                  {displayAmount(cup.grams)} g per cup.</span>
              )}
            </p>
          )}
        </div>
      </div>
      <details open={!portion.baseGrams || (submitted && (badWeight || badVolume)) || undefined}>
        <summary className="link cursor-pointer">Recipe yield</summary>
        <p className="field-help">Measured yield for one serving of this recipe. Leave cups blank if unknown.</p>
        <div className="mt-2 grid grid-cols-2 gap-3">
          <Field label="Grams per serving" error={submitted && badWeight ? "Enter 1 to 5,000 g." : null}>
            <input className="input" inputMode="decimal" value={weight} disabled={store.disabled}
              onChange={(event) => { changed(); setWeight(event.target.value); }} />
          </Field>
          <Field label="Cups per serving" error={submitted && badVolume ? "Enter 0.001 to 5,000 cups." : null}>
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
