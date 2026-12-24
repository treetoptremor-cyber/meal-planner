"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { SceneStrip } from "@/components/Painting";
import { ActionBar } from "@/components/shell/ActionBar";
import { useLeafSide, useNotebook, useSpread } from "@/components/shell/context";
import { useRefreshWhenSaved } from "@/components/shell/sync";
import { Status } from "@/components/Status";
import { Icon } from "@/components/shell/Icons";
import { buttonClass, LoadFailed, Notice, PageHead } from "@/components/ui";
import { useServerState } from "@/components/useServerState";
import { saveList, TICKS_SENT } from "@/lib/offline-list";
import { addDays, formatDate, isDate, localToday } from "@/lib/pantry/amounts";
import { portionLabel } from "@/lib/plan/portion";
import { SLOT_LABELS, type PlanState } from "@/lib/plan/types";
import { dayName, mondayOf } from "@/lib/plan/week";
import { MyBreakfasts } from "./Breakfasts";
import { AddExtra, DayExtras, ExtraNotes, WeekExtras } from "./Extras";
import { MealCard } from "./MealCard";
import "./week.css";
import { PlanActionBar } from "./TypedDish";
import { useDrafts, useMealPaintings } from "./typedDrafts";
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
  // Next renders the destination before window.location changes during client navigation.
  const week = useSearchParams().get("week");
  const firstWeek = mondayOf(week && isDate(week) ? week : localToday());
  return (
    <WeekStore key={firstWeek} firstWeek={firstWeek}>
      {children}
    </WeekStore>
  );
}

function WeekStore({ firstWeek, children }: { firstWeek: string; children: ReactNode }) {
  const store = usePlan(firstWeek);
  const refresh = () => {
    const week = store.latest.current?.week;
    if (week) void store.send("GET", `/api/plan?week=${week}`, undefined, "");
  };
  // Food added to the pantry beside the shopping list leaves the list.
  useRefreshWhenSaved("/api/pantry", refresh);
  useRefreshWhenSaved(TICKS_SENT, refresh);
  // Kept on this phone for a shop with no signal.
  const { plan } = store;
  const shopping = usePathname() === "/shopping";
  useEffect(() => {
    if (plan) saveList(plan, shopping, mondayOf(localToday()));
  }, [plan, shopping]);
  return <PlanContext.Provider value={{ store, firstWeek }}>{children}</PlanContext.Provider>;
}

export function usePlanStore() {
  const context = useContext(PlanContext);
  if (!context) throw new Error("usePlanStore needs a PlanStoreProvider");
  return context;
}

type WeekView = "index" | "meals" | "notes" | "preps" | "breakfasts" | "extras" | "replan" | "before";

export function PlanLoading() {
  const { store, firstWeek } = usePlanStore();
  return store.ready ? (
    <LoadFailed
      what="The plan"
      disabled={store.disabled}
      onRetry={() => void store.send("GET", `/api/plan?week=${firstWeek}`, undefined, "Loading…")}
    />
  ) : (
    <p className="quiet">Loading the plan…</p>
  );
}

export function WeekArrows({ plan, tabs }: { plan: PlanState; tabs?: boolean }) {
  const { store } = usePlanStore();
  const go = (offset: number) =>
    void store.send("GET", `/api/plan?week=${addDays(plan.week, offset)}`, undefined, "Loading…");
  const start = new Date(plan.week + "T00:00:00Z");
  const end = new Date(addDays(plan.week, 6) + "T00:00:00Z");
  const format = (date: Date, month: boolean) =>
    date.toLocaleDateString("en-US", {
      month: month ? "long" : undefined,
      day: "numeric",
      timeZone: "UTC",
    });
  return (
    <div className="day-tabs">
      <button
        type="button"
        className="counter-button"
        aria-label="Previous week"
        disabled={store.disabled}
        onClick={() => go(-7)}
      >
        <Icon name="prev" size={16} />
      </button>
      {tabs ? (
        <div className="tab-center">
          <Link href="/today">Today</Link>
          <span aria-current="page">This Week</span>
        </div>
      ) : (
        <h2 className="text-[20px]">
          {format(start, true)} – {format(end, start.getUTCMonth() !== end.getUTCMonth())}
        </h2>
      )}
      <button
        type="button"
        className="counter-button"
        aria-label="Next week"
        disabled={store.disabled}
        onClick={() => go(7)}
      >
        <Icon name="next" size={16} />
      </button>
    </div>
  );
}

