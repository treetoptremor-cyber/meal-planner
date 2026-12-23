"use client";

import { useState } from "react";
import type { DishNumber } from "@/art";
import { Dish } from "@/components/Painting";
import { Icon } from "@/components/shell/Icons";
import { Status } from "@/components/Status";
import { buttonClass, Notice, Sheet, Toggle } from "@/components/ui";
import { UsdaNote } from "@/components/nutrition/UsdaNote";
import { paintingPair } from "@/lib/art";
import { describePer100g as describeNutrients } from "@/lib/nutrition/macros";
import { formatAmount, formatWeight } from "@/lib/pantry/amounts";
import { PLAN_LIMITS, RATING_LABELS, RATINGS, SLOT_LABELS, type MealView, type PlanState } from "@/lib/plan/types";
import { dayName, weekday } from "@/lib/plan/week";
import { portionLabel } from "@/lib/plan/portion";
import { SwapPicker } from "./SwapPicker";
import { PortionForm } from "./PortionForm";
import { MorningPicker } from "./Breakfasts";
import { CookPanel } from "./CookPanel";
import { AddExtra, MealExtras } from "./Extras";
import { DraftDetails, TypedDishForm, TypedDishSheet } from "./TypedDish";
import { canType, useDrafts } from "./typedDrafts";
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
    <fieldset className="flex flex-col">
      <legend className="sr-only">Your rating</legend>
      <div>
        {RATINGS.map((rating) => (
          <button
            key={rating}
            type="button"
            className="row"
            aria-pressed={meal.rating === rating}
            disabled={store.disabled}
            onClick={() =>
              void store.send(
                "PATCH",
                `/api/plan/meals/${meal.id}`,
                { rating: meal.rating === rating ? null : rating },
                "Saving…",
              )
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
  review,
}: {
  store: PlanStore;
  plan: PlanState;
  meal: MealView;
  showAiNote?: boolean;
  review?: boolean;
}) {
  const url = `/api/plan/meals/${meal.id}`;
  const change = (patch: object, working = "Saving…") => void store.send("PATCH", url, patch, working);
  const leftover = meal.kind === "leftover";
  const open = meal.status === "planned";
  const [panel, setPanel] = useState<"swap" | "typed" | "typedDinner" | "dinnerIdea" | "portion" | "cook" | "rating" | "ate" | "diners" | "breakfast" | "idea" | "own" | "notes" | null>(
    null,
  );
  const [swapping, setSwapping] = useState(false);
  const close = () => setPanel(null);
  // Last week's Sunday dinner isn't on this plan, so a dish can't be typed in for it from here.
  const dinner = plan.days.find((day) => day.date === meal.leftoverFrom)?.meals.find((item) => item.slot === "dinner");
  // Leftovers were counted when their dinner was cooked, so they are only eaten.
  const canCook = !leftover && meal.state === "ready";
  const canEat = leftover && meal.state === "ready";
  const { macros } = meal;
  const uncounted = macros ? [...macros.unmatched, ...macros.unknownGrams] : [];
  const link = "link";
  const portionControl = (
    <button type="button" className={link} disabled={store.disabled} aria-haspopup="dialog" onClick={() => setPanel("portion")}>
      Portion size
    </button>
  );

  return (
    <div className="more meal-detail">
      {meal.breaks.length > 0 && (
        <Notice tone="bad" role="note">
          Not safe for {meal.breaks.join("; ")}. You chose to plan it anyway.
        </Notice>
      )}
      {meal.checkLabels && <Notice tone="bad" role="note">Always check labels</Notice>}
      {showAiNote && meal.source === "ai" && plan.aiMock && (
        <Notice tone="good" role="note">
          <b>AI</b> · No AI key is set, so meals marked AI are made-up examples.
        </Notice>
      )}

      {meal.status === "cooked" && (
        <div className="tools">
          <button
            type="button"
            className={link}
            disabled={store.disabled}
            onClick={() => void store.send("DELETE", `${url}/cook`, undefined, "Putting it back…")}
          >
            Undo cooking
          </button>
          <button type="button" className={link} onClick={() => setPanel("rating")}>
            How was it?
          </button>
          <button type="button" className={link} onClick={() => setPanel("ate")}>
            Who ate
          </button>
        </div>
      )}
      {meal.status === "eaten" && (
        <div className="tools">
          <button
            type="button"
            className={link}
            disabled={store.disabled}
            onClick={() => void store.send("DELETE", `${url}/eat`, undefined, "Saving…")}
          >
            Not eaten after all
          </button>
          <button type="button" className={link} onClick={() => setPanel("ate")}>
            Who ate
          </button>
        </div>
      )}
      {(meal.status === "eaten" || meal.status === "cooked") && (
        <div className="tools">
          {portionControl}
          {meal.portion?.canUndo && (
            <button type="button" className={link} disabled={store.disabled}
              onClick={() => void store.send("PATCH", `${url}/portion`, { action: "undo" }, "Undoing portion…")}>
              Undo portion
            </button>
          )}
        </div>
      )}
      {meal.status === "skipped" && (
        <div className="tools">
          <button type="button" className={link} disabled={store.disabled} onClick={() => change({ status: "planned" })}>
            Not skipped
          </button>
        </div>
      )}
      {open && (
        <>
          <div className="tools">
            {canCook && (
              <button type="button" className={link} disabled={store.disabled} onClick={() => setPanel("cook")}>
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
            {meal.state === "ready" && (
              <button
                type="button"
                className={link}
                disabled={store.disabled || meal.locked || meal.leftoversEaten}
                aria-haspopup="dialog"
                onClick={() => setPanel("swap")}
              >
                {leftover ? "Change the dinner" : "Swap"}
              </button>
            )}
            <button
              type="button"
              className={link}
              disabled={store.disabled || (meal.locked && !leftover) || meal.leftoversEaten}
              onClick={() => setPanel("idea")}
            >
              Something new
            </button>
          </div>
          <div className="tools">
            {portionControl}
            <button type="button" className={link} aria-haspopup="dialog" onClick={() => setPanel("diners")}>
              Who&apos;s eating
            </button>
            <button
              type="button"
              className={link}
              disabled={store.disabled}
              onClick={() => change({ locked: !meal.locked })}
            >
              {meal.locked ? "Unlock" : "Lock"}
            </button>
            <AddExtra store={store} plan={plan} date={meal.date} slot={meal.slot} label="Add an extra" />
            {meal.slot === "breakfast" && (
              <button
                type="button"
                className={link}
                disabled={store.disabled || meal.locked}
                onClick={() => setPanel("breakfast")}
              >
                Choose a breakfast
              </button>
            )}
            {meal.slot === "lunch" && (
              <button
                type="button"
                className={link}
                disabled={store.disabled}
                onClick={() => (leftover ? setPanel("own") : change({ kind: "leftover" }, "Updating lunch…"))}
              >
                {leftover ? "Give it its own meal" : "Use leftovers"}
              </button>
            )}
          </div>
          {leftover && <p className="quiet">To change the food, swap the dinner it comes from.</p>}
          {meal.leftoversEaten && <p className="quiet">Its leftovers have been eaten, so this meal stays.</p>}
        </>
      )}

      {panel && (
        <Sheet
          open
          focusKey={panel}
          kicker={
            (panel === "swap" || panel === "typedDinner") && meal.leftoverFrom ? `${dayName(meal.leftoverFrom)} dinner` :
            panel === "portion" || panel === "swap" || panel === "typed" ? `${dayName(meal.date)} ${meal.slot}` :
            panel === "notes"
              ? SLOT_LABELS[meal.slot]
              : panel === "own"
                ? `${dayName(meal.date)} lunch`
                : panel === "breakfast"
                  ? "My breakfasts"
                  : panel === "idea"
                    ? "Choose a meal"
                    : (meal.title ?? undefined)
          }
          title={
            {
              dinnerIdea: "Something new",
              swap: "Swap",
              typed: "Type your own dish",
              typedDinner: "Type your own dish",
              portion: "Portion size",
              notes: meal.title ?? "Recipe notes",
              cook: "Take from the pantry",
              rating: "How was it?",
              ate: "Who ate",
              diners: "Who's eating",
              breakfast: "Choose a breakfast",
              idea: "Something new",
              own: "Give it its own meal",
            }[panel]
          }
          onClose={() => { if (!swapping) close(); }}
        >
          {panel === "swap" && <SwapPicker store={store} meal={meal} close={close} onSaving={setSwapping} somethingNew={() => setPanel(leftover ? "dinnerIdea" : "idea")}
            typeOwn={leftover ? dinner && canType(dinner) && (() => setPanel("typedDinner")) : () => setPanel("typed")} />}
          {panel === "typed" && <TypedDishForm plan={plan} meal={meal} close={close} />}
          {panel === "typedDinner" && dinner && <TypedDishForm plan={plan} meal={dinner} close={close} />}
          {panel === "portion" && <PortionForm meal={meal} store={store} onClose={close} />}
          {panel === "notes" && (
            <div className="flex flex-col gap-2 text-sm">
              {macros && <b>{describeNutrients(macros.totals)} per serving</b>}
              {meal.summary && <p>{meal.summary}</p>}
              {meal.preps.length > 0 && <p className="quiet">Uses prep: {meal.preps.join(", ")}</p>}
              {uncounted.length > 0 && <Notice>Not counted: {uncounted.join(", ")}.</Notice>}
            </div>
          )}
          {panel === "cook" && <CookPanel store={store} url={`${url}/cook`} confirm="Confirm cooked" onClose={close} />}
          {panel === "ate" && <WhoAte store={store} plan={plan} meal={meal} />}
          {panel === "rating" && <HowWasIt store={store} meal={meal} />}
          {panel === "breakfast" && <MorningPicker meal={meal} planStore={store} onClose={close} />}
          {panel === "own" && (
            <>
              <button
                className="row"
                type="button"
                disabled={store.disabled}
                onClick={() => void store.send("PATCH", url, { kind: "idea" }, "Updating lunch…", close)}
              >
                <span className="main">
                  Choose for me<span className="block quiet">A prep bowl or a quick recipe that fits this lunch</span>
                </span>
                <Icon name="next" size={16} />
              </button>
              <button
                type="button"
                className="row"
                disabled={store.disabled || meal.leftoversEaten}
                onClick={() => setPanel("idea")}
              >
                <span className="main">Something new</span>
                <Icon name="next" size={16} />
              </button>
              <button type="button" className="row" disabled={store.disabled} onClick={() => setPanel("typed")}>
                <span className="main">Type your own dish</span>
                <Icon name="next" size={16} />
              </button>
            </>
          )}
          {(panel === "idea" || panel === "dinnerIdea") && (
            <>
              <p className="quiet">Replace this {panel === "dinnerIdea" ? "dinner" : meal.slot} with one new AI idea that fits your household.</p>
              {plan.aiMock && <Notice tone="good">No AI key is set, so this will be a made-up example.</Notice>}
              <button
                type="button"
                className="row"
                disabled={store.disabled}
                onClick={() => void store.send("POST", `${url}/new${panel === "dinnerIdea" ? "?dinner=1" : ""}`, undefined, "Writing a new idea…", close)}
              >
                <Dish n={paintingPair({ slot: meal.slot })[0]} size={64} />
                <span className="main font-serif text-[18px]">Write a new idea</span>
                <Icon name="next" size={16} />
              </button>
            </>
          )}
          {panel === "diners" && (
            <fieldset className="flex flex-col gap-1">
              <legend className="sr-only">Diners</legend>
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
          <Status store={store} inline />
          {["rating", "ate", "diners"].includes(panel) && (
            <div className="flex justify-center pt-4">
              <button className={buttonClass.primary} type="button" disabled={store.disabled} onClick={close}>
                Done
              </button>
            </div>
          )}
        </Sheet>
      )}
      {!review && meal.ingredients.length > 0 && (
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

      {!review && macros && (
        <div className="mt-2 flex flex-col">
          <div className="flex items-center">
            <h4 className="!m-0 text-[14px] font-bold">Per serving</h4>
            {macros.totals.kcal !== null && <UsdaNote />}
          </div>
          <p className="macros">
            {macros.totals.kcal === null ? "No nutrition values yet." : describeNutrients(macros.totals)}
          </p>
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
        {(meal.summary || macros) && (
          <button type="button" className={link} onClick={() => setPanel("notes")}>
            Recipe notes
          </button>
        )}
        {!review && meal.needsLookup ? (
          <button
            type="button"
            className={link}
            disabled={store.disabled}
            onClick={() => void store.send("POST", `${url}/nutrition`, undefined, "Looking up foods…")}
          >
            Look up nutrition
          </button>
        ) : (
          !review && (
            <a className={link} href="/foods">
              Look up nutrition
            </a>
          )
        )}
      </div>
      {meal.kind === "idea" && meal.summary && <p className="method">{meal.summary}</p>}
      {meal.method && (
        <p className="method" data-testid="meal-method">
          {meal.method}
        </p>
      )}
    </div>
  );
}

/** One meal: a row with its painting, opening to what it needs and what can be done with it. */
export function MealCard({
  store,
  plan,
  meal,
  painting = meal.painting[0],
  showAiNote,
  review,
}: {
  store: PlanStore;
  plan: PlanState;
  meal: MealView;
  /** From the list it is in, so no two in a row are the same. */
  painting?: DishNumber;
  showAiNote?: boolean;
  review?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [typing, setTyping] = useState(false);
  const draft = useDrafts(plan).get(meal.id);
  const eating = meal.eaters.length + meal.guests;
  const facts =
    meal.state === "needs_pick"
      ? []
      : [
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
    <li
      aria-label={`${dayName(meal.date)} ${meal.slot}`}
      data-slot={meal.slot}
      className="meal-row min-w-0 [overflow-wrap:anywhere]"
    >
      <button
        type="button"
        className="meal-head"
        aria-expanded={open}
        disabled={store.disabled}
        onClick={() => setOpen(!open)}
      >
        <span className="plate">
          <Dish n={painting} size={92} />
        </span>
        <span className="meal-copy">
          <span className="slot-label">{SLOT_LABELS[meal.slot]}</span>
          {draft ? (
            <>
              <span className="meal-title line-clamp-3" data-testid="typed-dish">
                {draft}
              </span>
              <span className="meal-sub font-semibold text-amber-900">Not saved yet</span>
            </>
          ) : meal.state === "ready" ? (
            <>
              <span className="meal-title" data-testid="meal-title">
                {meal.title}
              </span>
              {meal.portion?.current && (
                <span className="block text-[13px] text-[#395574]">{portionLabel(meal.portion.current)}</span>
              )}
              {meal.kind === "idea" && meal.keyIngredients.length > 0 && (
                <span className="meal-sub">{meal.keyIngredients.join(", ")}</span>
              )}
            </>
          ) : (
            <>
              <span className="meal-title">Needs a pick</span>
              {!open && <span className="meal-sub text-amber-900">{meal.problem}</span>}
            </>
          )}
          {!draft && meal.state === "ready" && meal.preps.length > 0 && (
            <span className="meal-sub text-emerald-800">Uses prep: {meal.preps.join(", ")}</span>
          )}
          {!draft && (<span className="meal-sub">
            {facts.join(" · ")}
            {meal.state === "ready" && meal.source === "ai" && (
              <span className="ml-2 rounded border border-violet-300 bg-violet-50 px-1.5 font-medium text-violet-900">
                AI
              </span>
            )}
          </span>)}
          {!draft && meal.breaks.length > 0 && (
            <span className="meal-sub font-semibold text-red-700">
              Not safe for {[...new Set(meal.breaks.map((line) => line.split(":")[0]))].join(" and ")}
            </span>
          )}
          {!draft && meal.state === "ready" && !open && meal.checkLabels && (
            <span className="meal-sub font-semibold text-red-700">Always check labels</span>
          )}
        </span>
        <Icon name="down" size={16} className="chev" />
      </button>
      {open && draft && <DraftDetails plan={plan} meal={meal} disabled={store.disabled} />}
      {open &&
        !draft &&
        meal.state === "ready" &&
        (review ? (
          <Sheet open title={meal.title ?? "Meal options"} kicker={SLOT_LABELS[meal.slot]} onClose={() => setOpen(false)}>
            <p className="quiet">{facts.join(" · ")}</p>
            <Details store={store} plan={plan} meal={meal} review />
            <Status store={store} inline />
          </Sheet>
        ) : (
          <Details store={store} plan={plan} meal={meal} showAiNote={showAiNote} />
        ))}
      {open && !draft && meal.state === "needs_pick" && (
        <div className="flex flex-col items-start gap-3 pb-3">
          <Notice tone="warning">{meal.problem}</Notice>
          <button
            type="button"
            className={buttonClass.primary}
            disabled={store.disabled || meal.locked}
            onClick={() => void store.send("POST", `${url(meal)}/new`, undefined, "Writing a new idea…")}
          >
            Find a meal
          </button>
          {canType(meal) && (
            <button type="button" className="link" disabled={store.disabled} aria-haspopup="dialog" onClick={() => setTyping(true)}>
              Type your own dish
            </button>
          )}
          {typing && <TypedDishSheet plan={plan} meal={meal} close={() => setTyping(false)} />}
        </div>
      )}
      {meal.state === "ready" && <MealExtras store={store} plan={plan} meal={meal} />}
    </li>
  );
}

const url = (meal: MealView) => `/api/plan/meals/${meal.id}`;
