"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { SceneStrip } from "@/components/Painting";
import { ActionBar } from "@/components/shell/ActionBar";
import { useSpread } from "@/components/shell/context";
import { Icon } from "@/components/shell/Icons";
import { Status } from "@/components/Status";
import { buttonClass, LoadFailed } from "@/components/ui";
import { addDays, localToday } from "@/lib/pantry/amounts";
import type { PlanState } from "@/lib/plan/types";
import { mondayOf } from "@/lib/plan/week";
import { DayExtras, ExtraNotes } from "./Extras";
import { MealCard } from "./MealCard";
import { PlanActionBar } from "./TypedDish";
import { useMealPaintings } from "./typedDrafts";
import { usePlanStore, type PlanStore } from "./Week";

const heading = (date: string) =>
  new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));

/**
 * One day's meals, with the week's other days an arrow away. Each meal opens to what it needs and
 * everything that can be done with it: cook it, skip it, swap it, change who eats.
 */
export function Today() {
  const { store, firstWeek } = usePlanStore();
  const spread = useSpread();
  const { plan } = store;
  const today = localToday();
  const [date, setDate] = useState(today);
  const day = plan?.days.find((entry) => entry.date === date);
  const [first, second] = heading(date).split(", ");

  // A day outside the week on screen needs that week.
  const weekNeeded = mondayOf(date);
  useEffect(() => {
    if (plan && plan.week !== weekNeeded && !store.busy) void store.send("GET", `/api/plan?week=${weekNeeded}`, undefined, "");
    // Only when the day changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [weekNeeded]);

  const paintings = useMealPaintings(plan, day?.meals ?? []);
  const step = (by: number) => setDate(addDays(date, by));

  return (
    <div className="flex flex-col gap-1 pb-4">
      <SceneStrip />
      {!plan ? (
        store.ready ? (
          <LoadFailed
            what="Today"
            disabled={store.disabled}
            onRetry={() => void store.send("GET", `/api/plan?week=${firstWeek}`, undefined, "Loading…")}
          />
        ) : (
          <p className="text-stone-600">Loading today…</p>
        )
      ) : (
        <>
          <h1 className="text-center text-[26px] leading-[1.15]">
            {first}, <i className="font-normal">{second}</i>
          </h1>
          <div className="day-tabs">
            <button type="button" className="counter-button" aria-label="Previous day" disabled={store.disabled} onClick={() => step(-1)}>
              <Icon name="prev" size={16} />
            </button>
            <div className="tab-center">
              {date === today ? (
                <span aria-current="page">Today</span>
              ) : (
                <button type="button" onClick={() => setDate(today)}>
                  Today
                </button>
              )}
              {!spread && <Link href="/">This Week</Link>}
            </div>
            <button type="button" className="counter-button" aria-label="Next day" disabled={store.disabled} onClick={() => step(1)}>
              <Icon name="next" size={16} />
            </button>
          </div>
          <ExtraNotes store={store} plan={plan} />
          {day && day.meals.length > 0 ? (
            <>
              <ul className="flex flex-col" aria-label={`Meals for ${heading(date)}`}>
                {day.meals.map((meal) => (
                  <MealCard key={meal.id} store={store} plan={plan} meal={meal} painting={paintings.get(meal.id)} showAiNote />
                ))}
              </ul>
              <DayExtras store={store} plan={plan} date={date} />
            </>
          ) : (
            <p className="py-3 text-stone-600">{plan.planned || plan.week !== weekNeeded ? "Nothing planned for this day." : "Nothing planned for today yet."}</p>
          )}
        </>
      )}
      <Status store={store} />
      <TodayActions store={store} plan={plan} />
    </div>
  );
}

function TodayActions({ store, plan }: { store: PlanStore; plan: PlanState | null }) {
  const actions = (
    <>
      <Link href="/plan" className={buttonClass.primary}>
        Plan my week <Icon name="arrow" size={18} />
      </Link>
      <Link href="/shopping" className="link">
        <Icon name="basket" size={21} />
        Shopping List
      </Link>
    </>
  );
  if (!plan) return <ActionBar>{actions}</ActionBar>;
  return (
    <PlanActionBar store={store} plan={plan}>
      {actions}
    </PlanActionBar>
  );
}
