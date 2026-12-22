import { useState } from "react";
import { Icon } from "@/components/shell/Icons";
import { buttonClass, Field, inputClass, Notice } from "@/components/ui";
import { readNumber } from "@/lib/number-input";
import { formatAmount, gramsFor, isWeightUnit } from "@/lib/pantry/amounts";
import { displayAmount as n } from "@/lib/plan/portion";
import type { DryWeight, PlanState, ShoppingView } from "@/lib/plan/types";
import type { PlanStore } from "./Week";

type Units = PlanState["units"];

/** Every step in the household's units, worked from the unrounded grams and formatted as the row is. */
function Steps({ detail, rounded, units }: { detail: DryWeight; rounded: number; units: Units }) {
  const { cooked, prepared, dry, ratio, measuredYield, onHand, short } = detail;
  const left = cooked - prepared;
  const w = (grams: number) => formatAmount(grams, "g", units);
  return (
    <div className="grid gap-1 pb-3 text-sm">
      {detail.dryCover?.map((lot, i) => <p key={i}>
        {w(lot.cooked)} prepared ÷ {n(lot.ratio)} covers {w(lot.cooked / lot.ratio)} dry.
      </p>)}
      {prepared > 0 && <p>{w(cooked)} cooked needed, less {w(prepared)} prepared and in date. {w(left)} cooked still needed.</p>}
      {left > 0 && (detail.steps ?? [{ cooked: left, ratio, measuredYield }]).map((step, index) => (
        <div key={index}>
          {step.measuredYield && <p>Measured batch · {w(step.measuredYield)} cooked ÷ {w(step.measuredYield / step.ratio)} dry = {n(step.ratio)}</p>}
          <p>{w(step.cooked)} cooked ÷ {n(step.ratio)} = {w(step.cooked / step.ratio)} dry.</p>
        </div>
      ))}
      {dry > 0 && <p>{w(dry)} needed dry{left > 0 ? " as well" : ""}.</p>}
      <p>You have {w(onHand)} dry in the pantry, so you need {w(short)} more.
        {w(short) !== w(rounded) && ` Rounded up to ${w(rounded)}.`}</p>
    </div>
  );
}

/** Refresh the same plan when opening the calculation. Keep its last row through a failed read. */
export function DryDisclosure({ item, store, week, units }: { item: ShoppingView; store: PlanStore; week: string; units: Units }) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const load = async () => {
    setOpen(true);
    setLoading(true);
    setFailed(false);
    await store.run("", async () => {
      try {
        store.accept(await store.request<PlanState>("GET", `/api/plan?week=${week}`));
      } catch {
        setFailed(true);
      } finally {
        setLoading(false);
      }
    });
  };
  if (!item.dryWeight) return null;
  return <>
    <button className="flex size-11 shrink-0 items-center justify-center" type="button" disabled={store.disabled}
      aria-label={`Dry weight for ${item.name}`} aria-expanded={open}
      onClick={() => open ? setOpen(false) : void load()}>
      <Icon name={open ? "down" : "next"} size={16} />
    </button>
    {open && <div className="col-span-full">
      {loading ? <p className="quiet" role="status">Working out the dry weight…</p>
        : failed ? <Notice tone="bad">Couldn’t load the dry weight. <button className="link" type="button" onClick={load}>Load again</button></Notice>
          : <Steps detail={item.dryWeight} units={units}
              // What the row asks for, in grams.
              rounded={(isWeightUnit(item.unit) ? gramsFor(item) : null) ?? item.dryWeight.short} />}
    </div>}
  </>;
}

export function EditPurchase({ units, disabled, onBuy }: { units: Units; disabled: boolean; onBuy: (grams: number) => void }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  // Typed in the household's weight unit, saved in grams. The server takes at most a tonne.
  const [unit, perUnit, max] = units === "us" ? ["ounces", 28.349523, 35_000] as const : ["grams", 1, 1_000_000] as const;
  return <div className="col-span-full pb-2">
    <p className="text-sm text-amber-800">Couldn’t work out the dry weight. Enter what you bought.</p>
    {!editing ? <button type="button" className="link" onClick={() => setEditing(true)}>Edit</button> :
      <form noValidate onSubmit={(event) => {
        event.preventDefault();
        const result = readNumber(text, { what: `the weight in ${unit}`, max });
        if ("error" in result) {
          setError(result.error);
          return event.currentTarget.querySelector("input")?.focus();
        }
        onBuy(result.value * perUnit);
      }}>
        <Field label={`Weight in ${unit}`} error={error}><input className={inputClass} inputMode="decimal" value={text}
          onChange={(event) => { setText(event.target.value); setError(""); }} /></Field>
        <div className="tools">
          <button type="submit" disabled={disabled} className={buttonClass.primary}>Add to pantry</button>
          <button type="button" className="link" onClick={() => setEditing(false)}>Cancel</button>
        </div>
      </form>}
  </div>;
}
