"use client";

import { useEffect, useState } from "react";
import { buttonClass, inputClass, Toggle } from "@/components/ui";
import { formatDate } from "@/lib/pantry/amounts";
import { STOCK_LABELS, STOCK_LEVELS, type StockLevel } from "@/lib/pantry/types";
import type { CookItem, CookPreview, MealView } from "@/lib/plan/types";
import type { PlanStore } from "./Week";

/** "2 g", "1.5 bag", or just "3" for counted food: the entry's own unit, as it is edited. */
const inUnit = (qty: number, unit: CookItem["unit"]) => (unit === "item" ? `${qty}` : `${qty} ${unit}`);

/** What cooking takes from the pantry, to check and change before anything is saved. */
export function CookPanel({ store, meal, onClose }: { store: PlanStore; meal: MealView; onClose: () => void }) {
  const url = `/api/plan/meals/${meal.id}/cook`;
  const [preview, setPreview] = useState<CookPreview | null>(null);
  const [amounts, setAmounts] = useState<Record<number, string>>({});
  const [extra, setExtra] = useState<number[]>([]);
  const [levels, setLevels] = useState<Record<number, StockLevel>>({});
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    void store.run("Checking your pantry…", async () => {
      const next = await store.request<CookPreview>("GET", url);
      setPreview(next);
      setAmounts(Object.fromEntries(next.lines.map((line) => [line.itemId, String(line.take)])));
    });
    // Once, when the panel opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const cancel = (
    <button type="button" className={buttonClass.secondary} disabled={store.disabled} onClick={onClose}>
      Cancel
    </button>
  );
  if (!preview) return <div className="flex flex-col items-start border-t border-stone-200 pt-3">{cancel}</div>;

  const lines: (CookItem & { take?: number })[] = [
    ...preview.lines,
    ...preview.others.filter((item) => extra.includes(item.itemId)),
  ];
  const others = preview.others.filter((item) => !extra.includes(item.itemId));

  function confirm() {
    const takes = lines.map(({ itemId }) => {
      const text = (amounts[itemId] ?? "").trim().replace(",", ".");
      return { itemId, qty: text ? Number(text) : 0 };
    });
    if (takes.some(({ qty }) => !Number.isFinite(qty) || qty < 0)) {
      return setProblem("Enter amounts as numbers, such as 2 or 0.5.");
    }
    setProblem(null);
    // Only the answers given: a staple left alone keeps whatever the pantry says by then.
    const staples = preview!.staples.flatMap(({ itemId, status }) =>
      levels[itemId] && levels[itemId] !== status ? [{ itemId, status: levels[itemId] }] : [],
    );
    void store.send("POST", url, { takes, staples }, "Updating your pantry…", onClose);
  }

  return (
    <div className="flex flex-col gap-4 border-t border-stone-200 pt-3">
      <div>
        <h4 className="font-semibold">Take from the pantry</h4>
        <p className="text-sm text-stone-600">
          For {preview.servings} {preview.servings === 1 ? "serving" : "servings"}. Change anything that&apos;s different.
        </p>
      </div>

      {lines.length > 0 ? (
        <ul aria-label="From the pantry" className="flex flex-col gap-3">
          {lines.map((line) => (
            <li key={line.itemId} className="flex items-center justify-between gap-3">
              <span className="min-w-0">
                <span className="block first-letter:uppercase">{line.name}</span>
                <span className="block text-sm text-stone-600">
                  You have {inUnit(line.have, line.unit)}
                  {line.useBy && `, use by ${formatDate(line.useBy)}`}
                </span>
                {line.take === 0 && (
                  <span className="block text-sm text-amber-800">Couldn&apos;t work out how much. Enter what you used.</span>
                )}
                {Number(amounts[line.itemId]) > line.have && (
                  <span className="block text-sm text-amber-800">That uses all of it.</span>
                )}
              </span>
              <span className="flex shrink-0 items-center gap-2">
                <input
                  className={`${inputClass} !w-24`}
                  inputMode="decimal"
                  aria-label={`Amount of ${line.name} to take`}
                  value={amounts[line.itemId] ?? ""}
                  onChange={(event) => setAmounts({ ...amounts, [line.itemId]: event.target.value })}
                />
                <span className="w-12 text-sm text-stone-600">{line.unit === "item" ? "" : line.unit}</span>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p>Nothing to take from the pantry.</p>
      )}

      {others.length > 0 && (
        <select
          className={inputClass}
          aria-label="Add another pantry item"
          value=""
          onChange={(event) => event.target.value && setExtra([...extra, Number(event.target.value)])}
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

      {problem && (
        <p role="alert" className="text-red-700">
          {problem}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={buttonClass.primary} disabled={store.disabled} onClick={confirm}>
          Confirm cooked
        </button>
        {cancel}
      </div>
    </div>
  );
}
