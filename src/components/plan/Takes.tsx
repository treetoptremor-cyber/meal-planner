"use client";

import { useId, useRef, useState, type ReactNode } from "react";
import { buttonClass, Field, focusFirstInvalid, inputClass, Sheet, Toggle, without } from "@/components/ui";
import { readNumber } from "@/lib/number-input";
import { Conversion, takeMeasure, UnitSelect, type Edit } from "@/components/prep/Measures";
import type { TakeMeasure } from "@/lib/prep/measure";
import type { Unit } from "@/lib/pantry/types";
import { formatDate } from "@/lib/pantry/amounts";
import { STOCK_LABELS, STOCK_LEVELS, type StockLevel } from "@/lib/pantry/types";
import type { CookEdits, CookItem, CookPreview } from "@/lib/plan/types";

/** "2 g", "1.5 bag", or just "3" for counted food: the entry's own unit, as it is edited. */
const inUnit = (qty: number, unit: CookItem["unit"]) => (unit === "item" ? `${qty}` : `${qty} ${unit}`);

function Substitute({ items, onAdd }: { items: CookItem[]; onAdd: (id: number, text: string) => void }) {
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const [amount, setAmount] = useState("");
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const item = items.find((entry) => entry.itemId === selected) ?? items[0];
  if (!item) return null;

  function add() {
    const result = readNumber(amount, { what: "how much you used", max: 1_000_000 });
    if ("error" in result) {
      setError(result.error);
      input.current?.focus();
      return;
    }
    onAdd(item.itemId, amount);
    setOpen(false);
  }

  return (
    <>
      <button
        type="button"
        className="link self-start"
        onClick={() => {
          setSelected(null);
          setAmount("");
          setError("");
          setOpen(true);
        }}
      >
        Used something else?
      </button>
      <Sheet open={open} kicker="Take from the pantry" title="Used something else?" onClose={() => setOpen(false)}>
        <div className="flex flex-col gap-3">
          <Field label="Add another pantry item">
            <select
              className={inputClass}
              value={item.itemId}
              onChange={(event) => {
                setSelected(Number(event.target.value));
                setAmount("");
                setError("");
              }}
            >
              {items.map((entry) => (
                <option key={entry.itemId} value={entry.itemId}>
                  {entry.name} ({inUnit(entry.have, entry.unit)})
                </option>
              ))}
            </select>
          </Field>
          <Field label={item.unit === "item" ? "Amount" : `Amount (${item.unit})`} error={error}>
            <input
              ref={input}
              className={inputClass}
              inputMode="decimal"
              value={amount}
              onChange={(event) => {
                setAmount(event.target.value);
                setError("");
              }}
            />
          </Field>
          <button type="button" className={buttonClass.primary} onClick={add}>
            Add
          </button>
        </div>
      </Sheet>
    </>
  );
}

/**
 * What cooking, or making a batch, takes from the pantry, to check and change before anything
 * is saved. `fields` shows it; `read` gives what to send, or what is wrong with it. `note` says
 * something about the amounts as they stand, right under them.
 */
