import type { ReactNode } from "react";
import type { SavedItem } from "@/lib/offline-list";
import { formatAmount } from "@/lib/pantry/amounts";
import { sectionColor } from "@/lib/pantry/section-colors";
import { CATEGORIES, CATEGORY_LABELS } from "@/lib/pantry/types";
import type { PlanState } from "@/lib/plan/types";

/** The list by store section, with a box to tick for each item. */
export function ShoppingRows<T extends SavedItem>({
  items,
  units,
  disabled,
  onTick,
  extra,
}: {
  items: T[];
  units: PlanState["units"];
  disabled: boolean;
  onTick: (item: T) => void;
  /** More for an item's row, such as its dry weight. */
  extra?: (item: T) => ReactNode;
}) {
  return CATEGORIES.map((section) => {
    const here = items.filter((item) => item.section === section);
    if (!here.length) return null;
    return (
      <section key={section} className="flex flex-col gap-1">
        <h3 className="section-head !mt-3 !mb-0" style={{ color: sectionColor(section) }}>
          {CATEGORY_LABELS[section]}
        </h3>
        <ul aria-label={CATEGORY_LABELS[section]} className="border-t border-stone-200">
          {here.map((item) => (
            <li key={item.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center border-b border-stone-200 [overflow-wrap:anywhere] last:border-b-0">
              <button
                type="button"
                role="checkbox"
                aria-checked={item.checked}
                disabled={disabled || (!!item.uncertain && item.qty === null)}
                onClick={() => onTick(item)}
                className="flex min-h-12 w-full items-center gap-3 py-2 text-left"
              >
                <span
                  aria-hidden="true"
                  className="check-box"
                  data-checked={item.checked}
                >
                  {item.checked && "✓"}
                </span>
                <span className={`min-w-0 flex-1 first-letter:uppercase ${item.checked ? "text-stone-600 line-through decoration-emerald-700/60" : ""}`}>
                  {item.name}
                </span>
                <span className="shrink-0 text-[14px] text-stone-600">
                  {item.uncertain ? [item.qty ?? "Amount unknown", item.unit].join(" ") :
                    item.qty !== null && item.unit !== null ? formatAmount(item.qty, item.unit, units) : "Restock"}
                </span>
              </button>
              {extra?.(item)}
            </li>
          ))}
        </ul>
      </section>
    );
  });
}
