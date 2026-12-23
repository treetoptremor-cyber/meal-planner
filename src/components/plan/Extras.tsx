"use client";

import { useState } from "react";
import type { DishNumber } from "@/art";
import { Dish } from "@/components/Painting";
import { paintingsFor } from "@/lib/art";
import { Icon } from "@/components/shell/Icons";
import { Status } from "@/components/Status";
import { buttonClass, ConfirmButton, Field, inputClass, Notice, Sheet } from "@/components/ui";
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
    <div className="row">
      <span className="main">Servings</span>
      <span className="counter">
        <button
          type="button"
          aria-label={`Fewer servings of ${extra.title}`}
          disabled={store.disabled || extra.servings <= 1}
          onClick={() => change(Math.ceil(extra.servings) - 1)}
        >
          −
        </button>
        <span data-testid="extra-servings">{extra.servings}</span>
        <button
          type="button"
          aria-label={`More servings of ${extra.title}`}
          disabled={store.disabled || extra.servings >= 500}
          onClick={() => change(Math.floor(extra.servings) + 1)}
        >
          +
        </button>
      </span>
    </div>
  );
}

function Details({
  store,
  plan,
  extra,
  onClose,
}: {
  store: PlanStore;
  plan: PlanState;
  extra: ExtraView;
  onClose: () => void;
}) {
  const [making, setMaking] = useState(false);
  const url = `/api/plan/extras/${extra.id}`;
  const { macros } = extra;
  const uncounted = macros ? [...macros.unmatched, ...macros.unknownGrams] : [];

  return (
    <Sheet
      open
      kicker={making ? extra.title : "Extra"}
      title={making ? "Take from the pantry" : extra.title}
      focusKey={making ? "take" : "detail"}
      onClose={onClose}
    >
      {making ? (
        <CookPanel store={store} url={`${url}/made`} confirm="Confirm made" onClose={() => setMaking(false)} />
      ) : (
        <div className="more">
          {extra.status === "made" && <Notice tone="good">Made</Notice>}
          {extra.status === "eaten" && (
            <Notice tone="good">
              Eaten by{" "}
              {plan.people
                .filter((person) => extra.ate.includes(person.id))
                .map((person) => person.name)
                .join(" and ") || "your household"}
            </Notice>
          )}
          {extra.slot === null ? (
            extra.status === "planned" && <Servings store={store} extra={extra} />
          ) : (
            <p className="quiet">
              Made for as many servings as the meal, and counted with it when the meal is cooked or eaten.
            </p>
          )}
          {extra.ingredients.length > 0 && (
            <>
              <h4>For {servingsText(extra.servings)}</h4>
              <ul aria-label="Ingredients" className="rows">
                {extra.ingredients.map((item, index) => (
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
                <b className="text-[14px] font-bold">Per serving</b>
                {macros.totals.kcal !== null && <UsdaNote />}
              </div>
              <p className="macros">
                {macros.totals.kcal === null ? "No nutrition values yet." : describeNutrients(macros.totals)}
              </p>
              {uncounted.length > 0 && <Notice tone="warning">Not counted: {uncounted.join(", ")}.</Notice>}
            </div>
          )}
          {extra.checkLabels && (
            <Notice tone="bad" role="note">
              Always check labels
            </Notice>
          )}

          <div className="tools">
            {extra.sourceUrl && (
              <a href={extra.sourceUrl} target="_blank" rel="noopener noreferrer" className="link">
                {extra.sourceType === "youtube" ? "Watch the video" : "Open the recipe"}
              </a>
            )}
            {extra.status === "planned" && (
              <ConfirmButton
                label="Remove"
                confirm="Tap to remove"
                onConfirm={() => void store.send("DELETE", url, undefined, "Removing…")}
              />
            )}
            {extra.status === "made" && (
              <button
                type="button"
                className="link"
                disabled={store.disabled}
                onClick={() => void store.send("DELETE", `${url}/made`, undefined, "Putting it back…")}
              >
                Undo made
              </button>
            )}
            {extra.slot === null && extra.status !== "eaten" && (
              <button
                type="button"
                className="link"
                disabled={store.disabled}
                onClick={() => void store.send("POST", `${url}/eaten`, { today: localToday() })}
              >
                Ate it
              </button>
            )}
            {extra.status === "eaten" && (
              <button
                type="button"
                className="link"
                disabled={store.disabled}
                onClick={() => void store.send("DELETE", `${url}/eaten`)}
              >
                Not eaten after all
              </button>
            )}
          </div>
          {extra.status === "planned" && (
            <div className="flex justify-center pt-1">
              <button
                type="button"
                className={buttonClass.primary}
                disabled={store.disabled}
                onClick={() => setMaking(true)}
              >
                Made it
              </button>
            </div>
          )}
        </div>
      )}
      <Status store={store} inline />
    </Sheet>
  );
}

function Extra({ store, plan, extra, painting }: { store: PlanStore; plan: PlanState; extra: ExtraView; painting: DishNumber }) {
  const [open, setOpen] = useState(false);
  const eaters = plan.people.filter((person) => extra.ate.includes(person.id)).map((person) => person.name);
  const facts = [
    servingsText(extra.servings),
    extra.status === "made" && "Made",
    extra.status === "eaten" && (eaters.length ? `Eaten by ${eaters.join(" and ")}` : "Eaten"),
  ].filter(Boolean);
  return (
    <li aria-label={`Extra: ${extra.title}`} className="meal-row min-w-0 [overflow-wrap:anywhere]">
      <button
        type="button"
        className="row !border-b-0"
        aria-expanded={open}
        disabled={store.disabled}
        onClick={() => setOpen(!open)}
      >
        <Dish n={painting} size={44} />
        <span className="main">
          <span className="kicker !text-[var(--muted)]">Extra</span>
          <span className="block font-serif text-[18px] leading-[1.25]">{extra.title}</span>
          <span className="block text-[13px] text-stone-600">{facts.join(" · ")}</span>
          {extra.checkLabels && <span className="block text-[13px] font-semibold text-red-700">Always check labels</span>}
        </span>
        <Icon name="next" size={16} className="next" />
      </button>
      {open && <Details store={store} plan={plan} extra={extra} onClose={() => setOpen(false)} />}
    </li>
  );
}

function List({ store, plan, extras }: { store: PlanStore; plan: PlanState; extras: ExtraView[] }) {
  if (!extras.length) return null;
  const paintings = paintingsFor(extras.map((extra) => extra.painting));
  return (
    <ul aria-label="Extras" className="flex flex-col">
      {extras.map((extra, index) => (
        <Extra key={extra.id} store={store} plan={plan} extra={extra} painting={paintings[index]} />
      ))}
    </ul>
  );
}

/** How many extras the picker shows at once. Search narrows a longer list. */
const SHOWN = 30;

const searchable = (card: LibraryCard) =>
  [
    card.title,
    card.summary,
    card.cuisine ?? "",
    COURSE_LABELS[card.course],
    ...card.tags,
    ...card.ingredients.map((item) => item.name),
    ...card.lines,
  ]
    .join(" ")
    .toLowerCase();

/** A button that opens the library's extras, to put one on a meal, a day or the week. */
export function AddExtra({
  store,
  plan,
  date,
  slot,
  label,
}: {
  store: PlanStore;
  plan: PlanState;
  date: string | null;
  slot: Slot | null;
  label: string;
}) {
  const [open, setOpen] = useState(false);
  const [cards, setCards] = useState<LibraryCard[] | null>(null);
  /** Only the owner adds to the shared library. */
  const [canEdit, setCanEdit] = useState(false);
  const [search, setSearch] = useState("");
  const [target, setTarget] = useState("");
  const destinations = [
    { date: null, slot: null, label: "For the week" },
    ...plan.days.flatMap((day) => [
      { date: day.date, slot: null, label: dayName(day.date) },
      ...day.meals
        .filter((meal) => meal.status === "planned" && meal.state === "ready")
        .map((meal) => ({
          date: day.date,
          slot: meal.slot,
          label: `${dayName(day.date)} ${meal.slot}`,
        })),
    ]),
  ];
  const key = (day: string | null, meal: Slot | null) => `${day ?? "week"}:${meal ?? "all"}`;
  function show() {
    setOpen(true);
    setCards(null);
    setSearch("");
    setTarget(key(date, slot));
    void store.run("Loading your extras…", async () => {
      const library = await store.request<LibraryState>("GET", "/api/library");
      setCanEdit(library.canEdit);
      setCards(library.cards);
    });
  }
  const destination = destinations.find((item) => key(item.date, item.slot) === target);
  function choose(card: LibraryCard) {
    if (!destination) return;
    const body = { week: plan.week, cardId: card.id, date: destination.date, slot: destination.slot };
    void store.send("POST", "/api/plan/extras", body, card.state === "unread" ? "Reading the recipe…" : "Adding…", () =>
      setOpen(false),
    );
  }
  function cancel() {
    if (store.busy) return;
    store.setFailure(null);
    setOpen(false);
  }
  const words = search.trim().toLowerCase();
  const extras = (cards ?? []).filter((card) => isExtraCourse(card.course) && card.state !== "blank");
  const found = extras.filter((card) => !words || searchable(card).includes(words));
  return (
    <>
      <button type="button" aria-haspopup="dialog" className="link" disabled={store.disabled} onClick={show}>
        {label}
      </button>
      <Sheet open={open} onClose={cancel} title="Add an extra" kicker="Extras">
        <div className="flex flex-col gap-2 [overflow-wrap:anywhere]">
          <Field label="Add to">
            <select className={inputClass} value={target} onChange={(event) => setTarget(event.target.value)}>
              {destinations.map((item) => (
                <option key={key(item.date, item.slot)} value={key(item.date, item.slot)}>
                  {item.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Search">
            <input
              className={inputClass}
              type="search"
              aria-label="Search extras"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </Field>
          {cards &&
            (!extras.length ? (
              <p className="quiet">
                {canEdit
                  ? "No extras in your library yet. Sides, sauces, dressings, breads, snacks and desserts you save or import show up here."
                  : "No extras in the library yet."}
              </p>
            ) : found.length ? (
              <ul aria-label="Extras to add" className="rows">
                {found.slice(0, SHOWN).map((card) => (
                  <li key={card.id}>
                    <button
                      type="button"
                      className="row"
                      aria-label={`Add ${card.title}`}
                      disabled={store.disabled || !destination}
                      onClick={() => choose(card)}
                    >
                      <span className="main">
                        {card.title}
                        <span className="block quiet">
                          {COURSE_LABELS[card.course]}
                          {card.state === "unread"
                            ? " · read when you add it"
                            : card.ingredients[0] && ` · Adds ${card.ingredients[0].name}`}
                        </span>
                      </span>
                      <Icon name="next" size={16} />
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="quiet">No extras match that.</p>
            ))}
          {found.length > SHOWN && <p className="quiet">And {found.length - SHOWN} more. Search to narrow them down.</p>}
          <Status store={store} inline />
          <button type="button" className="link self-start" disabled={store.disabled} onClick={cancel}>
            Cancel
          </button>
        </div>
      </Sheet>
    </>
  );
}

/** The extras with one meal, shown under it. Adding one is offered while the meal is open. */
export function MealExtras({ store, plan, meal }: { store: PlanStore; plan: PlanState; meal: MealView }) {
  const extras = plan.extras.filter((extra) => extra.date === meal.date && extra.slot === meal.slot);
  return <List store={store} plan={plan} extras={extras} />;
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
      <h3 id="week-extras" className="sr-only">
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
          <li key={note.id} className="notice flex flex-col items-start gap-1">
            <span>{note.text}</span>
            <button
              type="button"
              className="link"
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
