"use client";

import { useState } from "react";
import { Dish } from "@/components/Painting";
import { Icon } from "@/components/shell/Icons";
import { buttonClass, Notice, Toggle } from "@/components/ui";
import { UsdaNote } from "@/components/nutrition/UsdaNote";
import { describePer100g as describeNutrients } from "@/lib/nutrition/macros";
import { formatAmount, formatWeight } from "@/lib/pantry/amounts";
import { PLAN_LIMITS, RATING_LABELS, RATINGS, SLOT_LABELS, type MealView, type PlanState } from "@/lib/plan/types";
import { dayName, weekday } from "@/lib/plan/week";
import { MorningPicker } from "./Breakfasts";
import { CookPanel } from "./CookPanel";
import { MealExtras } from "./Extras";
import type { PlanStore } from "./Week";
import { WhoAte } from "./WhoAte";

function amount(item: MealView["ingredients"][number], units: PlanState["units"]) {
  if (item.qty !== null && item.unit !== null) return formatAmount(item.qty, item.unit, units);
  return item.grams ? formatWeight(item.grams, units) : null;
}

const servings = (count: number) => `${count} ${count === 1 ? "serving" : "servings"}`;

/** How a cooked meal went, in one tap. Tapping the answer again takes it back. */
function HowWasIt({ store, meal }: { store: PlanStore; meal: MealView }) {
  return (
    <fieldset className="mt-2 flex flex-col">
      <legend className="section-head !mt-2">How was it?</legend>
      <div>
        {RATINGS.map((rating) => (
          <button
            key={rating}
            type="button"
            className="row"
            aria-pressed={meal.rating === rating}
            disabled={store.disabled}
            onClick={() =>
              void store.send("PATCH", `/api/plan/meals/${meal.id}`, { rating: meal.rating === rating ? null : rating }, "Saving…")
            }
          >
            <span className="check-box" data-checked={meal.rating === rating} aria-hidden="true">
              {meal.rating === rating && <Icon name="check" size={14} />}
            </span>
            {RATING_LABELS[rating]}
          </button>
        ))}
      </div>
      {meal.rating === "never" && <p className="text-sm text-stone-600">This won&apos;t be planned for you again.</p>}
    </fieldset>
  );
}

