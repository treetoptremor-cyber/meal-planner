"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Dish, SceneStrip } from "@/components/Painting";
import { useBasicsQuestion } from "@/components/pantry/Basics";
import { Intake } from "@/components/pantry/Intake";
import { usePantry } from "@/components/pantry/usePantry";
import { ActionBar } from "@/components/shell/ActionBar";
import { useNotebook } from "@/components/shell/context";
import { Icon } from "@/components/shell/Icons";
import { Status } from "@/components/Status";
import { buttonClass, LoadFailed, PageHead, Sheet } from "@/components/ui";
import { useServerState } from "@/components/useServerState";
import { COURSE_LABELS, type LibraryState } from "@/lib/library/types";
import { formatDate, localToday } from "@/lib/pantry/amounts";
import type { PantryState } from "@/lib/pantry/types";
import type { PlanState } from "@/lib/plan/types";
import { dayName } from "@/lib/plan/week";
import { MyBreakfasts } from "./Breakfasts";
import { AddExtra, DayExtras, WeekExtras } from "./Extras";
import { MealCard } from "./MealCard";
import { PrepPicker, usePrepPicker } from "./PrepPicker";
import { PlanLoading, PlanNotes, usePlanStore, WeekArrows } from "./Week";
import { PlanActionBar } from "./TypedDish";
import { useMealPaintings } from "./typedDrafts";
import { WeekPreps } from "./WeekPreps";

function Classification() {
  const store = useServerState<LibraryState | null>(null, "/api/library");
  const [open, setOpen] = useState(false);
  const [reviewed, setReviewed] = useState("");
  const cards = store.value?.cards.filter((card) => card.check) ?? [];
  const card = cards[0];
  if (!store.value && store.ready)
    return (
      <LoadFailed
        what="Recipes"
        disabled={store.disabled}
        onRetry={() => void store.send("GET", "/api/library", undefined, "Loading recipes…")}
      />
    );
  // Sorting changes the shared library, so only the owner is asked.
  if (!store.value?.canEdit || !card || !card.check)
    return (
      reviewed && (
        <div className="row">
          <span>
            Recipe reviewed<span className="quiet block">{reviewed}</span>
          </span>
        </div>
      )
    );
  return (
    <>
      <button type="button" className="row" onClick={() => setOpen(true)}>
        <span className="main">
          <span className="block font-serif text-[20px] text-amber-900">Check these</span>
          <span className="quiet">
            {card.title} · {cards.length} {cards.length === 1 ? "recipe" : "recipes"} to classify
          </span>
        </span>
        <Icon name="next" />
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} kicker="Check these" title={card.title}>
        <p>{card.summary} Where does this recipe belong?</p>
        {(["keywords", "ai"] as const).map((use) => {
          const answer = card.check![use];
          if (!answer.course && !answer.mealTypes.length) return null;
          const label = [answer.course && COURSE_LABELS[answer.course], ...answer.mealTypes].filter(Boolean).join(" · ");
          return (
            <button
              type="button"
              key={use}
              className="row"
              disabled={store.disabled}
              onClick={() =>
                void store.send("POST", `/api/library/${card.id}/check`, { use }, "Saving…", () => {
                  setReviewed(`${card.title} · ${label}`);
                  setOpen(false);
                })
              }
            >
              <span className="main">
                {label}
                <span className="quiet block">{use === "ai" ? "AI" : "Keywords"}</span>
              </span>
              <Icon name="next" />
            </button>
          );
        })}
        <div className="tools">
          <Link className="link" href="/library">
            Edit in library
          </Link>
          <button type="button" className="link" onClick={() => setOpen(false)}>
            Decide later
          </button>
        </div>
        <Status store={store} inline />
      </Sheet>
    </>
  );
}

