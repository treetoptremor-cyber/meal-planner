"use client";

import { useState } from "react";
import { buttonClass, Toggle } from "@/components/ui";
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

// Each meal takes the light of its time of day: morning ochre, midday cerulean, dusk iris.
// The wash is a soft painted edge down the card's left side.
const SLOT_WASH: Record<MealView["slot"], string> = {
  breakfast:
    "before:absolute before:inset-y-0 before:left-0 before:w-1.5 before:bg-[linear-gradient(180deg,var(--color-ochre-300),var(--color-ochre-400)_60%,var(--color-ochre-200))] before:opacity-90",
  lunch:
    "before:absolute before:inset-y-0 before:left-0 before:w-1.5 before:bg-[linear-gradient(180deg,var(--color-sky-300),var(--color-sky-400)_60%,var(--color-sky-200))] before:opacity-90",
  dinner:
    "before:absolute before:inset-y-0 before:left-0 before:w-1.5 before:bg-[linear-gradient(180deg,var(--color-iris-300),var(--color-iris-500)_60%,var(--color-iris-200))] before:opacity-90",
};
const SLOT_INK: Record<MealView["slot"], string> = {
  breakfast: "text-ochre-700",
  lunch: "text-sky-700",
  dinner: "text-iris-700",
};

const servings = (count: number) => `${count} ${count === 1 ? "serving" : "servings"}`;

/** How a cooked meal went, in one tap. Tapping the answer again takes it back. */
function HowWasIt({ store, meal }: { store: PlanStore; meal: MealView }) {
  return (
    <fieldset className="mt-2 flex flex-col gap-2">
      <legend className="mb-1 font-semibold">How was it?</legend>
      <div className="flex flex-wrap gap-2">
        {RATINGS.map((rating) => (
          <Toggle
            key={rating}
            pressed={meal.rating === rating}
            disabled={store.disabled}
            onClick={() =>
              void store.send("PATCH", `/api/plan/meals/${meal.id}`, { rating: meal.rating === rating ? null : rating }, "Saving…")
            }
          >
            {RATING_LABELS[rating]}
          </Toggle>
        ))}
      </div>
      {meal.rating === "never" && <p className="text-sm text-stone-600">This won&apos;t be planned for you again.</p>}
    </fieldset>
  );
}

