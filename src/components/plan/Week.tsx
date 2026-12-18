"use client";

import Link from "next/link";
import { createContext, useContext, useState, type ReactNode } from "react";
import { Intake } from "@/components/pantry/Intake";
import { usePantry } from "@/components/pantry/usePantry";
import { useRefreshWhenSaved } from "@/components/shell/sync";
import { Status } from "@/components/Status";
import { Icon } from "@/components/shell/Icons";
import { buttonClass, LoadFailed, Notice, Toggle } from "@/components/ui";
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

const PlanContext = createContext<{ store: PlanStore; firstWeek: string } | null>(null);

/**
 * One plan for everything shown at once. With two pages, Today and This Week (or Pantry and the
 * Shopping List) read and change the same saved week, so they never disagree.
 */
export function PlanStoreProvider({ children }: { children: ReactNode }) {
  // The week of the phone's own date.
  const [firstWeek] = useState(() => mondayOf(localToday()));
  const store = usePlan(firstWeek);
  // Food added to the pantry beside the shopping list leaves the list.
  useRefreshWhenSaved("/api/pantry", () => {
    const week = store.latest.current?.week;
    if (week) void store.send("GET", `/api/plan?week=${week}`, undefined, "");
  });
  return <PlanContext.Provider value={{ store, firstWeek }}>{children}</PlanContext.Provider>;
}

export function usePlanStore() {
  const context = useContext(PlanContext);
  if (!context) throw new Error("usePlanStore needs a PlanStoreProvider");
  return context;
}

/** "Anything new?": the pantry's own typed, photo and by-hand input, the week's preps, then the plan. */
export function AnythingNew({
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
  /** Without this there is no Cancel: planning is all this page is for. */
  onCancel?: () => void;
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
          {onCancel && (
            <button type="button" className={buttonClass.secondary} onClick={onCancel}>
              Cancel
            </button>
          )}
        </div>
      )}
      <Status store={store} />
    </section>
  );
}

/**
 * The week of the phone's own date, with the weeks either side a tap away. `plan` opens on
 * "Anything new?" while nothing is planned, `shopping` shows only the shopping list, and `review` is
 * the meals alone: planning and the week's preps are on the page beside it.
 */
export function Week({ pantry, mode = "week" }: { pantry: PantryState; mode?: "week" | "plan" | "shopping" | "review" }) {
  const { store, firstWeek } = usePlanStore();
  const [asking, setAsking] = useState(mode === "plan");
  const [view, setView] = useState<"meals" | "shopping">(mode === "shopping" ? "shopping" : "meals");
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
      setView(mode === "shopping" ? "shopping" : "meals");
    });
  };

  return (
    <div className="flex flex-col gap-4 pb-4">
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
          <div className="flex items-center justify-between gap-2 border-b border-stone-200">
            <button
              type="button"
              aria-label="Previous week"
              className="counter-button"
              disabled={store.disabled}
              onClick={() => go(addDays(plan.week, -7))}
            >
              <Icon name="prev" size={16} />
            </button>
            <h2 className="text-center text-[21px]">Week of {formatDate(plan.week)}</h2>
            <button
              type="button"
              aria-label="Next week"
              className="counter-button"
              disabled={store.disabled}
              onClick={() => go(addDays(plan.week, 7))}
            >
              <Icon name="next" size={16} />
            </button>
          </div>

          {plan.warnings.map((warning) => (
            <Notice key={warning} tone="warning">
              {warning}
            </Notice>
          ))}

          {!plan.planned && !asking && (
            <>
              <p className="text-stone-600">Nothing planned for this week yet.</p>
              {mode === "review" ? (
                <p className="text-stone-600">Choose its batch preps and make the plan on the facing page.</p>
              ) : mode === "shopping" ? (
                <Link href="/plan" className={buttonClass.primary}>
                  Plan my week
                </Link>
              ) : (
                <button type="button" className={buttonClass.primary} disabled={store.disabled} onClick={() => setAsking(true)}>
                  Plan my week
                </button>
              )}
              {pantry.items.length === 0 && (
                <Link
                  href="/pantry"
                  className="flex min-h-12 items-center justify-center rounded-lg border border-stone-300 bg-white px-4 font-medium"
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
              {mode !== "shopping" && (
                <div role="group" aria-label="Show" className="segment">
                  <button type="button" aria-pressed={view === "meals"} onClick={() => setView("meals")}>
                    Meals
                  </button>
                  <button type="button" aria-pressed={view === "shopping"} onClick={() => setView("shopping")}>
                    Shopping list ({plan.shopping.filter((item) => !item.checked).length})
                  </button>
                </div>
              )}
              {view === "shopping" ? (
                <ShoppingList store={store} plan={plan} />
              ) : (
                <>
                  {plan.note && <Notice tone="warning">{plan.note}</Notice>}
                  <ExtraNotes store={store} plan={plan} />
                  {plan.aiMock && plan.days.some((day) => day.meals.some((meal) => meal.source === "ai")) && (
                    <Notice tone="good" role="note">
                      <b>AI</b> · No AI key is set, so meals marked AI are made-up examples.
                    </Notice>
                  )}
                  {plan.noBreakfasts && (
                    <Notice tone="warning">
                      This week was planned before breakfasts. Tap Re-plan unlocked to add them: meals you have locked,
                      cooked, eaten or skipped stay as they are.
                    </Notice>
                  )}
                  <div>
                    <Toggle pressed={breakfasts} onClick={() => setBreakfasts(!breakfasts)}>
                      My breakfasts ({plan.myBreakfasts.length})
                    </Toggle>
                  </div>
                  {breakfasts && (
                    <MyBreakfasts
                      disabled={store.disabled}
                      onChanged={() => void store.send("GET", `/api/plan?week=${plan.week}`, undefined, "")}
                    />
                  )}
                  {mode !== "review" && <WeekPreps store={store} plan={plan} />}
                  {plan.days.map((day) => (
                    <section key={day.date} className="flex flex-col">
                      <div className="day-head">
                        <h3>
                          {dayName(day.date)}, {formatDate(day.date).replace(/, \d{4}$/, "")}
                        </h3>
                        {day.date === localToday() && <span className="kicker !text-[var(--green)]">Today</span>}
                      </div>
                      <ul className="flex flex-col">
                        {day.meals.map((meal) => (
                          <MealCard key={meal.id} store={store} plan={plan} meal={meal} />
                        ))}
                      </ul>
                      <DayExtras store={store} plan={plan} date={day.date} />
                    </section>
                  ))}
                  <WeekExtras store={store} plan={plan} />
                  <div className="flex flex-col border-t border-stone-200 pt-1">
                    <div className="tools">
                      <button
                        type="button"
                        className="link"
                        disabled={store.disabled}
                        onClick={() => {
                          const body = { week: plan.week, today: localToday() };
                          void store.sendWithProgress("POST", "/api/plan/replan", body, "Planning again…");
                        }}
                      >
                        Re-plan unlocked
                      </button>
                    </div>
                    <p className="quiet">Locked meals stay as they are.</p>
                  </div>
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
