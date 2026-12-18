"use client";

import Link from "next/link";
import { Dish, SceneStrip } from "@/components/Painting";
import { ActionBar } from "@/components/shell/ActionBar";
import { Icon } from "@/components/shell/Icons";
import { buttonClass, LoadFailed } from "@/components/ui";
import { localToday } from "@/lib/pantry/amounts";
import { SLOT_LABELS } from "@/lib/plan/types";
import { usePlanStore } from "./Week";

const heading = (date: string) =>
  new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));

/**
 * Today's three meals, read-only for now: opening one, cooking it and the rest stay on This Week
 * until the screens are restyled one by one.
 */
export function Today() {
  const { store, firstWeek } = usePlanStore();
  const { plan } = store;
  const today = localToday();
  const day = plan?.days.find((entry) => entry.date === today);
  return (
    <div className="flex flex-col gap-3">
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
          <h1 className="text-center text-[26px]">
            {heading(today).split(", ")[0]}, <i className="font-normal">{heading(today).split(", ")[1]}</i>
          </h1>
          {day && day.meals.length > 0 ? (
            <ul className="border-t border-stone-200">
              {day.meals.map((meal) => (
                <li key={meal.id} className="border-b border-stone-200 last:border-b-0">
                  <Link href="/" className="flex min-h-[104px] items-center gap-3 py-2">
                    <Dish kind={meal.slot} size={92} />
                    <span className="min-w-0 flex-1">
                      <span className="kicker text-amber-700">{SLOT_LABELS[meal.slot]}</span>
                      <span className="block font-display text-[19px] leading-6 text-stone-900">{meal.title ?? "Needs a pick"}</span>
                      {meal.summary && <span className="block text-sm text-stone-600">{meal.summary}</span>}
                    </span>
                    <Icon name="next" size={16} />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-stone-600">Nothing planned for today yet.</p>
          )}
        </>
      )}
      <ActionBar>
        <Link href="/plan" className={buttonClass.primary}>
          Plan my week <Icon name="arrow" size={18} />
        </Link>
        <Link href="/shopping" className="link">
          <Icon name="basket" size={21} />
          Shopping List
        </Link>
      </ActionBar>
    </div>
  );
}
