"use client";

import Link from "next/link";
import { useState } from "react";
import { Intake } from "@/components/pantry/Intake";
import { usePantry } from "@/components/pantry/usePantry";
import { Status } from "@/components/Status";
import { StillLife } from "@/components/art";
import { buttonClass, LoadFailed, secondaryLinkClass, Toggle } from "@/components/ui";
import { useServerState } from "@/components/useServerState";
import { addDays, formatDate, localToday } from "@/lib/pantry/amounts";
import type { PantryState } from "@/lib/pantry/types";
import type { PlanState } from "@/lib/plan/types";
import { dayName, mondayOf } from "@/lib/plan/week";
import { MyBreakfasts } from "./Breakfasts";
import { DayExtras, ExtraNotes, WeekExtras } from "./Extras";
import { MealCard } from "./MealCard";
import { PrepPicker, usePrepPicker, type PrepSelection } from "./PrepPicker";
import { ShoppingList } from "./ShoppingList";
import { WeekPreps } from "./WeekPreps";

function usePlan(firstWeek: string) {
  const { value, ...state } = useServerState<PlanState | null>(null, `/api/plan?week=${firstWeek}`);
  return { ...state, plan: value };
}

export type PlanStore = ReturnType<typeof usePlan>;

/** "Anything new?": the pantry's own typed, photo and by-hand input, the week's preps, then the plan. */
function AnythingNew({
  week,
  initial,
  disabled,
  onPlan,
  onCancel,
}: {
  week: string;
  initial: PantryState;
  disabled: boolean;
  onPlan: (preps: PrepSelection | undefined) => void;
  onCancel: () => void;
}) {
  const store = usePantry(initial);
  const picker = usePrepPicker(week);
  const [reviewing, setReviewing] = useState(false);
  return (
    <section className="flex flex-col gap-4" aria-labelledby="new-heading">
      <div>
        <h2 id="new-heading" className="text-xl font-semibold">
          Anything new?
        </h2>
        <p className="text-stone-600">Add food you&apos;ve bought since last time, or go straight to the plan.</p>
      </div>
      <Intake store={store} initialMode={null} onReviewing={setReviewing} />
      {!reviewing && (
        <div className="border-t border-stone-200 pt-4">
          <MyBreakfasts onChanged={() => {}} />
        </div>
      )}
      {!reviewing && <PrepPicker picker={picker} />}
      {!reviewing && (
        <div className="flex flex-col gap-2 border-t border-stone-200 pt-4">
          <button
            type="button"
            className={buttonClass.primary}
            // Not until the preps have loaded or failed to, so a choice isn't lost.
            disabled={disabled || store.disabled || !picker.store.ready || picker.store.busy !== null}
            onClick={() => onPlan(picker.selection())}
          >
            Make the plan
          </button>
          <button type="button" className={buttonClass.secondary} onClick={onCancel}>
            Cancel
          </button>
        </div>
      )}
      <Status store={store} />
    </section>
  );
}