function ReviewDay({ plan }: { plan: PlanState }) {
  const { store } = usePlanStore();
  const [index, setIndex] = useState(() =>
    Math.max(
      0,
      plan.days.findIndex((day) => day.date === localToday()),
    ),
  );
  const [extras, setExtras] = useState(false);
  const day = plan.days[index];
  const paintings = useMealPaintings(plan, day.meals);
  const router = useRouter();
  return (
    <>
      <h1 className="sr-only">Review meals</h1>
      <div className="week-scene">
        <SceneStrip />
      </div>
      <div className="day-tabs border-t border-[var(--rule)]">
        <button
          type="button"
          className="counter-button"
          aria-label="Previous day"
          disabled={!index}
          onClick={() => setIndex(index - 1)}
        >
          <Icon name="prev" />
        </button>
        <h2 className="text-[20px]">
          {dayName(day.date)}, <i>{formatDate(day.date).split(",")[0]}</i>
        </h2>
        <button
          type="button"
          className="counter-button"
          aria-label="Next day"
          disabled={index === plan.days.length - 1}
          onClick={() => setIndex(index + 1)}
        >
          <Icon name="next" />
        </button>
      </div>
      <Classification />
      <ul className="rows">
        {day.meals.map((meal) => (
          <MealCard key={meal.id} meal={meal} plan={plan} store={store} painting={paintings.get(meal.id)} review />
        ))}
      </ul>
      <div className="flex justify-between border-t border-[var(--rule)]">
        <AddExtra store={store} plan={plan} date={day.date} slot={null} label="Add an extra" />
        <button className="link" type="button" aria-expanded={extras} onClick={() => setExtras(!extras)}>
          For the week
        </button>
      </div>
      {plan.extras.some((extra) => extra.date === day.date && !extra.slot) && (
        <DayExtras store={store} plan={plan} date={day.date} />
      )}
      {extras && <WeekExtras store={store} plan={plan} />}
      <PlanNotes plan={plan} />
      <WeekArrows plan={plan} />
      <PlanActionBar store={store} plan={plan} saveLabel="Save my week" onSaved={() => router.push(`/shopping?week=${plan.week}`)}>
        <Link href={`/?week=${plan.week}`} className="link">
          Back
        </Link>
        <Link className={buttonClass.primary} href={`/shopping?week=${plan.week}`}>
          Save my week <Icon name="arrow" />
        </Link>
      </PlanActionBar>
    </>
  );
}

const planningMessage = "Planning your meals…";

function PlanningProgress() {
  const { store } = usePlanStore();
  if (store.failure)
    return (
      <>
        <PageHead title="Something went wrong" kicker="Review meals" dish={4} />
        <p>Check your connection and try again.</p>
        <ActionBar>
          <button type="button" className="link" onClick={() => store.setFailure(null)}>
            Back
          </button>
        </ActionBar>
        <Status store={store} notice />
      </>
    );
  return (
    <>
      <PageHead title={planningMessage} kicker="Review meals" dish={4} />
      <Status store={store} inline />
      <ActionBar>
        <span className="quiet">Making the plan…</span>
        <button type="button" className={buttonClass.primary} disabled>
          Save my week
        </button>
      </ActionBar>
    </>
  );
}

export function ReviewPage() {
  const { store } = usePlanStore();
  const plan = store.plan;
  if (!plan) return <PlanLoading />;
  if (!plan.planned && (store.busy === planningMessage || store.failure)) return <PlanningProgress />;
  return (
    <>
      {plan.planned ? (
        <ReviewDay key={plan.week} plan={plan} />
      ) : (
        <>
          <PageHead title="Review meals" kicker="Plan my week" dish={4} />
          <Dish n={1} size={170} className="mx-auto my-4" />
          <p>Tap Plan my meals to begin.</p>
          <p className="quiet">Nothing planned for this week yet.</p>
          <WeekArrows plan={plan} />
        </>
      )}
      {plan.planned && <Status store={store} />}
    </>
  );
}

