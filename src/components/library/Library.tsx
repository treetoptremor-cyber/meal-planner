"use client";

import { useState, type FormEvent } from "react";
import { Status } from "@/components/Status";
import { buttonClass, ConfirmButton, Field, inputClass } from "@/components/ui";
import { useServerState } from "@/components/useServerState";
import { filterCards, NO_FILTER, type CardFilter } from "@/lib/library/filter";
import {
  LIBRARY_LIMITS,
  MEAL_TYPE_LABELS,
  MEAL_TYPES,
  type LibraryCard,
  type LibraryState,
  type LinkResult,
  type MealType,
  type SourceType,
} from "@/lib/library/types";
import { describePer100g } from "@/lib/nutrition/macros";
import { formatAmount, formatWeight } from "@/lib/pantry/amounts";
import { CardEditor, type LibraryStore } from "./CardEditor";

const SOURCE_LABELS: Record<SourceType, string> = { blog: "Blog", youtube: "Video", seed: "Starter", import: "Imported", manual: "Your own" };
const TIMES = [15, 30, 45, 60];

const RESULT_TEXT: Record<LinkResult["status"], string> = {
  added: "Added",
  unread: "Saved as a blank card",
  already: "Already in your library",
  rejected: "Not added",
};

function Amount({ item, units }: { item: LibraryCard["ingredients"][number]; units: LibraryState["units"] }) {
  if (item.qty === null || item.unit === null) return item.grams ? formatWeight(item.grams, units) : null;
  return formatAmount(item.qty, item.unit, units);
}

function Nutrition({ card }: { card: LibraryCard }) {
  const { macros } = card;
  if (!macros) return null;
  const left = [...macros.unmatched, ...macros.unknownGrams];
  return (
    <div className="flex flex-col gap-1">
      <h3 className="font-semibold">Per serving</h3>
      <p>{macros.totals.kcal === null ? "No nutrition values yet." : describePer100g(macros.totals)}</p>
      {left.length > 0 && <p className="text-sm text-amber-800">Not counted: {left.join(", ")}.</p>}
      {macros.incomplete.length > 0 && (
        <p className="text-sm text-amber-800">Too low for {macros.incomplete.join(", ")}: some foods lack a value.</p>
      )}
    </div>
  );
}