function DayRow({
  day,
  selected,
  onToggle,
  onView,
  plan,
}: {
  day: PlanState["days"][number];
  selected: boolean;
  onToggle: () => void;
  onView: () => void;
  plan: PlanState;
}) {
  const { store } = usePlanStore();
  const drafts = useDrafts(plan);
  const typed = day.meals.filter((meal) => drafts.has(meal.id));
  const dinner = day.meals.find((meal) => meal.slot === "dinner");
  const lunch = day.meals.find((meal) => meal.slot === "lunch");
  const name = dayName(day.date);
  const past = plan.week < mondayOf(localToday());
  const dinnerTitle = (dinner && drafts.get(dinner.id)) ?? dinner?.title ?? "Needs a pick";
  const note = typed.length
    ? `${typed.map((meal) => SLOT_LABELS[meal.slot]).join(" and ")} not saved yet`
    : dinner?.locked
    ? "Dinner locked"
    : dinner?.status === "skipped"
      ? "Dinner skipped"
      : dinner?.status === "cooked"
        ? "Dinner cooked"
        : dinner?.preps.length
          ? `Uses ${dinner.preps.join(", ")}`
          : lunch?.title
            ? `${lunch.kind === "leftover" ? "Leftover " : ""}${lunch.title} for lunch`
            : "Lunch needs a pick";
  return (
    <li className="week-day">
      <button
        type="button"
        className="week-summary"
        aria-current={day.date === localToday() ? "date" : undefined}
        aria-expanded={selected}
        onClick={onToggle}
      >
        {past ? (
          <>
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">
                {name}
                <span className="sr-only">, {formatDate(day.date)}</span>
              </span>
              <span className="quiet block">{dinnerTitle}</span>
            </span>
            <span className="font-serif text-[20px]" aria-hidden="true">
              {Number(day.date.slice(-2))}
            </span>
          </>
        ) : (
          <>
            <span className="sr-only">
              {name}, {formatDate(day.date)}:{" "}
            </span>
            <span className="week-stamp" aria-hidden="true">
              <b>{name.slice(0, 3)}</b>
              {Number(day.date.slice(-2))}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-serif text-[20px] leading-[1.15] text-[var(--green)]">
                {dinnerTitle}
              </span>
              {!selected && <span className="quiet block truncate">{note}</span>}
            </span>
            <Icon name="down" size={16} className={selected ? "rotate-180" : ""} />
          </>
        )}
      </button>
      {selected && (
        <div className="pl-[55px] text-[13px] leading-[1.8]">
          {day.meals.map((meal) => (
            <p key={meal.id} data-slot={meal.slot}>
              <b className="text-[var(--pigment)]">{SLOT_LABELS[meal.slot]}</b> · {drafts.get(meal.id) ?? meal.title ?? "Needs a pick"}
              {drafts.has(meal.id) && <span className="block font-semibold text-amber-900">Not saved yet</span>}
              {meal.portion?.current && <span className="block text-[#395574]">{portionLabel(meal.portion.current)}</span>}
            </p>
          ))}
          <div className="tools">
            <button className="link" type="button" onClick={onView}>
              View meals &amp; notes
            </button>
            <AddExtra store={store} plan={plan} date={day.date} slot={null} label="Add an extra" />
          </div>
        </div>
      )}
    </li>
  );
}

export function PlanNotes({ plan }: { plan: PlanState }) {
  const { store } = usePlanStore();
  return (
    <>
      {plan.warnings.map((warning) => (
        <Notice key={warning}>{warning}</Notice>
      ))}
      {plan.note && <Notice>{plan.note}</Notice>}
      <ExtraNotes store={store} plan={plan} />
      {plan.aiMock && plan.days.some((day) => day.meals.some((meal) => meal.source === "ai")) && (
        <Notice tone="good" role="note">
          <b>AI</b> · No AI key is set, so meals marked AI are made-up examples.
        </Notice>
      )}
    </>
  );
}

