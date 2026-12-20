import { inputClass } from "@/components/classes";
import { readNumber } from "@/lib/number-input";
import type { Unit } from "@/lib/pantry/types";
import { displayAmount } from "@/lib/plan/portion";
import type { TakeMeasure } from "@/lib/prep/measure";

export const noCup = "No cup weight for this food. Use grams or ounces.";
const noWeight = "This pantry item has no known weight. Use its original unit or add its weight in Pantry.";
const labels = { g: "grams", oz: "ounces", cup: "cups" };
export type Edit = { unit: Unit; text: string };

/** Keep the original edit, not the rounded number shown after switching units. */
export function measure(native: Unit, suggested: number | undefined, edit: Edit | undefined,
  unit: Unit, each: number | null, cup: number | null) {
  const factor = (u: Unit) => u === "cup" ? cup : u === "g" ? 1 : u === "oz" ? 28.349523 : each;
  const source = edit?.unit ?? native;
  const text = edit?.text ?? String(suggested ?? "");
  const parsed = readNumber(text || "0", { what: "an amount", allowZero: true });
  const amount = "value" in parsed ? parsed.value : null;
  const weight = amount !== null && factor(source) ? amount * factor(source)! : null;
  const warning = (unit === "cup" || source === "cup") && !cup ? noCup :
    (unit !== native || source !== native) && !each ? noWeight : null;
  const shown = source === unit || !text || weight === null || !factor(unit) ? text : displayAmount(weight / factor(unit)!);
  // A cup in a dry pantry entry need not weigh the same as a cup selected
  // after switching to cooked. Always send the equivalent in the stored unit.
  const qty = source === native && (source !== "cup" || cup === each)
    ? amount : weight !== null && each ? weight / each : null;
  return { shown, qty, weight, warning, unit, cup };
}

export function takeMeasure(native: Unit, suggested: number | undefined, edit: Edit | undefined,
  unit: Unit, info: TakeMeasure, cooked: boolean) {
  return measure(native, suggested, edit, unit, info.each, cooked ? info.cookedCup : info.rawCup);
}

export function UnitSelect({ native, label, unit, onChange }: {
  native: Unit; label: string; unit: Unit; onChange: (unit: Unit) => void;
}) {
  return <select className={inputClass + " !w-28 shrink-0"} aria-label={label} value={unit}
    onChange={(event) => onChange(event.target.value as Unit)}>
    {!(native in labels) && <option value={native}>{native}</option>}
    {Object.entries(labels).map(([value, name]) => <option value={value} key={value}>{name}</option>)}
  </select>;
}

export function Conversion({ value, measured = false }: { value: ReturnType<typeof measure>; measured?: boolean }) {
  if (value.warning) return <p role="alert" className="text-sm text-amber-800">{value.warning}</p>;
  if (value.unit === "g" || value.weight === null) return null;
  return <p className="quiet">{displayAmount(value.weight)} g
    {value.unit === "cup" && value.cup && <> · {measured ? "Measured" : "Estimated"} at {displayAmount(value.cup)} g per cup</>}
  </p>;
}
