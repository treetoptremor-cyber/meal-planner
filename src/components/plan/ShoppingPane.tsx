"use client";

import Image from "next/image";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { BASKET_PAINTING } from "@/art";
import { Dish } from "@/components/Painting";
import { useOfflineList } from "@/components/offline/useOfflineList";
import { ActionBar } from "@/components/shell/ActionBar";
import { useSpread } from "@/components/shell/context";
import { Icon } from "@/components/shell/Icons";
import { useRefreshWhenSaved } from "@/components/shell/sync";
import { Status } from "@/components/Status";
import { Notice, PageHead } from "@/components/ui";
import { clearMissed, withTicks } from "@/lib/offline-list";
import { CATEGORIES, type PantryState } from "@/lib/pantry/types";
import { ShareList } from "./ShareList";
import { ShoppingList } from "./ShoppingList";
import { PlanLoading, usePlanStore, WeekArrows } from "./Week";

const sections = ["Produce to Bakery", "Grains to Spices", "Oils to Other"];

export function ShoppingPane({ pantry }: { pantry: PantryState }) {
  const { store } = usePlanStore();
  const { ticks, missed } = useOfflineList();
  const plan = store.plan && { ...store.plan, shopping: withTicks(store.plan.shopping, ticks) };
  const view = useSearchParams().get("view");
  const restock = view === "restock";
  const spread = useSpread();
  const aisle = sections.findIndex((_, index) => view === "aisles" + index);
  const aisleItems = plan?.shopping.filter((item) => Math.floor(CATEGORIES.indexOf(item.section) / 4) === aisle) ?? [];
  useRefreshWhenSaved("/api/prep/batches/", () => {
    if (plan) void store.send("GET", `/api/plan?week=${plan.week}`, undefined, "");
  });
  if (!plan) return <><PlanLoading /><Status store={store} /></>;
  const empty = !plan.shopping.length;
  const title = aisle !== -1 ? sections[aisle] : restock ? "Restock" : !plan.planned ? (empty ? "Nothing planned yet" : "Shopping for batch prep") : empty ? "Nothing to buy" : null;
  return (
    <section>
      <h1 className="sr-only">Shopping List</h1>
      {title ? <PageHead kicker="Shopping List" title={title} level={2} dish={5} /> :
        <div className="basket" data-testid="shopping-basket">
          <Image src={BASKET_PAINTING} alt="" unoptimized loading="eager" sizes="300px" />
        </div>}
      {!plan.planned && <p className="text-stone-600">Nothing planned for this week yet.</p>}
      {ticks.length > 0 && (
        <p role="status" className="quiet text-center">
          Couldn&apos;t reach the app. {ticks.length} {ticks.length === 1 ? "tick is" : "ticks are"} kept on this phone and will be sent when you&apos;re back online.
        </p>
      )}
      {missed.length > 0 && (
        <Notice>
          The list changed while you were offline, so these weren&apos;t ticked off: {missed.join(", ")}. If you bought them, add them to your pantry.{" "}
          <button type="button" className="link" onClick={() => clearMissed()}>Dismiss</button>
        </Notice>
      )}
      {aisle !== -1 ? <>
        {aisleItems.length
          ? <ShoppingList store={store} plan={{ ...plan, shopping: aisleItems }} full={false} />
          : <p>Nothing to buy in these sections.</p>}
        <Link href={`/shopping?week=${plan.week}`} className="link">Shopping List</Link>
      </> : restock ? <>
        {plan.shopping.some((item) => item.qty === null && !item.uncertain)
          ? <ShoppingList store={store} plan={{ ...plan, shopping: plan.shopping.filter((item) => item.qty === null && !item.uncertain) }} />
          : <p>No staples to restock.</p>}
        <Link href={`/shopping?week=${plan.week}`} className="link">All sections</Link>
      </> : <>
        {(plan.planned || !empty) && <ShoppingList store={store} plan={plan} />}
        {plan.planned && empty && <Dish n={5} size={170} className="mx-auto my-5" />}
        {!plan.planned && <Link href={`/plan?week=${plan.week}`} className="row">{empty ? "Plan my week" : "Batch preps"}</Link>}
        {!spread && !plan.planned && !pantry.items.length && <Link className="row" href="/pantry">Fill your pantry</Link>}
        {!empty && (
          <div className="tools">
            {sections.map((name, index) => (
              <Link key={name} className="link" href={`/shopping?week=${plan.week}&view=aisles${index}`}>{name}</Link>
            ))}
          </div>
        )}
        {plan.shopping.some((item) => item.qty === null && !item.uncertain) && <Link href={`/shopping?week=${plan.week}&view=restock`} className="link">Restock</Link>}
      </>}
      <WeekArrows plan={plan} />
      <ActionBar>
        <Link className="link" href={`/?week=${plan.week}`}>This Week</Link>
        <ShareList />
        {!spread && <Link className="link" href="/pantry">View pantry <Icon name="arrow" /></Link>}
      </ActionBar>
      <Status store={store} />
    </section>
  );
}