function Details({
  store,
  plan,
  meal,
  showAiNote,
}: {
  store: PlanStore;
  plan: PlanState;
  meal: MealView;
  showAiNote?: boolean;
}) {
  const url = `/api/plan/meals/${meal.id}`;
  const change = (patch: object, working = "Saving…") => void store.send("PATCH", url, patch, working);
  const leftover = meal.kind === "leftover";
  const open = meal.status === "planned";
  const [cooking, setCooking] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [diners, setDiners] = useState(false);
  // Leftovers were counted when their dinner was cooked, so they are only eaten.
  const canCook = !leftover && meal.state === "ready";
  const canEat = leftover && meal.state === "ready";
  const { macros } = meal;
  const uncounted = macros ? [...macros.unmatched, ...macros.unknownGrams] : [];
  const link = "link";

  return (
    <div className="more meal-detail">
      {showAiNote && meal.source === "ai" && plan.aiMock && (
        <Notice tone="good" role="note">
          <b>AI</b> · No AI key is set, so meals marked AI are made-up examples.
        </Notice>
      )}

      {meal.status === "cooked" && (
        <div className="tools">
          <button type="button" className={link} disabled={store.disabled} onClick={() => void store.send("DELETE", `${url}/cook`, undefined, "Putting it back…")}>
            Undo cooking
          </button>
        </div>
      )}
      {meal.status === "eaten" && (
        <div className="tools">
          <button type="button" className={link} disabled={store.disabled} onClick={() => void store.send("DELETE", `${url}/eat`, undefined, "Saving…")}>
            Not eaten after all
          </button>
        </div>
      )}
      {meal.status === "skipped" && (
        <div className="tools">
          <button type="button" className={link} disabled={store.disabled} onClick={() => change({ status: "planned" })}>
            Not skipped
          </button>
        </div>
      )}
      {(meal.status === "cooked" || meal.status === "eaten") && <WhoAte store={store} plan={plan} meal={meal} />}

      {open && cooking && canCook && (
        <CookPanel store={store} url={`${url}/cook`} confirm="Confirm cooked" onClose={() => setCooking(false)} />
      )}
      {open && !(cooking && canCook) && (
        <>
          <div className="tools">
            {canCook && (
              <button type="button" className={link} disabled={store.disabled} onClick={() => setCooking(true)}>
                Cooked
              </button>
            )}
            {canEat && (
              <button
                type="button"
                className={link}
                disabled={store.disabled}
                onClick={() => void store.send("POST", `${url}/eat`, undefined, "Saving…")}
              >
                Ate it
              </button>
            )}
            <button
              type="button"
              className={link}
              disabled={store.disabled || meal.leftoversEaten}
              onClick={() =>
                // Skipping Sunday's dinner finds next Monday a lunch, which can take the AI.
                change(
                  { status: "skipped" },
                  meal.slot === "dinner" && weekday(meal.date) === 6 ? "Updating next week's lunch…" : "Saving…",
                )
              }
            >
              Skipped
            </button>
            {!leftover && meal.state === "ready" && (
              <button
                type="button"
                className={link}
                disabled={store.disabled || meal.locked || meal.leftoversEaten}
                onClick={() => void store.send("POST", `${url}/swap`, undefined, "Finding another meal…")}
              >
                Swap
              </button>
            )}
            <button
              type="button"
              className={link}
              disabled={store.disabled || (meal.locked && !leftover) || meal.leftoversEaten}
              onClick={() => void store.send("POST", `${url}/new`, undefined, "Writing a new idea…")}
            >
              Something new
            </button>
          </div>
          <div className="tools">
            <button type="button" className={link} aria-expanded={diners} onClick={() => setDiners(!diners)}>
              Who&apos;s eating
            </button>
            <button type="button" className={link} disabled={store.disabled} onClick={() => change({ locked: !meal.locked })}>
              {meal.locked ? "Unlock" : "Lock"}
            </button>
            {meal.slot === "breakfast" && (
              <button type="button" className={link} disabled={store.disabled || meal.locked} onClick={() => setChoosing(!choosing)}>
                Choose a breakfast
              </button>
            )}
            {meal.slot === "lunch" && (
              <button
                type="button"
                className={link}
                disabled={store.disabled}
                onClick={() => change({ kind: leftover ? "idea" : "leftover" }, "Updating lunch…")}
              >
                {leftover ? "Give it its own meal" : "Use leftovers"}
              </button>
            )}
          </div>
          {diners && (
            <fieldset className="flex flex-col gap-1">
              <legend className="section-head !mt-2">Who&apos;s eating</legend>
              <div className="flex flex-wrap gap-2 py-2">
                {plan.people.map((person) => {
                  const eating = meal.eaters.includes(person.id);
                  return (
                    <Toggle
                      key={person.id}
                      pressed={eating}
                      disabled={store.disabled}
                      onClick={() =>
                        change({
                          attendees: eating ? meal.eaters.filter((id) => id !== person.id) : [...meal.eaters, person.id],
                        })
                      }
                    >
                      {person.name}
                    </Toggle>
                  );
                })}
              </div>
              <div className="row">
                <span className="main">Guests</span>
                <span className="counter">
                  <button
                    type="button"
                    aria-label="Fewer guests"
                    disabled={store.disabled || meal.guests === 0}
                    onClick={() => change({ guests: meal.guests - 1 })}
                  >
                    −
                  </button>
                  <span data-testid="guests" aria-live="polite">
                    {meal.guests}
                  </span>
                  <button
                    type="button"
                    aria-label="More guests"
                    disabled={store.disabled || meal.guests >= PLAN_LIMITS.guests}
                    onClick={() => change({ guests: meal.guests + 1 })}
                  >
                    +
                  </button>
                </span>
              </div>
            </fieldset>
          )}
          {choosing && meal.slot === "breakfast" && (
            <MorningPicker meal={meal} planStore={store} onClose={() => setChoosing(false)} />
          )}
          {leftover && <p className="quiet">To change the food, swap the dinner it comes from.</p>}
          {meal.leftoversEaten && <p className="quiet">Its leftovers have been eaten, so this meal stays.</p>}
        </>
      )}

      {meal.ingredients.length > 0 && (
        <>
          <h4>{leftover ? `Leftovers: ${servings(meal.servings)}` : `For ${servings(meal.servings)}`}</h4>
          <ul aria-label="Ingredients" className="rows">
            {meal.ingredients.map((item, index) => (
              <li key={index} className="row">
                <span className="main first-letter:uppercase">{item.name}</span>
                <span className="qty">{amount(item, plan.units)}</span>
              </li>
            ))}
          </ul>
        </>
      )}

      {macros && (
        <div className="mt-2 flex flex-col">
          <div className="flex items-center">
            <h4 className="!m-0 text-[14px] font-bold">Per serving</h4>
            {macros.totals.kcal !== null && <UsdaNote />}
          </div>
          <p className="macros">{macros.totals.kcal === null ? "No nutrition values yet." : describeNutrients(macros.totals)}</p>
          {(uncounted.length > 0 || macros.incomplete.length > 0) && (
            <Notice tone="warning" role="note">
              {uncounted.length > 0 && <>Not counted: {uncounted.join(", ")}.</>}
              {uncounted.length > 0 && macros.incomplete.length > 0 && <br />}
              {macros.incomplete.length > 0 && <>Too low for {macros.incomplete.join(", ")}: some foods lack a value.</>}
            </Notice>
          )}
        </div>
      )}
      <div className="tools">
        {meal.sourceUrl && meal.kind === "idea" && (
          <a href={meal.sourceUrl} target="_blank" rel="noopener noreferrer" className={link}>
            {meal.sourceType === "youtube" ? "Watch the video" : "Open the recipe"}
          </a>
        )}
        {meal.needsLookup && (
          <button
            type="button"
            className={link}
            disabled={store.disabled}
            onClick={() => void store.send("POST", `${url}/nutrition`, undefined, "Looking up foods…")}
          >
            Look up nutrition
          </button>
        )}
      </div>
      {meal.kind === "idea" && meal.summary && <p className="method">{meal.summary}</p>}
    </div>
  );
}

