import { formatAmount, localToday } from "@/lib/pantry/amounts";
import { sectionColor } from "@/lib/pantry/section-colors";
import { CATEGORIES, CATEGORY_LABELS } from "@/lib/pantry/types";
import type { PlanState, ShoppingView } from "@/lib/plan/types";
import { DryDisclosure, EditPurchase } from "./DryWeight";
import type { PlanStore } from "./Week";

/** What the week needs that the pantry doesn't have, by store section. */
export function ShoppingList({ store, plan, full = true }: { store: PlanStore; plan: PlanState; full?: boolean }) {
  if (!plan.shopping.length) {
    return <p className="text-stone-600">Nothing to buy: your pantry covers this week.</p>;
  }

  const tick = (item: ShoppingView, purchasedGrams?: number) =>
    void store.run("Saving…", async () => {
      try {
        const body = { checked: !item.checked, today: localToday(), purchasedGrams };
        store.accept(await store.request<PlanState>("PATCH", `/api/plan/shopping/${item.id}`, body));
      } catch (error) {
        // The list may have changed since it was shown.
        store.accept(await store.request<PlanState>("GET", `/api/plan?week=${plan.week}`));
        throw error;
      }
    });

  return (
    <div className="flex flex-col gap-1">
      {full && <p className="quiet text-center border-b border-stone-200 pb-2">{plan.shopping.filter((item) => !item.checked).length} of {plan.shopping.length} left to pick up</p>}
      {CATEGORIES.map((section) => {
        const items = plan.shopping.filter((item) => item.section === section);
        if (!items.length) return null;
        return (
          <section key={section} className="flex flex-col gap-1">
            <h3 className="section-head !mt-3 !mb-0" style={{ color: sectionColor(section) }}>
              {CATEGORY_LABELS[section]}
            </h3>
            <ul aria-label={CATEGORY_LABELS[section]} className="border-t border-stone-200">
              {items.map((item) => (
                <li key={item.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center border-b border-stone-200 [overflow-wrap:anywhere] last:border-b-0">
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={item.checked}
                    disabled={store.disabled || (!!item.uncertain && item.qty === null)}
                    onClick={() => tick(item)}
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
                        item.qty !== null && item.unit !== null ? formatAmount(item.qty, item.unit, plan.units) : "Restock"}
                    </span>
                  </button>
                  <DryDisclosure item={item} store={store} week={plan.week} units={plan.units} />
                  {item.uncertain && <EditPurchase units={plan.units} disabled={store.disabled} onBuy={(grams) => tick(item, grams)} />}
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      {full && <p className="quiet">Tick what you&apos;ve bought and it goes into your pantry.</p>}
    </div>
  );
}
