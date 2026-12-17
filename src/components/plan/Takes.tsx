"use client";

import { useState, type ReactNode } from "react";
import { inputClass, Toggle } from "@/components/ui";
import { formatDate } from "@/lib/pantry/amounts";
import { STOCK_LABELS, STOCK_LEVELS, type StockLevel } from "@/lib/pantry/types";
import type { CookEdits, CookItem, CookPreview } from "@/lib/plan/types";

/** "2 g", "1.5 bag", or just "3" for counted food: the entry's own unit, as it is edited. */
const inUnit = (qty: number, unit: CookItem["unit"]) => (unit === "item" ? `${qty}` : `${qty} ${unit}`);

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
) {
  /** Only what has been typed: other lines show the suggested amount. */
  const [typed, setTyped] = useState<Record<number, string>>({});
  const [added, setAdded] = useState<number[]>([]);
  const [levels, setLevels] = useState<Record<number, StockLevel>>({});

  const lines: (CookItem & { take?: number })[] = preview
    ? [...preview.lines, ...preview.others.filter((item) => added.includes(item.itemId))]
    : [];
  const others = preview?.others.filter((item) => !added.includes(item.itemId)) ?? [];
  const amountOf = (line: CookItem & { take?: number }) => typed[line.itemId] ?? String(line.take ?? "");

  function read(): Required<CookEdits> | { error: string } {
    const takes = lines.map((line) => {
      const text = amountOf(line).trim().replace(",", ".");
      return { itemId: line.itemId, qty: text ? Number(text) : 0 };
    });
    if (takes.some(({ qty }) => !Number.isFinite(qty) || qty < 0)) {
      return { error: "Enter amounts as numbers, such as 2 or 0.5." };
    }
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
        <ul aria-label="From the pantry" className="flex flex-col gap-3">
          {lines.map((line) => (
            <li key={line.itemId} className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-3">
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  <span className="block first-letter:uppercase">{line.name}</span>
                  <span className="block text-sm text-stone-600">
                    You have {inUnit(line.have, line.unit)}
                    {line.useBy && `, use by ${formatDate(line.useBy)}`}
                  </span>
                  {line.warning && <span className="block text-sm text-madder-700">{line.warning}</span>}
                  {line.take === 0 && (
                    <span className="block text-sm text-ochre-800">Couldn&apos;t work out how much. Enter what you used.</span>
                  )}
                  {Number(amountOf(line)) > line.have && (
                    <span className="block text-sm text-ochre-800">That uses all of it.</span>
                  )}
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <input
                    className={`${inputClass} !w-24`}
                    inputMode="decimal"
                    aria-label={`Amount of ${line.name} to take`}
                    value={amountOf(line)}
                    onChange={(event) => setTyped({ ...typed, [line.itemId]: event.target.value })}
                  />
                  <span className="w-12 text-sm text-stone-600">{line.unit === "item" ? "" : line.unit}</span>
                </span>
              </div>
              {extra?.(line)}
            </li>
          ))}
        </ul>
      ) : (
        <p>Nothing to take from the pantry.</p>
      )}
      {note && entered && !("error" in entered) && note(entered.takes)}

      {others.length > 0 && (
        <select
          className={inputClass}
          aria-label="Add another pantry item"
          value=""
          onChange={(event) => event.target.value && setAdded([...added, Number(event.target.value)])}
        >
          <option value="">Used something else?</option>
          {others.map((item) => (
            <option key={item.itemId} value={item.itemId}>
              {item.name} ({inUnit(item.have, item.unit)})
            </option>
          ))}
        </select>
      )}

      {preview.missing.length > 0 && (
        <p className="text-sm text-stone-600">Not in your pantry: {preview.missing.join(", ")}.</p>
      )}
      {preview.short.length > 0 && (
        <p className="text-sm text-stone-600">Less in your pantry than needed: {preview.short.join(", ")}.</p>
      )}

      {preview.staples.length > 0 && (
        <div className="flex flex-col gap-2">
          <h4 className="font-semibold">Running low?</h4>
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

  return { fields, read };
}