/** The week of the phone's own date, with the weeks either side a tap away. */
export function Week({ pantry }: { pantry: PantryState }) {
  const [firstWeek] = useState(() => mondayOf(localToday()));
  const store = usePlan(firstWeek);
  const [asking, setAsking] = useState(false);
  const [view, setView] = useState<"meals" | "shopping">("meals");
  const [breakfasts, setBreakfasts] = useState(false);
  const { plan } = store;

  function go(week: string) {
    setAsking(false);
    void store.send("GET", `/api/plan?week=${week}`, undefined, "Loading…");
  }

  const generate = (week: string, preps: PrepSelection | undefined) => {
    const body = { week, preps, today: localToday() };
    void store.sendWithProgress("POST", "/api/plan", body, "Planning your meals…", () => {
      setAsking(false);
      setView("meals");
    });
  };

  return (
    <div className="flex flex-col gap-4 pb-32">
      {!plan ? (
        store.ready ? (
          <LoadFailed
            what="The plan"
            disabled={store.disabled}
            onRetry={() => void store.send("GET", `/api/plan?week=${firstWeek}`, undefined, "Loading…")}
          />
        ) : (
          <p className="text-stone-600">Loading the plan…</p>
        )
      ) : (
        <>
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              aria-label="Previous week"
              className={buttonClass.secondary}
              disabled={store.disabled}
              onClick={() => go(addDays(plan.week, -7))}
            >
              ‹
            </button>
            <h2 className="text-center text-lg font-semibold">Week of {formatDate(plan.week)}</h2>
            <button
              type="button"
              aria-label="Next week"
              className={buttonClass.secondary}
              disabled={store.disabled}
              onClick={() => go(addDays(plan.week, 7))}
            >
              ›
            </button>
          </div>

          {plan.warnings.map((warning) => (
            <p key={warning} className="wash-ochre p-3 text-ochre-900">
              {warning}
            </p>
          ))}

          {!plan.planned && !asking && (
            <>
              <div className="flex flex-col items-center gap-1 pt-2 text-center">
                <StillLife className="w-full max-w-xs" />
                <p className="font-display text-lg text-stone-600 italic [font-variation-settings:'SOFT'_100]">
                  Nothing planned for this week yet.
                </p>
              </div>
              <button type="button" className={buttonClass.primary} disabled={store.disabled} onClick={() => setAsking(true)}>
                Plan my week
              </button>
              {pantry.items.length === 0 && (
                <Link
                  href="/pantry"
                  className={secondaryLinkClass}
                >
                  Fill your pantry
                </Link>
              )}
            </>
          )}
          {!plan.planned && !asking && plan.shopping.length > 0 && (
            <section aria-labelledby="batch-shopping" className="flex flex-col gap-2">
              <h3 id="batch-shopping" className="text-lg font-semibold">
                Shopping for batch prep
              </h3>
              <ShoppingList store={store} plan={plan} />
            </section>
          )}
          {!plan.planned && asking && (
            <AnythingNew
              key={plan.week}
              week={plan.week}
              initial={pantry}
              disabled={store.disabled}
              onPlan={(preps) => generate(plan.week, preps)}
              onCancel={() => setAsking(false)}
            />
          )}

          {plan.planned && (
            <>
              <div className="grid grid-cols-2 gap-2">
                <Toggle pressed={view === "meals"} onClick={() => setView("meals")}>
                  Meals
                </Toggle>
                <Toggle pressed={view === "shopping"} onClick={() => setView("shopping")}>
                  Shopping list ({plan.shopping.filter((item) => !item.checked).length})
                </Toggle>
              </div>
              {view === "shopping" ? (
                <ShoppingList store={store} plan={plan} />
              ) : (
                <>
                  <div className="flex flex-col gap-1">
                    <button
                      type="button"
                      className={buttonClass.secondary}
                      disabled={store.disabled}
                      onClick={() => {
                        const body = { week: plan.week, today: localToday() };
                        void store.sendWithProgress("POST", "/api/plan/replan", body, "Planning again…");
                      }}
                    >
                      Re-plan unlocked
                    </button>
                    <p className="text-sm text-stone-600">Locked meals stay as they are.</p>
                  </div>
                  {plan.note && (
                    <p className="wash-ochre p-3 text-ochre-900">{plan.note}</p>
                  )}
                  <ExtraNotes store={store} plan={plan} />
                  {plan.aiMock && plan.days.some((day) => day.meals.some((meal) => meal.source === "ai")) && (
                    <p className="text-sm text-ochre-800">
                      No AI key is set, so meals marked AI are made-up examples.
                    </p>
                  )}
                  {plan.noBreakfasts && (
                    <p className="wash-ochre p-3 text-ochre-900">
                      This week was planned before breakfasts. Tap Re-plan unlocked to add them: meals you have locked,
                      cooked, eaten or skipped stay as they are.
                    </p>
                  )}
                  <Toggle pressed={breakfasts} onClick={() => setBreakfasts(!breakfasts)}>
                    My breakfasts ({plan.myBreakfasts.length})
                  </Toggle>
                  {breakfasts && (
                    <MyBreakfasts
                      disabled={store.disabled}
                      onChanged={() => void store.send("GET", `/api/plan?week=${plan.week}`, undefined, "")}
                    />
                  )}
                  <WeekPreps store={store} plan={plan} />
                  {plan.days.map((day) => (
                    <section key={day.date} className="flex flex-col gap-2 pt-2">
                      <h3 className="flex items-baseline gap-2 text-xl font-semibold">
                        {dayName(day.date)},{" "}
                        <span className="font-sans text-sm font-medium tracking-wide text-stone-600">
                          {formatDate(day.date).replace(/, \d{4}$/, "")}
                        </span>
                      </h3>
                      <ul className="flex flex-col gap-2">
                        {day.meals.map((meal) => (
                          <MealCard key={meal.id} store={store} plan={plan} meal={meal} />
                        ))}
                      </ul>
                      <DayExtras store={store} plan={plan} date={day.date} />
                    </section>
                  ))}
                  <WeekExtras store={store} plan={plan} />
                </>
              )}
            </>
          )}
        </>
      )}
      <Status store={store} />
    </div>
  );
}
