import { useState } from "react";
import { Icon } from "@/components/shell/Icons";
import { buttonClass, Field, inputClass, Notice } from "@/components/ui";
import { readNumber } from "@/lib/number-input";
import { displayAmount as n } from "@/lib/plan/portion";
import type { DryWeight, PlanState, ShoppingView } from "@/lib/plan/types";
import type { PlanStore } from "./Week";

function Steps({ detail, rounded }: { detail: DryWeight; rounded: number }) {
  const { cooked, prepared, dry, ratio, measuredYield, onHand, short } = detail;
  const left = cooked - prepared;
  return (
    <div className="grid gap-1 pb-3 text-sm">
      {detail.dryCover?.map((lot, i) => <p key={i}>
        {n(lot.cooked)} g prepared ÷ {n(lot.ratio)} covers {n(lot.cooked / lot.ratio)} g dry.
      </p>)}
      {prepared > 0 && <p>{n(cooked)} g cooked needed, less {n(prepared)} g prepared and in date. {n(left)} g cooked still needed.</p>}
      {left > 0 && (detail.steps ?? [{ cooked: left, ratio, measuredYield }]).map((step, index) => (
        <div key={index}>
          {step.measuredYield && <p>Measured batch · {n(step.measuredYield)} g cooked ÷ {n(step.measuredYield / step.ratio)} g dry = {n(step.ratio)}</p>}
          <p>{n(step.cooked)} g cooked ÷ {n(step.ratio)} = {n(step.cooked / step.ratio)} g dry.</p>
        </div>
      ))}
      {dry > 0 && <p>{n(dry)} g needed dry{left > 0 ? " as well" : ""}.</p>}
      <p>You have {n(onHand)} g dry in the pantry, so you need {n(short)} g more.
        {Math.abs(short - rounded) > 0.001 && ` Rounded up to ${n(rounded)} g.`}</p>
    </div>
  );
}

/** Refresh the same plan when opening the calculation. Keep its last row through a failed read. */
export function DryDisclosure({ item, store, week }: { item: ShoppingView; store: PlanStore; week: string }) {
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
          : <Steps detail={item.dryWeight} rounded={item.unit === "g" ? item.qty! : item.dryWeight.short} />}
    </div>}
  </>;
}

export function EditPurchase({ disabled, onBuy }: { disabled: boolean; onBuy: (grams: number) => void }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  return <div className="col-span-full pb-2">
    <p className="text-sm text-amber-800">Couldn’t work out the dry weight. Enter what you bought.</p>
    {!editing ? <button type="button" className="link" onClick={() => setEditing(true)}>Edit</button> :
      <form onSubmit={(event) => {
        event.preventDefault();
        const result = readNumber(text, { what: "the weight in grams", max: 1_000_000 });
        if ("error" in result) return setError(result.error);
        onBuy(result.value);
      }}>
        <Field label="Weight in grams" error={error}><input className={inputClass} inputMode="decimal" value={text}
          onChange={(event) => { setText(event.target.value); setError(""); }} /></Field>
        <div className="tools">
          <button type="submit" disabled={disabled} className={buttonClass.primary}>Add to pantry</button>
          <button type="button" className="link" onClick={() => setEditing(false)}>Cancel</button>
        </div>
      </form>}
  </div>;
}
