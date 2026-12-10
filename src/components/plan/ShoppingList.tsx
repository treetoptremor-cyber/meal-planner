import { formatAmount } from "@/lib/pantry/amounts";
import { CATEGORIES, CATEGORY_LABELS } from "@/lib/pantry/types";
import type { PlanState } from "@/lib/plan/types";

/** What the week needs that the pantry doesn't have, by store section. */
export function ShoppingList({ plan }: { plan: PlanState }) {
  if (!plan.shopping.length) {
    return <p className="text-stone-600">Nothing to buy: your pantry covers this week.</p>;
  }
  return (
    <div className="flex flex-col gap-4">
      {CATEGORIES.map((section) => {
        const items = plan.shopping.filter((item) => item.section === section);
        if (!items.length) return null;
        return (
          <section key={section} className="flex flex-col gap-1">
            <h3 className="text-lg font-semibold">{CATEGORY_LABELS[section]}</h3>
            <ul aria-label={CATEGORY_LABELS[section]} className="rounded-lg border border-stone-300 bg-white px-3">
              {items.map((item) => (
                <li
                  key={item.id}
                  className="flex justify-between gap-3 border-b border-stone-200 py-2 [overflow-wrap:anywhere] last:border-b-0"
                >
                  <span className="min-w-0 first-letter:uppercase">{item.name}</span>
                  <span className="shrink-0 text-stone-600">
                    {item.qty !== null && item.unit !== null ? formatAmount(item.qty, item.unit, plan.units) : "Restock"}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
