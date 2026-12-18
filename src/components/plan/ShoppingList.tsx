import { formatAmount, localToday } from "@/lib/pantry/amounts";
import { sectionColor } from "@/lib/pantry/section-colors";
import { CATEGORIES, CATEGORY_LABELS } from "@/lib/pantry/types";
import type { PlanState, ShoppingView } from "@/lib/plan/types";
import type { PlanStore } from "./Week";

/** What the week needs that the pantry doesn't have, by store section. */
export function ShoppingList({ store, plan }: { store: PlanStore; plan: PlanState }) {
  if (!plan.shopping.length) {
    return <p className="text-stone-600">Nothing to buy: your pantry covers this week.</p>;
  }

  const tick = (item: ShoppingView) =>
    void store.run("Saving…", async () => {
      try {
        const body = { checked: !item.checked, today: localToday() };
        store.accept(await store.request<PlanState>("PATCH", `/api/plan/shopping/${item.id}`, body));
      } catch (error) {
        // The list may have changed since it was shown.
        store.accept(await store.request<PlanState>("GET", `/api/plan?week=${plan.week}`));
        throw error;
      }
    });

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-stone-600">Tick what you&apos;ve bought and it goes into your pantry.</p>
      {CATEGORIES.map((section) => {
        const items = plan.shopping.filter((item) => item.section === section);
        if (!items.length) return null;
        return (
          <section key={section} className="flex flex-col gap-1">
            <h3 className="text-lg" style={{ color: sectionColor(section) }}>
              {CATEGORY_LABELS[section]}
            </h3>
            <ul aria-label={CATEGORY_LABELS[section]} className="rounded-lg border border-stone-300 bg-white px-3">
              {items.map((item) => (
                <li key={item.id} className="border-b border-stone-200 [overflow-wrap:anywhere] last:border-b-0">
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={item.checked}
                    disabled={store.disabled}
                    onClick={() => tick(item)}
                    className="flex min-h-12 w-full items-center gap-3 py-2 text-left"
                  >
                    <span
                      aria-hidden="true"
                      className={`flex size-6 shrink-0 items-center justify-center rounded border ${
                        item.checked ? "border-emerald-700 bg-emerald-700 text-white" : "border-stone-400"
                      }`}
                    >
                      {item.checked && "✓"}
                    </span>
                    <span className={`min-w-0 flex-1 first-letter:uppercase ${item.checked ? "text-stone-500 line-through" : ""}`}>
                      {item.name}
                    </span>
                    <span className="shrink-0 text-stone-600">
                      {item.qty !== null && item.unit !== null ? formatAmount(item.qty, item.unit, plan.units) : "Restock"}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