function PlanForm({ plan, pantry, spread, note }: { plan: PlanState; pantry: PantryState; spread: boolean; note: ReactNode }) {
  const { store } = usePlanStore();
  const food = usePantry(pantry);
  const picker = usePrepPicker(plan.week);
  const [reviewing, setReviewing] = useState(false);
  const [view, setView] = useState<"new" | "preps" | "details" | "breakfasts" | "waiting">(spread ? "preps" : "new");
  const back = `/?week=${plan.week}`;
  const disabled = store.disabled || food.disabled || picker.store.disabled;
  const planNow = () =>
    void store.sendWithProgress(
      "POST",
      "/api/plan",
      {
        week: plan.week,
        preps: picker.selection(),
        today: localToday(),
      },
      planningMessage,
    );
  const planning = store.busy === planningMessage || !!store.failure;
  if (planning && !spread && view !== "new") return <PlanningProgress />;
  if (view === "breakfasts")
    return (
      <MyBreakfasts plan={plan} disabled={store.disabled} onChanged={() => {}}>
        <ActionBar>
          <button className="link" type="button" onClick={() => setView("new")}>
            Plan my week
          </button>
        </ActionBar>
      </MyBreakfasts>
    );
  if (view === "waiting")
    return (
      <>
        <PageHead title="Review meals" kicker="Plan my week" dish={4} />
        <Dish n={1} size={170} className="mx-auto my-4" />
        <p>Tap Plan my meals to begin.</p>
        <ActionBar>
          <button type="button" className="link" onClick={() => setView("preps")}>
            Back
          </button>
          <button type="button" className={buttonClass.primary} disabled={disabled} onClick={planNow}>
            Plan my meals
          </button>
        </ActionBar>
      </>
    );
  const details = view === "details";
  if (view !== "new")
    return (
      <>
        {details ? (
          <PageHead kicker="Plan my week" title="Prep details" dish={3} />
        ) : (
          <div className="week-scene">
            <SceneStrip />
          </div>
        )}
        {!details && note}
        <PrepPicker picker={picker} details={details} onDetails={() => setView("details")} />
        {!details && (
          <div className="tools">
            <button type="button" className="link" onClick={() => setView("new")}>
              Anything new?
            </button>
            {!spread && (
              <button type="button" className="link" onClick={() => setView("waiting")}>
                Review meals
              </button>
            )}
          </div>
        )}
        <ActionBar>
          {details ? (
            <button type="button" className={buttonClass.primary} onClick={() => setView("preps")}>
              Done
            </button>
          ) : (
            <>
              <button type="button" className={buttonClass.primary} disabled={disabled} onClick={planNow}>
                Plan my meals <Icon name="arrow" />
              </button>
              <Link className="link" href={back}>
                Cancel
              </Link>
            </>
          )}
        </ActionBar>
      </>
    );
  return (
    <>
      {planning && !spread && <PlanningProgress />}
      <div className={planning && !spread ? "hidden" : "flex flex-col gap-3"}>
        {!reviewing && (
          <>
            <PageHead kicker="Plan my week" title="Anything new?" dish={3} />
            <p>Add food you&apos;ve bought since last time, or go straight to the plan.</p>
            {note}
          </>
        )}
        <Intake store={food} initialMode="type" onReviewing={setReviewing} planAction={{ run: planNow, disabled }} />
        {!reviewing && (!planning || spread) && (
          <>
            <div>
              <button type="button" className="row" onClick={() => setView("preps")}>
                <span className="main">
                  This week&apos;s preps<span className="quiet block">Choose your batch preps</span>
                </span>
                <Icon name="next" />
              </button>
              <button type="button" className="row" onClick={() => setView("breakfasts")}>
                <span className="main">My breakfasts</span>
                <Icon name="next" />
              </button>
            </div>
            {!spread && <WeekArrows plan={plan} />}
            <ActionBar>
              <Link className="link" href={back}>
                Cancel
              </Link>
              <button type="button" className={buttonClass.primary} disabled={disabled} onClick={planNow}>
                Make the plan
              </button>
            </ActionBar>
          </>
        )}
        <Status store={food} />
      </div>
    </>
  );
}

export function PlanStep({ pantry }: { pantry: PantryState }) {
  const { store } = usePlanStore();
  const spread = Boolean(useNotebook()?.spread);
  const plan = store.plan;
  // Held here, above the form, whose steps come and go, so it is asked once however they are
  // walked. On two pages the form opens at the preps, so it isn't tied to "Anything new?" alone.
  const basics = useBasicsQuestion(store.busy === planningMessage || !!store.failure);
  if (!plan) return <PlanLoading />;
  return (
    <>
      <h1 className="sr-only">Plan my week</h1>
      {!plan.planned ? (
        <>
          <PlanForm key={plan.week} pantry={pantry} plan={plan} spread={spread} note={basics.note} />
          {basics.sheet}
        </>
      ) : spread ? (
        <>
          <PageHead kicker="Plan my week" title="Choose your batch preps" dish={3} />
          <WeekPreps store={store} plan={plan} />
          <Link className="link" href="/prep">
            Edit preps
          </Link>
        </>
      ) : (
        <ReviewDay key={plan.week} plan={plan} />
      )}
      {plan.planned && !spread && <Status store={store} />}
    </>
  );
}
