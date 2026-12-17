"use client";

import { useState } from "react";
import { buttonClass, ConfirmButton, inputClass } from "@/components/ui";
import { COURSE_LABELS, isExtraCourse, type LibraryCard, type LibraryState } from "@/lib/library/types";
import { UsdaNote } from "@/components/nutrition/UsdaNote";
import { describePer100g as describeNutrients } from "@/lib/nutrition/macros";
import { formatAmount, formatWeight, localToday } from "@/lib/pantry/amounts";
import type { ExtraView, MealView, PlanState, Slot } from "@/lib/plan/types";
import { dayName } from "@/lib/plan/week";
import { CookPanel } from "./CookPanel";
import type { PlanStore } from "./Week";

const servingsText = (count: number) => `${count} ${count === 1 ? "serving" : "servings"}`;

function amount(item: ExtraView["ingredients"][number], units: PlanState["units"]) {
  if (item.qty !== null && item.unit !== null) return formatAmount(item.qty, item.unit, units);
  return item.grams ? formatWeight(item.grams, units) : null;
}

function Servings({ store, extra }: { store: PlanStore; extra: ExtraView }) {
  const change = (servings: number) => void store.send("PATCH", `/api/plan/extras/${extra.id}`, { servings });
  return (
    <div className="flex items-center gap-3">
      <button
        type="button"
        aria-label={`Fewer servings of ${extra.title}`}
        className={buttonClass.secondary}
        disabled={store.disabled || extra.servings <= 1}
        onClick={() => change(Math.ceil(extra.servings) - 1)}
      >
        −
      </button>
      <span>
        Servings: <span data-testid="extra-servings">{extra.servings}</span>
      </span>
      <button
        type="button"
        aria-label={`More servings of ${extra.title}`}
        className={buttonClass.secondary}
        disabled={store.disabled || extra.servings >= 500}
        onClick={() => change(Math.floor(extra.servings) + 1)}
      >
        +
      </button>
    </div>
  );
}

