import { announceSaved } from "@/components/shell/sync";
import { addTick, readTicks, sendTicks, TICKS_SENT } from "@/lib/offline-list";
import { localToday } from "@/lib/pantry/amounts";
import type { PlanState, ShoppingView } from "@/lib/plan/types";
import { DryDisclosure, EditPurchase } from "./DryWeight";
import { ShoppingRows } from "./ShoppingRows";
import type { PlanStore } from "./Week";

const unreachable = (error: unknown) => error instanceof Error && "unreachable" in error;

/** What the week needs that the pantry doesn't have, by store section. */
export function ShoppingList({ store, plan, full = true }: { store: PlanStore; plan: PlanState; full?: boolean }) {
  if (!plan.shopping.length) {
    return <p className="text-stone-600">Nothing to buy: your pantry covers this week.</p>;
  }

  const tick = (item: ShoppingView, purchasedGrams?: number) =>
    void store.run("Saving…", async () => {
      const body = { checked: !item.checked, today: localToday(), purchasedGrams };
      const kept = { id: item.id, name: item.name, ...body };
      // An earlier tick of this item may be on its way. This one goes after it, never before.
      if (readTicks().some(({ id }) => id === item.id) && addTick(kept)) {
        if (await sendTicks()) announceSaved(TICKS_SENT);
        return;
      }
      try {
        store.accept(await store.request<PlanState>("PATCH", `/api/plan/shopping/${item.id}`, body));
      } catch (error) {
        // No signal in the shop: this phone keeps the tick and sends it later.
        if (unreachable(error) && addTick(kept)) return;
        // The list may have changed since it was shown.
        store.accept(await store.request<PlanState>("GET", `/api/plan?week=${plan.week}`));
        throw error;
      }
    });

  return (
    <div className="flex flex-col gap-1">
      {full && <p className="quiet text-center border-b border-stone-200 pb-2">{plan.shopping.filter((item) => !item.checked).length} of {plan.shopping.length} left to pick up</p>}
      <ShoppingRows
        items={plan.shopping}
        units={plan.units}
        disabled={store.disabled}
        onTick={(item) => tick(item)}
        extra={(item) => (
          <>
            <DryDisclosure item={item} store={store} week={plan.week} units={plan.units} />
            {item.uncertain && <EditPurchase units={plan.units} disabled={store.disabled} onBuy={(grams) => tick(item, grams)} />}
          </>
        )}
      />
      {full && <p className="quiet">Tick what you&apos;ve bought and it goes into your pantry.</p>}
    </div>
  );
}