export function useTakes(
  preview: CookPreview | null,
  note?: (takes: Required<CookEdits>["takes"]) => ReactNode,
  /** Something to show under a line, such as a switch. */
  extra?: (line: CookItem) => ReactNode,
  pickOther?: () => void,
  weights?: (line: CookItem) => TakeMeasure | undefined,
) {
  /** Only what has been typed: other lines show the suggested amount. */
  const errorId = useId();
  const [typed, setTyped] = useState<Record<number, Edit>>({});
  const [units, setUnits] = useState<Record<number, Unit>>({});
  const [added, setAdded] = useState<number[]>([]);
  const [levels, setLevels] = useState<Record<number, StockLevel>>({});

  const lines: (CookItem & { take?: number })[] = preview
    ? [...preview.lines, ...preview.others.filter((item) => added.includes(item.itemId))]
    : [];
  const others = preview?.others.filter((item) => !added.includes(item.itemId)) ?? [];
  const add = (id: number) => setAdded([...added, id]);
  const amountOf = (line: CookItem & { take?: number }) => {
    const info = weights?.(line);
    return info && takeMeasure(line.unit, line.take, typed[line.itemId], units[line.itemId] ?? line.unit, info, info.cooked);
  };

  /** A message for each line that was typed wrong, shown under it once something tries to save. */
  const [errors, setErrors] = useState<Record<number, string>>({});
  const list = useRef<HTMLUListElement>(null);

  function read(): Required<CookEdits> | { errors: Record<number, string> } {
    // An empty box counts as nothing taken; anything typed must be a plain, non-negative number.
    const takes: { itemId: number; qty: number }[] = [];
    const wrong: Record<number, string> = {};
    for (const line of lines) {
      const value = amountOf(line);
      const text = typed[line.itemId]?.text ?? String(line.take ?? "");
      if (value?.warning) {
        wrong[line.itemId] = value.warning;
        continue;
      }
      if (!text.trim()) {
        takes.push({ itemId: line.itemId, qty: 0 });
        continue;
      }
      const number = readNumber(text, { what: `how much ${line.name} you took`, allowZero: true, max: 1_000_000 });
      if ("error" in number) wrong[line.itemId] = number.error;
      else if (value && (value.qty === null || !Number.isFinite(value.qty) || value.qty > 1_000_000)) {
        wrong[line.itemId] = "Check the amount and unit.";
      } else takes.push({ itemId: line.itemId, qty: value?.qty ?? number.value });
    }
    if (Object.keys(wrong).length) return { errors: wrong };
    // Only the answers given: a staple left alone keeps whatever the pantry says by then.
    const staples = (preview?.staples ?? []).flatMap(({ itemId, status }) =>
      levels[itemId] && levels[itemId] !== status ? [{ itemId, status: levels[itemId] }] : [],
    );
    return { takes, staples };
  }

  const entered = note ? read() : null;
  const fields = preview && (
    <>
      {lines.length > 0 ? (
        <ul ref={list} aria-label="From the pantry" className="flex flex-col gap-3">
          {lines.map((line) => {
            const value = amountOf(line);
            const info = weights?.(line);
            const unit = units[line.itemId] ?? line.unit;
            const messageId = `${errorId}${line.itemId}-error`;
            // Read the same way as saving reads it, so "1,000" is nothing here and is refused there.
            const plain = readNumber(typed[line.itemId]?.text ?? String(line.take ?? ""), { what: "an amount", allowZero: true });
            const haveTaken = value ? value.qty : "value" in plain ? plain.value : null;
            return (
            <li key={line.itemId} className="flex flex-col gap-2 border-b border-stone-200 pb-3">
              <label className="field-label" htmlFor={errorId + line.itemId}>
                <span className="first-letter:uppercase">
                  {line.name}
                  {!value && line.unit !== "item" && ` (${line.unit})`}
                </span>
                <span className="field-help">
                  You have {inUnit(line.have, line.unit)}
                  {line.useBy && `, use by ${formatDate(line.useBy)}`}
                </span>
              </label>
              <div className="flex items-center gap-2">
                <input
                  id={errorId + line.itemId}
                  className={inputClass + " min-w-0"}
                  inputMode="decimal"
                  aria-label={`Amount of ${line.name} to take`}
                  aria-invalid={errors[line.itemId] ? true : undefined}
                  aria-describedby={errors[line.itemId] && !value?.warning ? messageId : undefined}
                  value={value?.shown ?? typed[line.itemId]?.text ?? String(line.take ?? "")}
                  onChange={(event) => {
                    setTyped({ ...typed, [line.itemId]: { unit, text: event.target.value } });
                    setErrors((current) => without(current, line.itemId));
                  }}
                />
                {value && <UnitSelect native={line.unit} label={`Unit for ${line.name} taken`} unit={unit}
                  onChange={(next) => { setUnits({ ...units, [line.itemId]: next }); setErrors((current) => without(current, line.itemId)); }} />}
              </div>
              {value && <Conversion value={value} measured={!!info?.measuredCup && value.cup === info.measuredCup} />}
              {errors[line.itemId] && !value?.warning && (
                <p id={messageId} role="alert" className="field-error">
                  {errors[line.itemId]}
                </p>
              )}
              {line.warning && <p className="text-sm text-red-700">{line.warning}</p>}
              {line.take === 0 && (
                <p className="text-sm text-amber-800">Couldn&apos;t work out how much. Enter what you used.</p>
              )}
              {haveTaken !== null && haveTaken > line.have && (
                <p className="text-sm text-amber-800">That uses all of it.</p>
              )}
              {extra?.(line)}
            </li>
          );})}
        </ul>
      ) : (
        <p>Nothing to take from the pantry.</p>
      )}
      {note && entered && !("errors" in entered) && note(entered.takes)}

      {others.length > 0 &&
        (pickOther ? (
          <button type="button" className="link self-start" onClick={pickOther}>
            Used something else?
          </button>
        ) : (
          <Substitute
            items={others}
            onAdd={(id, amount) => {
              setTyped({ ...typed, [id]: { text: amount, unit: others.find((line) => line.itemId === id)!.unit } });
              add(id);
            }}
          />
        ))}

      {preview.missing.length > 0 && (
        <p className="text-sm text-stone-600">Not in your pantry: {preview.missing.join(", ")}.</p>
      )}
      {preview.short.length > 0 && (
        <p className="text-sm text-stone-600">Less in your pantry than needed: {preview.short.join(", ")}.</p>
      )}

      {preview.staples.length > 0 && (
        <div className="flex flex-col gap-2">
          <h4 className="section-head !mt-1">Running low?</h4>
          {preview.staples.map((staple) => (
            <fieldset key={staple.itemId} className="flex flex-wrap items-center justify-between gap-2">
              <legend className="float-left first-letter:uppercase">{staple.name}</legend>
              <span className="flex gap-2">
                {STOCK_LEVELS.map((level) => (
                  <Toggle
                    key={level}
                    pressed={(levels[staple.itemId] ?? staple.status) === level}
                    onClick={() => setLevels({ ...levels, [staple.itemId]: level })}
                  >
                    {STOCK_LABELS[level]}
                  </Toggle>
                ))}
              </span>
            </fieldset>
          ))}
        </div>
      )}
    </>
  );

  /** Puts each refusal under its field, announced, and focuses the first. What was typed stays. */
  const fail = (refusal: { errors: Record<number, string> }) => {
    setErrors(refusal.errors);
    setTimeout(() => focusFirstInvalid(list.current), 0);
  };

  return { fields, read, fail, others, add };
}