function WeekRecord({ plan }: { plan: PlanState }) {
  const { store } = usePlanStore();
  const [view, setView] = useState<WeekView>("index");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [previous, setPrevious] = useState<WeekView>("index");
  const side = useLeafSide();
  const spread = useSpread();
  const leaf = useNotebook()?.[side].body;
  const savedScroll = useRef(0);
  const paintings = useMealPaintings(plan, plan.days.flatMap((day) => day.meals));
  const index = view === "index";
  const thisWeek = mondayOf(localToday());
  const past = plan.week < thisWeek;
  const full = view === "meals";
  const shopping = `/shopping?week=${plan.week}`;
  const planner = `/plan?week=${plan.week}`;
  const show = (next: WeekView) => {
    if (index) savedScroll.current = leaf?.scrollTop ?? 0;
    if (next === "replan") setPrevious(view);
    setView(next);
  };
  useLayoutEffect(() => {
    if (!leaf) return;
    if (view === "meals" && expanded) {
      leaf.querySelector(`[data-week-date="${expanded}"]`)?.scrollIntoView({ block: "start" });
    } else leaf.scrollTo({ top: view === "index" ? savedScroll.current : 0 });
  }, [view, leaf, expanded]);
  const bar = (
    <ActionBar>
      <button className="link" type="button" onClick={() => show("index")}>
        This Week
      </button>
      <Link className="link" href={planner}>
        Plan my week
      </Link>
    </ActionBar>
  );
  const tools = (
    <div className="tools">
      <button type="button" className="link" onClick={() => show("notes")}>
        Planning notes
      </button>
      <button type="button" className="link" onClick={() => show("breakfasts")}>
        My breakfasts
      </button>
      <button type="button" className="link" onClick={() => show("preps")}>
        This week&apos;s preps
      </button>
      <button type="button" className="link" onClick={() => show("extras")}>
        Extras for the week
      </button>
      <button type="button" className="link" onClick={() => show("replan")}>
        Re-plan unlocked
      </button>
    </div>
  );
  if (view === "breakfasts")
    return (
      <MyBreakfasts
        plan={plan}
        disabled={store.disabled}
        onChanged={() => void store.send("GET", `/api/plan?week=${plan.week}`, undefined, "")}
      >
        {bar}
      </MyBreakfasts>
    );
  if (view === "replan")
    return (
      <div className="flex flex-col gap-3">
        <PageHead kicker="This Week" title="Re-plan unlocked" dish={1} />
        <p>Locked meals stay as they are. Cooked, eaten and skipped meals stay too.</p>
        <ul className="rows">
          {plan.days.map((day) => (
            <li key={day.date} className="border-b border-[var(--rule)] py-2">
              <h2 className="text-lg">{dayName(day.date)}</h2>
              {day.meals.map((meal) => (
                <div key={meal.id} className="quiet flex justify-between gap-3">
                  <span>{meal.title ?? "Needs a pick"}</span>
                  <span className="shrink-0">
                    {meal.locked || meal.status !== "planned" || meal.leftoversEaten ? "Locked" : "Unlocked"}
                  </span>
                </div>
              ))}
            </li>
          ))}
        </ul>
        <ActionBar>
          <button className="link" type="button" onClick={() => show(previous)} disabled={store.disabled}>
            Cancel
          </button>
          <button
            type="button"
            className={buttonClass.primary}
            disabled={store.disabled}
            onClick={() =>
              void store.sendWithProgress(
                "POST",
                "/api/plan/replan",
                { week: plan.week, today: localToday() },
                "Planning again…",
                () => show(previous === "meals" ? "meals" : "index"),
              )
            }
          >
            Re-plan unlocked
          </button>
        </ActionBar>
      </div>
    );
  if (!index && !full)
    return (
      <div className="flex flex-col gap-3">
        <PageHead
          kicker="This Week"
          dish={1}
          title={
            {
              notes: "Planning notes",
              preps: "This week's preps",
              extras: "Extras for the week",
              before: "Before breakfasts",
            }[view]
          }
        />
        {view === "notes" && (
          <>
            <PlanNotes plan={plan} />
            {plan.days.flatMap((day) =>
              day.meals
                .filter((meal) => meal.state === "needs_pick")
                .map((meal) => (
                  <button
                    key={meal.id}
                    type="button"
                    className="row"
                    onClick={() => {
                      setExpanded(day.date);
                      show("meals");
                    }}
                  >
                    <span className="main">
                      Find a meal
                      <span className="quiet block">
                        {dayName(day.date)} · {SLOT_LABELS[meal.slot]}
                      </span>
                    </span>
                    <Icon name="next" />
                  </button>
                )),
            )}
            <WeekPreps store={store} plan={plan} />
            {tools}
          </>
        )}
        {view === "extras" && <WeekExtras store={store} plan={plan} />}
        {view === "preps" &&
          (plan.preps.length ? (
            <WeekPreps store={store} plan={plan} standalone />
          ) : (
            <Link className="link" href="/prep">
              Plan a batch prep
            </Link>
          ))}
        {view === "before" && (
          <>
            <Notice>
              This week was planned before breakfasts. Tap Re-plan unlocked to add them: meals you have locked, cooked, eaten
              or skipped stay as they are.
            </Notice>
            <button type="button" className="row" onClick={() => show("breakfasts")}>
              My breakfasts
            </button>
            <button type="button" className="row" onClick={() => show("replan")}>
              Re-plan unlocked
            </button>
          </>
        )}
        {bar}
      </div>
    );
  if (!plan.planned)
    return (
      <div className="flex flex-col gap-3">
        <PageHead kicker="This Week" title="Nothing planned yet" dish={1} />
        <WeekArrows plan={plan} />
        <p>Nothing planned for this week yet.</p>
        <PlanNotes plan={plan} />
        <Link className="row" href="/pantry">
          <span className="main">Fill your pantry</span>
          <Icon name="next" />
        </Link>
        <Link className="row" href={shopping}>
          <span className="main">Shopping for batch prep</span>
          <Icon name="next" />
        </Link>
        <ActionBar>
          <span />
          <Link href={planner} className={buttonClass.primary}>
            Plan my week <Icon name="arrow" />
          </Link>
        </ActionBar>
      </div>
    );
  return (
    <>
      {index ? (
        <>
          {past ? (
            <PageHead kicker="This Week" title="Previous week" dish={1} />
          ) : (
            <div className="week-scene">
              <SceneStrip />
            </div>
          )}
          {/* With two pages Today is already beside, so the arrows are headed by the week's dates. */}
          <WeekArrows plan={plan} tabs={!past && !spread} />
          {plan.noBreakfasts && (
            <button type="button" className="row" onClick={() => show("before")}>
              Before breakfasts
              <Icon name="next" />
            </button>
          )}
          <ul aria-label="Dinners this week" className="rows">
            {plan.days.map((day) => (
              <DayRow
                key={day.date}
                day={day}
                plan={plan}
                selected={expanded === day.date}
                onToggle={() => {
                  savedScroll.current = leaf?.scrollTop ?? 0;
                  setExpanded(expanded === day.date ? null : day.date);
                }}
                onView={() => show("meals")}
              />
            ))}
          </ul>
          {tools}
          {past && (
            <Link href={shopping} className="link">
              Shopping List
            </Link>
          )}
          <PlanNotes plan={plan} />
        </>
      ) : (
        <>
          <PageHead kicker="This Week" title="Meals & notes" dish={1} />
          <WeekArrows plan={plan} />
          <PlanNotes plan={plan} />
          {plan.days.map((day) => (
            <section key={day.date} data-week-date={day.date} className="flex flex-col">
              <div className="day-head">
                <h3>
                  {dayName(day.date)}, {formatDate(day.date).replace(/, \d{4}$/, "")}
                </h3>
              </div>
              <ul className="rows">
                {day.meals.map((meal) => (
                  <MealCard key={meal.id} store={store} plan={plan} meal={meal} painting={paintings.get(meal.id)} />
                ))}
              </ul>
              <DayExtras store={store} plan={plan} date={day.date} />
            </section>
          ))}
          <WeekExtras store={store} plan={plan} />
          {tools}
        </>
      )}
      {past && index ? (
        <PlanActionBar store={store} plan={plan}>
          <button
            type="button"
            className="link"
            disabled={store.disabled}
            onClick={() => void store.send("GET", `/api/plan?week=${thisWeek}`, undefined, "Loading…")}
          >
            This Week
          </button>
          <Link href={planner} className={buttonClass.primary}>
            Plan my week
          </Link>
        </PlanActionBar>
      ) : (
        <PlanActionBar store={store} plan={plan}>
          {full ? (
            <button className="link" type="button" onClick={() => show("index")}>
              This Week
            </button>
          ) : (
            <Link href={planner} className={buttonClass.primary}>
              Plan my week <Icon name="arrow" size={18} />
            </Link>
          )}
          <Link href={shopping} className="link">
            <Icon name="basket" size={21} />
            Shopping List
          </Link>
        </PlanActionBar>
      )}
    </>
  );
}

export function Week({ names }: { names: string[] }) {
  const { store } = usePlanStore();
  return (
    <section>
      <h1 className="sr-only">Your week</h1>
      <p className="sr-only">Cooking for {names.join(", ")}.</p>
      {store.plan ? (
        <>
          <h2 className="sr-only">Week of {formatDate(store.plan.week)}</h2>
          <WeekRecord plan={store.plan} key={store.plan.week} />
        </>
      ) : (
        <PlanLoading />
      )}
      <Status store={store} />
    </section>
  );
}