function Details({ store, plan, meal }: { store: PlanStore; plan: PlanState; meal: MealView }) {
  const url = `/api/plan/meals/${meal.id}`;
  const change = (patch: object, working = "Saving…") => void store.send("PATCH", url, patch, working);
  const leftover = meal.kind === "leftover";
  const open = meal.status === "planned";
  const [cooking, setCooking] = useState(false);
  const [choosing, setChoosing] = useState(false);
  // Leftovers were counted when their dinner was cooked, so they are only eaten.
  const canCook = !leftover && meal.state === "ready";
  const canEat = leftover && meal.state === "ready";
  const { macros } = meal;
  const uncounted = macros ? [...macros.unmatched, ...macros.unknownGrams] : [];

  return (
    <div className="flex flex-col gap-4 border-t border-stone-200 pt-3">
      {meal.ingredients.length > 0 && (
        <div>
          <h4 className="font-semibold">
            {leftover ? `Leftovers: ${servings(meal.servings)}` : `For ${servings(meal.servings)}`}
          </h4>
          <ul aria-label="Ingredients">
            {meal.ingredients.map((item, index) => (
              <li key={index} className="flex justify-between gap-3">
                <span className="min-w-0 first-letter:uppercase">{item.name}</span>
                <span className="shrink-0 text-stone-600">{amount(item, plan.units)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {macros && (
        <div className="flex flex-col gap-1">
          <div className="flex items-center">
            <h4 className="font-semibold">Per serving</h4>
            {macros.totals.kcal !== null && <UsdaNote />}
          </div>
          <p>{macros.totals.kcal === null ? "No nutrition values yet." : describeNutrients(macros.totals)}</p>
          {uncounted.length > 0 && <p className="text-sm text-ochre-800">Not counted: {uncounted.join(", ")}.</p>}
          {macros.incomplete.length > 0 && (
            <p className="text-sm text-ochre-800">Too low for {macros.incomplete.join(", ")}: some foods lack a value.</p>
          )}
          {meal.needsLookup && (
            <button
              type="button"
              className={`${buttonClass.secondary} self-start`}
              disabled={store.disabled}
              onClick={() => void store.send("POST", `${url}/nutrition`, undefined, "Looking up foods…")}
            >
              Look up nutrition
            </button>
          )}
        </div>
      )}

      {meal.status === "cooked" && (
        <button
          type="button"
          className={`${buttonClass.secondary} self-start`}
          disabled={store.disabled}
          onClick={() => void store.send("DELETE", `${url}/cook`, undefined, "Putting it back…")}
        >
          Undo cooking
        </button>
      )}
      {meal.status === "eaten" && (
        <button
          type="button"
          className={`${buttonClass.secondary} self-start`}
          disabled={store.disabled}
          onClick={() => void store.send("DELETE", `${url}/eat`, undefined, "Saving…")}
        >
          Not eaten after all
        </button>
      )}
      {(meal.status === "cooked" || meal.status === "eaten") && <WhoAte store={store} plan={plan} meal={meal} />}
      {meal.status === "skipped" && (
        <button
          type="button"
          className={`${buttonClass.secondary} self-start`}
          disabled={store.disabled}
          onClick={() => change({ status: "planned" })}
        >
          Not skipped
        </button>
      )}

      {open && cooking && canCook && (
        <CookPanel store={store} url={`${url}/cook`} confirm="Confirm cooked" onClose={() => setCooking(false)} />
      )}
      {open && !(cooking && canCook) && (
        <>
          <div className="flex flex-wrap gap-2">
            {canCook && (
              <button type="button" className={buttonClass.primary} disabled={store.disabled} onClick={() => setCooking(true)}>
                Cooked
              </button>
            )}
            {canEat && (
              <button
                type="button"
                className={buttonClass.primary}
                disabled={store.disabled}
                onClick={() => void store.send("POST", `${url}/eat`, undefined, "Saving…")}
              >
                Ate it
              </button>
            )}
            <button
              type="button"
              className={buttonClass.secondary}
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
          </div>

          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 font-semibold">Who&apos;s eating</legend>
            <div className="flex flex-wrap gap-2">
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
            <div className="flex items-center gap-3">
              <button
                type="button"
                aria-label="Fewer guests"
                className={buttonClass.secondary}
                disabled={store.disabled || meal.guests === 0}
                onClick={() => change({ guests: meal.guests - 1 })}
              >
                −
              </button>
              <span>
                Guests: <span data-testid="guests">{meal.guests}</span>
              </span>
              <button
                type="button"
                aria-label="More guests"
                className={buttonClass.secondary}
                disabled={store.disabled || meal.guests >= PLAN_LIMITS.guests}
                onClick={() => change({ guests: meal.guests + 1 })}
              >
                +
              </button>
            </div>
          </fieldset>

          <div className="flex flex-wrap gap-2">
            {!leftover && (
              <button
                type="button"
                className={meal.state === "needs_pick" ? buttonClass.primary : buttonClass.secondary}
                disabled={store.disabled || meal.locked || meal.leftoversEaten}
                onClick={() => void store.send("POST", `${url}/swap`, undefined, "Finding another meal…")}
              >
                {meal.state === "needs_pick" ? "Find a meal" : "Swap"}
              </button>
            )}
            <button
              type="button"
              className={buttonClass.secondary}
              disabled={store.disabled || (meal.locked && !leftover) || meal.leftoversEaten}
              onClick={() => void store.send("POST", `${url}/new`, undefined, "Writing a new idea…")}
            >
              Something new
            </button>
            {meal.slot === "breakfast" && (
              <button
                type="button"
                className={buttonClass.secondary}
                disabled={store.disabled || meal.locked}
                onClick={() => setChoosing(!choosing)}
              >
                Choose a breakfast
              </button>
            )}
            {meal.slot === "lunch" && (
              <button
                type="button"
                className={buttonClass.secondary}
                disabled={store.disabled}
                onClick={() => change({ kind: leftover ? "idea" : "leftover" }, "Updating lunch…")}
              >
                {leftover ? "Give it its own meal" : "Use leftovers"}
              </button>
            )}
            <button
              type="button"
              className={buttonClass.secondary}
              disabled={store.disabled}
              onClick={() => change({ locked: !meal.locked })}
            >
              {meal.locked ? "Unlock" : "Lock"}
            </button>
          </div>
          {choosing && meal.slot === "breakfast" && (
            <MorningPicker meal={meal} planStore={store} onClose={() => setChoosing(false)} />
          )}
          {leftover && <p className="text-sm text-stone-600">To change the food, swap the dinner it comes from.</p>}
          {meal.leftoversEaten && (
            <p className="text-sm text-stone-600">Its leftovers have been eaten, so this meal stays.</p>
          )}
        </>
      )}
    </div>
  );
}

export function MealCard({ store, plan, meal }: { store: PlanStore; plan: PlanState; meal: MealView }) {
  const [open, setOpen] = useState(false);
  const eating = meal.eaters.length + meal.guests;
  const facts = [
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
      className={`card relative min-w-0 overflow-hidden p-3 pl-4 [overflow-wrap:anywhere] ${SLOT_WASH[meal.slot]}`}
    >
      <button
        type="button"
        className="flex min-h-11 w-full flex-col items-start gap-1 text-left"
        aria-expanded={open}
        disabled={store.disabled}
        onClick={() => setOpen(!open)}
      >
        <span className={`text-xs font-semibold tracking-[0.12em] uppercase ${SLOT_INK[meal.slot]}`}>
          {SLOT_LABELS[meal.slot]}
        </span>
        {meal.state === "ready" ? (
          <>
            <span
              className="font-display text-[1.15rem] leading-snug font-semibold text-stone-900 [font-variation-settings:'SOFT'_100]"
              data-testid="meal-title"
            >
              {meal.title}
            </span>
            {meal.kind === "idea" && meal.summary && <span>{meal.summary}</span>}
            {meal.kind === "idea" && <span className="text-sm">{meal.keyIngredients.join(", ")}</span>}
          </>
        ) : (
          <>
            <span className="font-semibold text-ochre-900">Needs a pick</span>
            <span className="text-ochre-900">{meal.problem}</span>
          </>
        )}
        {meal.preps.length > 0 && (
          <span className="text-sm text-leaf-800">Uses prep: {meal.preps.join(", ")}</span>
        )}
        <span className="text-sm text-stone-600">
          {facts.join(" · ")}
          {meal.source === "ai" && (
            <span className="ml-2 rounded-full border border-iris-300 bg-iris-50 px-2 py-px text-xs font-semibold tracking-wide text-iris-800">
              AI
            </span>
          )}
        </span>
        {meal.checkLabels && <span className="text-sm font-medium text-ochre-800">Always check labels</span>}
      </button>
      {meal.sourceUrl && meal.kind === "idea" && (
        <a
          href={meal.sourceUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 items-center font-medium text-leaf-800 underline decoration-leaf-300 decoration-2 underline-offset-4 hover:decoration-leaf-600"
        >
          {meal.sourceType === "youtube" ? "Watch the video" : "Open the recipe"}
        </a>
      )}
      {/* Asked on the card until answered; after that it is under the card's details, to change. */}
      {meal.status === "cooked" && (open || !meal.rating) && <HowWasIt store={store} meal={meal} />}
      {open && <Details store={store} plan={plan} meal={meal} />}
      <MealExtras store={store} plan={plan} meal={meal} open={open} />
    </li>
  );
}