function Details({ store, plan, extra }: { store: PlanStore; plan: PlanState; extra: ExtraView }) {
  const [making, setMaking] = useState(false);
  const url = `/api/plan/extras/${extra.id}`;
  const { macros } = extra;
  const uncounted = macros ? [...macros.unmatched, ...macros.unknownGrams] : [];

  return (
    <div className="flex flex-col gap-3 border-t border-stone-200 py-3">
      {extra.ingredients.length > 0 && (
        <div>
          <h5 className="font-semibold">For {servingsText(extra.servings)}</h5>
          <ul aria-label="Ingredients">
            {extra.ingredients.map((item, index) => (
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
            <h5 className="font-semibold">Per serving</h5>
            {macros.totals.kcal !== null && <UsdaNote />}
          </div>
          <p>{macros.totals.kcal === null ? "No nutrition values yet." : describeNutrients(macros.totals)}</p>
          {uncounted.length > 0 && <p className="text-sm text-ochre-800">Not counted: {uncounted.join(", ")}.</p>}
        </div>
      )}
      {extra.sourceUrl && (
        <a
          href={extra.sourceUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 items-center self-start font-medium text-leaf-800 underline decoration-leaf-300 decoration-2 underline-offset-4 hover:decoration-leaf-600"
        >
          {extra.sourceType === "youtube" ? "Watch the video" : "Open the recipe"}
        </a>
      )}
      {extra.slot === null ? (
        extra.status === "planned" && <Servings store={store} extra={extra} />
      ) : (
        <p className="text-sm text-stone-600">
          Made for as many servings as the meal, and counted with it when the meal is cooked or eaten.
        </p>
      )}

      {making && extra.status === "planned" ? (
        <CookPanel store={store} url={`${url}/made`} confirm="Confirm made" onClose={() => setMaking(false)} />
      ) : (
        <div className="flex flex-wrap gap-2">
          {extra.status === "planned" && (
            <button type="button" className={buttonClass.primary} disabled={store.disabled} onClick={() => setMaking(true)}>
              Made it
            </button>
          )}
          {extra.slot === null && extra.status !== "eaten" && (
            <button
              type="button"
              className={buttonClass.secondary}
              disabled={store.disabled}
              onClick={() => void store.send("POST", `${url}/eaten`, { today: localToday() })}
            >
              Ate it
            </button>
          )}
          {extra.status === "made" && (
            <button
              type="button"
              className={buttonClass.secondary}
              disabled={store.disabled}
              onClick={() => void store.send("DELETE", `${url}/made`, undefined, "Putting it back…")}
            >
              Undo made
            </button>
          )}
          {extra.status === "eaten" && (
            <button
              type="button"
              className={buttonClass.secondary}
              disabled={store.disabled}
              onClick={() => void store.send("DELETE", `${url}/eaten`)}
            >
              Not eaten after all
            </button>
          )}
          {extra.status === "planned" && (
            <ConfirmButton label="Remove" confirm="Tap to remove" onConfirm={() => void store.send("DELETE", url, undefined, "Removing…")} />
          )}
        </div>
      )}
    </div>
  );
}

function Extra({ store, plan, extra }: { store: PlanStore; plan: PlanState; extra: ExtraView }) {
  const [open, setOpen] = useState(false);
  const eaters = plan.people.filter((person) => extra.ate.includes(person.id)).map((person) => person.name);
  const facts = [
    servingsText(extra.servings),
    extra.status === "made" && "Made",
    extra.status === "eaten" && (eaters.length ? `Eaten by ${eaters.join(" and ")}` : "Eaten"),
  ].filter(Boolean);
  return (
    <li
      aria-label={`Extra: ${extra.title}`}
      className="min-w-0 rounded-lg border border-stone-200 bg-stone-50 px-3 [overflow-wrap:anywhere]"
    >
      <button
        type="button"
        className="flex min-h-11 w-full flex-col items-start justify-center gap-0.5 py-2 text-left"
        aria-expanded={open}
        disabled={store.disabled}
        onClick={() => setOpen(!open)}
      >
        <span className="text-sm font-medium text-stone-600">Extra</span>
        <span className="font-semibold">{extra.title}</span>
        <span className="text-sm text-stone-600">{facts.join(" · ")}</span>
        {extra.checkLabels && <span className="text-sm font-medium text-ochre-800">Always check labels</span>}
      </button>
      {open && <Details store={store} plan={plan} extra={extra} />}
    </li>
  );
}

function List({ store, plan, extras }: { store: PlanStore; plan: PlanState; extras: ExtraView[] }) {
  if (!extras.length) return null;
  return (
    <ul aria-label="Extras" className="flex flex-col gap-2">
      {extras.map((extra) => (
        <Extra key={extra.id} store={store} plan={plan} extra={extra} />
      ))}
    </ul>
  );
}

/** How many extras the picker shows at once. Search narrows a longer list. */
const SHOWN = 30;

const searchable = (card: LibraryCard) =>
  [card.title, card.summary, card.cuisine ?? "", COURSE_LABELS[card.course], ...card.tags, ...card.ingredients.map((item) => item.name), ...card.lines]
    .join(" ")
    .toLowerCase();

/** A button that opens the library's extras, to put one on a meal, a day or the week. */
function AddExtra({ store, plan, date, slot, label }: { store: PlanStore; plan: PlanState; date: string | null; slot: Slot | null; label: string }) {
  const [open, setOpen] = useState(false);
  const [cards, setCards] = useState<LibraryCard[] | null>(null);
  const [search, setSearch] = useState("");
  const [problem, setProblem] = useState<string | null>(null);

  function show() {
    setOpen(true);
    setProblem(null);
    void store.run("Loading your extras…", async () => setCards((await store.request<LibraryState>("GET", "/api/library")).cards));
  }

  function choose(card: LibraryCard) {
    setProblem(null);
    void store.run(card.state === "unread" ? "Reading the recipe…" : "Adding…", async () => {
      try {
        store.accept(await store.request<PlanState>("POST", "/api/plan/extras", { week: plan.week, cardId: card.id, date, slot }));
        setOpen(false);
        setSearch("");
      } catch (error) {
        // Usually a rule it would break, which trying again won't change. Said right here.
        setProblem(error instanceof Error ? error.message : "Something went wrong. Please try again.");
      }
    });
  }

  if (!open) {
    return (
      <button type="button" className={`${buttonClass.secondary} self-start`} disabled={store.disabled} onClick={show}>
        {label}
      </button>
    );
  }

  const words = search.trim().toLowerCase();
  const extras = (cards ?? []).filter((card) => isExtraCourse(card.course) && card.state !== "blank");
  const found = extras.filter((card) => !words || searchable(card).includes(words));
  return (
    <section aria-label={label} className="flex min-w-0 flex-col gap-2 card p-3 [overflow-wrap:anywhere]">
      <h4 className="font-semibold">{label}</h4>
      {cards === null ? (
        <p className="text-sm text-stone-600">Loading your extras…</p>
      ) : !extras.length ? (
        <p className="text-sm text-stone-600">
          No extras in your library yet. Sides, sauces, dressings, breads, snacks and desserts you save or import show up here.
        </p>
      ) : (
        <>
          <input
            className={inputClass}
            type="search"
            aria-label="Search extras"
            placeholder="Search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          {found.length ? (
            <ul aria-label="Extras to add" className="flex flex-col gap-2">
              {found.slice(0, SHOWN).map((card) => (
                <li key={card.id} className="flex items-center justify-between gap-2">
                  <span className="min-w-0">
                    <span className="block font-medium">{card.title}</span>
                    <span className="block text-sm text-stone-600">
                      {COURSE_LABELS[card.course]}
                      {card.state === "unread" && " · read when you add it"}
                    </span>
                  </span>
                  <button
                    type="button"
                    className={`${buttonClass.secondary} shrink-0`}
                    aria-label={`Add ${card.title}`}
                    disabled={store.disabled}
                    onClick={() => choose(card)}
                  >
                    Add
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-stone-600">No extras match that.</p>
          )}
          {found.length > SHOWN && <p className="text-sm text-stone-600">And {found.length - SHOWN} more. Search to narrow them down.</p>}
        </>
      )}
      {problem && (
        <p role="alert" className="text-madder-700">
          {problem}
        </p>
      )}
      <button type="button" className={`${buttonClass.secondary} self-start`} onClick={() => setOpen(false)}>
        Cancel
      </button>
    </section>
  );
}

/** The extras with one meal, shown under it. Adding one is offered while the meal is open. */
export function MealExtras({ store, plan, meal, open }: { store: PlanStore; plan: PlanState; meal: MealView; open: boolean }) {
  const extras = plan.extras.filter((extra) => extra.date === meal.date && extra.slot === meal.slot);
  const canAdd = open && meal.status === "planned";
  if (!extras.length && !canAdd) return null;
  return (
    <div className="mt-2 flex flex-col gap-2">
      <List store={store} plan={plan} extras={extras} />
      {canAdd && <AddExtra store={store} plan={plan} date={meal.date} slot={meal.slot} label="Add an extra" />}
    </div>
  );
}

export function DayExtras({ store, plan, date }: { store: PlanStore; plan: PlanState; date: string }) {
  const extras = plan.extras.filter((extra) => extra.date === date && extra.slot === null);
  return (
    <>
      <List store={store} plan={plan} extras={extras} />
      <AddExtra store={store} plan={plan} date={date} slot={null} label={`Add an extra to ${dayName(date)}`} />
    </>
  );
}

export function WeekExtras({ store, plan }: { store: PlanStore; plan: PlanState }) {
  const extras = plan.extras.filter((extra) => extra.date === null);
  return (
    <section className="flex flex-col gap-2" aria-labelledby="week-extras">
      <h3 id="week-extras" className="text-lg font-semibold">
        For the week
      </h3>
      <List store={store} plan={plan} extras={extras} />
      <AddExtra store={store} plan={plan} date={null} slot={null} label="Add an extra for the week" />
    </section>
  );
}

/** What a later change did to extras: taken off, or hidden until "made" or "eaten" is undone. */
export function ExtraNotes({ store, plan }: { store: PlanStore; plan: PlanState }) {
  if (!plan.extraNotes.length) return null;
  return (
    <ul aria-label="Notes about extras" className="flex flex-col gap-2">
      {plan.extraNotes.map((note) => {
        const url = `/api/plan/extras/${note.id}`;
        return (
          <li key={note.id} className="flex flex-col items-start gap-2 wash-ochre p-3 text-ochre-900">
            <span>{note.text}</span>
            <button
              type="button"
              className={buttonClass.secondary}
              disabled={store.disabled}
              onClick={() => void store.send("DELETE", note.undo ? `${url}/${note.undo}` : url)}
            >
              {note.undo === "made" ? "Undo made" : note.undo === "eaten" ? "Not eaten after all" : "Dismiss"}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