/** One meal: a row with its painting, opening to what it needs and what can be done with it. */
export function MealCard({
  store,
  plan,
  meal,
  showAiNote,
}: {
  store: PlanStore;
  plan: PlanState;
  meal: MealView;
  showAiNote?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const eating = meal.eaters.length + meal.guests;
  const facts = meal.state === "needs_pick" ? [] : [
    meal.kind === "leftover" && meal.leftoverFrom && `Leftovers from ${dayName(meal.leftoverFrom)}`,
    meal.kind === "idea" && meal.status !== "skipped" && meal.servings > eating && "Makes leftovers",
    servings(meal.servings),
    meal.source === "library" && "Your library",
    meal.source === "prep" && "From your prep",
    meal.status === "cooked" && "Cooked",
    meal.status === "cooked" && meal.rating && RATING_LABELS[meal.rating],
    meal.status === "eaten" && "Eaten",
    meal.status === "skipped" && "Skipped",
    meal.locked && "Locked",
  ].filter(Boolean);

  return (
    <li aria-label={`${dayName(meal.date)} ${meal.slot}`} data-slot={meal.slot} className="meal-row min-w-0 [overflow-wrap:anywhere]">
      <button type="button" className="meal-head" aria-expanded={open} disabled={store.disabled} onClick={() => setOpen(!open)}>
        <span className="plate">
          <Dish kind={meal.slot} size={92} />
        </span>
        <span className="meal-copy">
          <span className="slot-label">{SLOT_LABELS[meal.slot]}</span>
          {meal.state === "ready" ? (
            <>
              <span className="meal-title" data-testid="meal-title">
                {meal.title}
              </span>
              {meal.kind === "idea" && meal.keyIngredients.length > 0 && (
                <span className="meal-sub">{meal.keyIngredients.join(", ")}</span>
              )}
            </>
          ) : (
            <>
              <span className="meal-title">Needs a pick</span>
              <span className="meal-sub text-amber-900">{meal.problem}</span>
            </>
          )}
          {meal.preps.length > 0 && <span className="meal-sub text-emerald-800">Uses prep: {meal.preps.join(", ")}</span>}
          <span className="meal-sub">
            {facts.join(" · ")}
            {meal.source === "ai" && (
              <span className="ml-2 rounded border border-violet-300 bg-violet-50 px-1.5 font-medium text-violet-900">AI</span>
            )}
          </span>
          {meal.checkLabels && <span className="meal-sub font-semibold text-red-700">Always check labels</span>}
        </span>
        <Icon name="down" size={16} className="chev" />
      </button>
      {/* Asked on the card until answered; after that it is under the card's details, to change. */}
      {meal.status === "cooked" && (open || !meal.rating) && <HowWasIt store={store} meal={meal} />}
      {open && <Details store={store} plan={plan} meal={meal} showAiNote={showAiNote} />}
      {open && meal.state === "needs_pick" && (
        <div className="pb-3">
          <button
            type="button"
            className={buttonClass.primary}
            disabled={store.disabled || meal.locked}
            onClick={() => void store.send("POST", `${url(meal)}/swap`, undefined, "Finding another meal…")}
          >
            Find a meal
          </button>
        </div>
      )}
      <MealExtras store={store} plan={plan} meal={meal} open={open} />
    </li>
  );
}

const url = (meal: MealView) => `/api/plan/meals/${meal.id}`;