function CardRow({ store, card }: { store: LibraryStore; card: LibraryCard }) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const kcal = card.macros?.totals.kcal;
  const facts = [
    card.creator,
    card.cookMinutes && `${card.cookMinutes} min`,
    card.cuisine,
    card.mealTypes.map((type) => MEAL_TYPE_LABELS[type]).join(", "),
    typeof kcal === "number" && `${card.macros!.complete ? "" : "at least "}${Math.round(kcal)} kcal`,
  ].filter(Boolean);

  return (
    <li className="min-w-0 rounded-lg border border-stone-300 bg-white p-3 [overflow-wrap:anywhere]">
      <button
        type="button"
        className="flex min-h-11 w-full flex-col items-start gap-1 text-left"
        aria-expanded={open}
        disabled={store.disabled}
        onClick={() => {
          setOpen(!open);
          setEditing(false);
        }}
      >
        <span className="font-semibold">{card.title}</span>
        {card.summary && <span>{card.summary}</span>}
        <span className="text-sm text-stone-600">{facts.join(" · ")}</span>
        {card.readProblem && <span className="text-sm text-amber-800">Blank card · fill it in</span>}
      </button>
      {card.sourceUrl && (
        <a
          href={card.sourceUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 items-center font-medium text-emerald-800 underline"
        >
          {card.sourceType === "youtube" ? "Watch the video" : "Open the recipe"}
        </a>
      )}

      {open && !editing && (
        <div className="flex flex-col gap-3 border-t border-stone-200 pt-3">
          {card.readProblem && (
            <p className="text-amber-900">Couldn&apos;t read this link: {card.readProblem}</p>
          )}
          {card.partial && (
            <p className="text-sm text-amber-800">The ingredient list may be incomplete. Check the source.</p>
          )}
          {card.ingredients.length > 0 ? (
            <div>
              <h3 className="font-semibold">For one serving</h3>
              <ul aria-label="Ingredients">
                {card.ingredients.map((item, index) => (
                  <li key={index} className="flex justify-between gap-3">
                    <span className="first-letter:uppercase">{item.name}</span>
                    <span className="shrink-0 text-stone-600">
                      <Amount item={item} units={store.value.units} />
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="text-stone-600">No ingredients listed yet.</p>
          )}
          <Nutrition card={card} />
          {card.tags.length > 0 && <p className="text-sm text-stone-600">Tags: {card.tags.join(", ")}</p>}
          {card.note && <p className="whitespace-pre-line">Note: {card.note}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={buttonClass.secondary} disabled={store.disabled} onClick={() => setEditing(true)}>
              Edit
            </button>
            {card.readProblem && (
              <button
                type="button"
                className={buttonClass.secondary}
                disabled={store.disabled}
                onClick={() => void store.send("POST", `/api/library/${card.id}/read`, undefined, "Reading the link…")}
              >
                Read the link again
              </button>
            )}
            {card.needsLookup && (
              <button
                type="button"
                className={buttonClass.secondary}
                disabled={store.disabled}
                onClick={() => void store.send("POST", `/api/library/${card.id}/nutrition`, undefined, "Looking up foods…")}
              >
                Look up nutrition
              </button>
            )}
            <ConfirmButton
              label="Delete"
              confirm="Tap again to delete"
              onConfirm={() => void store.send("DELETE", `/api/library/${card.id}`)}
            />
          </div>
        </div>
      )}
      {open && editing && <CardEditor store={store} card={card} onClose={() => setEditing(false)} />}
    </li>
  );
}

function AddLinks({ store }: { store: LibraryStore }) {
  const [links, setLinks] = useState("");
  const [results, setResults] = useState<LinkResult[]>([]);

  function add(event: FormEvent) {
    event.preventDefault();
    setResults([]);
    void store.send("POST", "/api/library", { links }, "Reading your links…", (next) => {
      setResults(next.results ?? []);
      // Links that were refused stay in the box, to be fixed.
      const refused = (next.results ?? []).filter((result) => result.status === "rejected");
      setLinks(refused.map((result) => result.link).join("\n"));
    });
  }

  return (
    <form className="flex flex-col gap-3" onSubmit={add}>
      <Field label="Add recipes by link" hint={`Blog or YouTube links, up to ${LIBRARY_LIMITS.linksAtOnce} at once.`}>
        <textarea
          className={`${inputClass} py-2`}
          rows={3}
          maxLength={LIBRARY_LIMITS.linkText}
          autoCapitalize="none"
          autoCorrect="off"
          value={links}
          onChange={(event) => setLinks(event.target.value)}
        />
      </Field>
      <button type="submit" className={buttonClass.primary} disabled={store.disabled || !links.trim()}>
        Add to library
      </button>
      {results.length > 0 && (
        <div role="status">
          <ul aria-label="Added links" className="flex flex-col gap-1 [overflow-wrap:anywhere]">
            {results.map((result, index) => (
              <li key={index} className={result.status === "added" ? "" : "text-amber-900"}>
                {RESULT_TEXT[result.status]}: {result.link}
                {result.message && ` (${result.message})`}
              </li>
            ))}
          </ul>
        </div>
      )}
    </form>
  );
}

function Filters({ cards, filter, onChange }: { cards: LibraryCard[]; filter: CardFilter; onChange: (filter: CardFilter) => void }) {
  const set = (patch: Partial<CardFilter>) => onChange({ ...filter, ...patch });
  const cuisines = [...new Map(cards.flatMap((card) => (card.cuisine ? [[card.cuisine.toLowerCase(), card.cuisine]] : []))).values()].sort(
    (a, b) => a.localeCompare(b),
  );
  return (
    <div className="flex flex-col gap-3">
      <Field label="Search">
        <input
          className={inputClass}
          type="search"
          placeholder="Name, ingredient or tag"
          value={filter.search}
          onChange={(event) => set({ search: event.target.value })}
        />
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Meal">
          <select className={inputClass} value={filter.meal} onChange={(event) => set({ meal: event.target.value as MealType | "" })}>
            <option value="">Any</option>
            {MEAL_TYPES.map((type) => (
              <option key={type} value={type}>
                {MEAL_TYPE_LABELS[type]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Cuisine">
          <select className={inputClass} value={filter.cuisine} onChange={(event) => set({ cuisine: event.target.value })}>
            <option value="">Any</option>
            {cuisines.map((cuisine) => (
              <option key={cuisine} value={cuisine}>
                {cuisine}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Time">
          <select
            className={inputClass}
            value={filter.maxMinutes ?? ""}
            onChange={(event) => set({ maxMinutes: Number(event.target.value) || null })}
          >
            <option value="">Any</option>
            {TIMES.map((minutes) => (
              <option key={minutes} value={minutes}>
                {minutes} min or less
              </option>
            ))}
          </select>
        </Field>
        <Field label="From">
          <select className={inputClass} value={filter.source} onChange={(event) => set({ source: event.target.value as SourceType | "" })}>
            <option value="">Anywhere</option>
            {(["blog", "youtube"] as const).map((source) => (
              <option key={source} value={source}>
                {SOURCE_LABELS[source]}
              </option>
            ))}
          </select>
        </Field>
      </div>
    </div>
  );
}

export function Library({ initial }: { initial: LibraryState }) {
  const store = useServerState(initial, "/api/library");
  const { cards, aiMock, videoTitlesOnly } = store.value;
  const [filter, setFilter] = useState(NO_FILTER);
  // A cuisine no card has any more (after a delete or edit) stops filtering.
  const known = cards.some((card) => card.cuisine?.toLowerCase() === filter.cuisine.toLowerCase());
  const applied = known ? filter : { ...filter, cuisine: "" };
  const shown = filterCards(cards, applied);

  return (
    <div className="flex flex-col gap-6 pb-32">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold">Library</h1>
        <p className="text-stone-600">Recipe ideas you&apos;ve saved. Cooking steps stay on the original page.</p>
        {aiMock && (
          <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-900">
            No AI key yet, so links are read by a simple placeholder. Check each card.
          </p>
        )}
        {videoTitlesOnly && (
          <p className="text-sm text-stone-600">Without a YouTube key, only a video&apos;s title and channel are read.</p>
        )}
      </div>
      <AddLinks store={store} />
      {cards.length === 0 ? (
        <p className="text-stone-600">Your library is empty. Paste a link above.</p>
      ) : (
        <>
          <Filters cards={cards} filter={applied} onChange={setFilter} />
          <p role="status" className="text-sm text-stone-600">
            {shown.length} of {cards.length} {cards.length === 1 ? "card" : "cards"}
          </p>
          {shown.length === 0 && (
            <div className="flex flex-col items-start gap-3">
              <p className="text-stone-600">No cards match.</p>
              <button type="button" className={buttonClass.secondary} onClick={() => setFilter(NO_FILTER)}>
                Clear search and filters
              </button>
            </div>
          )}
          <ul className="flex flex-col gap-2" aria-label="Recipes">
            {shown.map((card) => (
              <CardRow key={card.id} store={store} card={card} />
            ))}
          </ul>
        </>
      )}
      <Status store={store} />
    </div>
  );
}
