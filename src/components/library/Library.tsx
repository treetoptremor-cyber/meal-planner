"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { RecordList, RecordView, useRecord } from "@/components/shell/Record";
import { Status } from "@/components/Status";
import { buttonClass, ConfirmButton, Field, inputClass, Toggle, PageHead } from "@/components/ui";
import { useServerState } from "@/components/useServerState";
import { filterCards, NO_FILTER, type CardFilter } from "@/lib/library/filter";
import {
  COURSE_LABELS,
  COURSES,
  isExtraCourse,
  LIBRARY_LIMITS,
  MEAL_TYPE_LABELS,
  MEAL_TYPES,
  type LibraryCard,
  type LibraryState,
  type LinkResult,
  type MealType,
  type Sorting,
  type SourceType,
} from "@/lib/library/types";
import { UsdaNote } from "@/components/nutrition/UsdaNote";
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
      <div className="flex items-center">
        <h3 className="font-semibold">Per serving</h3>
        {macros.totals.kcal !== null && <UsdaNote />}
      </div>
      <p>{macros.totals.kcal === null ? "No nutrition values yet." : describePer100g(macros.totals)}</p>
      {left.length > 0 && <p className="text-sm text-amber-800">Not counted: {left.join(", ")}.</p>}
      {macros.incomplete.length > 0 && (
        <p className="text-sm text-amber-800">Too low for {macros.incomplete.join(", ")}: some foods lack a value.</p>
      )}
    </div>
  );
}

function sortingText({ course, mealTypes }: Sorting): string {
  const meals = mealTypes.map((type) => MEAL_TYPE_LABELS[type].toLowerCase()).join(" or ");
  if (!course && !meals) return "no answer";
  if (!course) return `for ${meals}`;
  return meals ? `${COURSE_LABELS[course]}, for ${meals}` : COURSE_LABELS[course];
}

/** Whether taking this answer would take the card off Check these. */
const settles = (answer: Sorting, other: Sorting, card: LibraryCard) => {
  const course = answer.course ?? other.course ?? card.course;
  const mealTypes = answer.mealTypes.length ? answer.mealTypes : other.mealTypes.length ? other.mealTypes : card.mealTypes;
  return isExtraCourse(course) || mealTypes.some((type) => type === "breakfast" || type === "lunch" || type === "dinner");
};

/** A card on the Check these list: both answers, and the user picks. */
function Check({ store, card }: { store: LibraryStore; card: LibraryCard }) {
  const check = card.check!;
  const use = (which: "keywords" | "ai") => void store.send("POST", `/api/library/${card.id}/check`, { use: which });
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-900">
      <h3 className="font-semibold">Check this one</h3>
      {check.reason === "disagree" && <p>The recipe&apos;s keywords and the AI don&apos;t agree. It stays out of your week until you pick.</p>}
      {check.reason === "unsorted" && <p>This recipe came with no keywords or category. It stays out of your week until you say what it is.</p>}
      {check.reason === "no-meal-type" && <p>Nothing says which meal this is for. It stays out of your week until you say.</p>}
      <p className="text-sm">
        {check.reason !== "unsorted" && (
          <>
            Keywords: {sortingText(check.keywords)}
            <br />
          </>
        )}
        AI: {sortingText(check.ai)}
      </p>
      <div className="flex flex-wrap gap-2">
        {check.reason !== "unsorted" && settles(check.keywords, check.ai, card) && (
          <button type="button" className={buttonClass.secondary} disabled={store.disabled} onClick={() => use("keywords")}>
            Use the keywords
          </button>
        )}
        {(check.ai.course !== null || check.ai.mealTypes.length > 0) && settles(check.ai, check.keywords, card) && (
          <button type="button" className={buttonClass.secondary} disabled={store.disabled} onClick={() => use("ai")}>
            Use the AI&apos;s answer
          </button>
        )}
      </div>
      <p className="text-sm">Or tap Edit and choose the kind and the meals yourself.</p>
    </div>
  );
}

/** A card with every detail: slim cards from a big library are fetched when they are opened. */
function useFullCard(store: LibraryStore, card: LibraryCard, open: boolean) {
  const [fetched, setFetched] = useState<{ of: LibraryCard; card: LibraryCard } | null>(null);
  const { request } = store;
  useEffect(() => {
    if (!open || !card.slim) return;
    let current = true;
    request<{ card: LibraryCard }>("GET", `/api/library/${card.id}`).then(
      (answer) => current && setFetched({ of: card, card: answer.card }),
      () => {},
    );
    return () => {
      current = false;
    };
    // `request` is remade on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, card]);
  if (!card.slim) return card;
  return fetched?.of === card ? fetched.card : null;
}

function CardRow({
  store,
  card: listed,
  focus,
}: {
  store: LibraryStore;
  card: LibraryCard;
  /** The page was opened on this card. */
  focus?: "open" | "edit";
}) {
  const [open, setOpen] = useRecord(String(listed.id), Boolean(focus));
  const [editing, setEditing] = useState(focus === "edit");
  const row = useRef<HTMLLIElement>(null);
  const full = useFullCard(store, listed, open);
  const card = full ?? listed;
  const kcal = card.macros?.totals.kcal;
  const facts = [
    card.creator,
    card.cookMinutes && `${card.cookMinutes} min`,
    card.cuisine,
    isExtraCourse(card.course) && COURSE_LABELS[card.course],
    card.mealTypes.map((type) => MEAL_TYPE_LABELS[type]).join(", "),
    typeof kcal === "number" && `${card.macros!.complete ? "" : "at least "}${Math.round(kcal)} kcal`,
  ].filter(Boolean);
  const blank = card.state === "blank" && card.readProblem;

  useEffect(() => {
    if (focus) row.current?.scrollIntoView({ block: "start" });
  }, [focus]);

  // An imported recipe's foods wait until it is first opened, so thousands don't all look up at once.
  const lookedUp = useRef(false);
  const due = open && !store.disabled && card.sourceType === "import" && card.state === "read" && card.needsLookup && !card.macros && !card.slim;
  useEffect(() => {
    if (!due || lookedUp.current) return;
    lookedUp.current = true;
    void store.send("POST", `/api/library/${card.id}/nutrition`, undefined, "Looking up foods…");
    // Once per card.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [due]);

  return (
    <li ref={row} className="min-w-0 scroll-mt-4 rounded-lg border border-stone-300 bg-white p-3 [overflow-wrap:anywhere]">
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
        {blank && (
          <span className="text-sm text-amber-800">{card.sourceType === "import" ? "No ingredients yet" : "Blank card · fill it in"}</span>
        )}
        {card.state === "unread" && <span className="text-sm text-amber-800">Not read yet</span>}
        {card.check && <span className="text-sm text-amber-800">Check this one</span>}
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

      <RecordView open={open} title={card.title}>
      {!full && <p className="border-t border-stone-200 pt-3 text-stone-600">Opening…</p>}
      {full && !editing && (
        <div className="flex flex-col gap-3 border-t border-stone-200 pt-3">
          {blank &&
            (card.sourceType === "import" ? (
              <p className="text-amber-900">
                No ingredients yet. Open the recipe and use the save button, or import a file that has them.
              </p>
            ) : (
              <p className="text-amber-900">Couldn&apos;t read this link: {card.readProblem}</p>
            ))}
          {card.state === "unread" && (
            <p className="text-amber-900">
              {card.readProblem ?? "The AI hasn't read this recipe yet."} Your week uses it once it has been read.
            </p>
          )}
          {card.check && <Check store={store} card={card} />}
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
              {card.ingredients.some((item) => item.line) && (
                <details className="text-sm text-stone-600">
                  <summary className="min-h-11 content-center">As the recipe lists them</summary>
                  <ul aria-label="Original lines" className="flex flex-col gap-1">
                    {[...new Set(card.ingredients.flatMap((item) => item.line ?? []))].map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          ) : card.state === "unread" ? (
            <div>
              <h3 className="font-semibold">As the recipe lists them</h3>
              <ul aria-label="Ingredient lines" className="flex flex-col gap-1">
                {card.lines.map((line, index) => (
                  <li key={index}>{line}</li>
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
            {card.state === "unread" && (
              <button
                type="button"
                className={buttonClass.secondary}
                disabled={store.disabled}
                onClick={() => void store.send("POST", `/api/library/${card.id}/read`, undefined, "Reading the recipe…")}
              >
                Read again
              </button>
            )}
            {blank && card.sourceType !== "import" && (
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
      {full && editing && <CardEditor store={store} card={full} onClose={() => setEditing(false)} />}
      </RecordView>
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

/** How many cards are drawn before "Show more": a library can hold thousands. */
const PAGE = 100;

function Filters({ cards, filter, onChange }: { cards: LibraryCard[]; filter: CardFilter; onChange: (filter: CardFilter) => void }) {
  const set = (patch: Partial<CardFilter>) => onChange({ ...filter, ...patch });
  const cuisines = [...new Map(cards.flatMap((card) => (card.cuisine ? [[card.cuisine.toLowerCase(), card.cuisine]] : []))).values()].sort(
    (a, b) => a.localeCompare(b),
  );
  const checks = cards.filter((card) => card.check).length;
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
            {(["blog", "youtube", "import"] as const).map((source) => (
              <option key={source} value={source}>
                {SOURCE_LABELS[source]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Kind">
          <select className={inputClass} value={filter.kind} onChange={(event) => set({ kind: event.target.value as CardFilter["kind"] })}>
            <option value="">All</option>
            <option value="main">Mains</option>
            <option value="extras">Extras</option>
            {COURSES.filter(isExtraCourse).map((course) => (
              <option key={course} value={course}>
                {`Extras: ${COURSE_LABELS[course].toLowerCase()}`}
              </option>
            ))}
          </select>
        </Field>
      </div>
      {(checks > 0 || filter.check) && (
        <div className="flex">
          <Toggle pressed={filter.check} onClick={() => set({ check: !filter.check })}>
            {`Check these (${checks})`}
          </Toggle>
        </div>
      )}
    </div>
  );
}

/** While a file's AI read is out with the provider, looks for its answers and shows them. */
function useImportAnswers(store: LibraryStore) {
  const reading = store.value.reading;
  const { request, accept } = store;
  useEffect(() => {
    if (!reading) return;
    let current = true;
    let timer: ReturnType<typeof setTimeout>;
    const look = async () => {
      try {
        const found = await request<{ waiting: number; changed: boolean }>("POST", "/api/import/collect");
        if (!current) return;
        if (found.changed || !found.waiting) {
          const next = await request<LibraryState>("GET", "/api/library");
          if (current) accept(next);
        }
      } catch {
        // Looked at again shortly.
      }
      if (current) timer = setTimeout(look, 15_000);
    };
    timer = setTimeout(look, 500);
    return () => {
      current = false;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reading]);
}

export function Library({ initial, focus }: { initial: LibraryState; focus?: { id: number; edit: boolean } }) {
  const store = useServerState(initial, "/api/library");
  const { cards, aiMock, videoTitlesOnly, reading } = store.value;
  const [filter, setFilter] = useState(NO_FILTER);
  const [limit, setLimit] = useState(PAGE);
  useImportAnswers(store);
  // A cuisine no card has any more (after a delete or edit) stops filtering.
  const known = cards.some((card) => card.cuisine?.toLowerCase() === filter.cuisine.toLowerCase());
  const applied = known ? filter : { ...filter, cuisine: "" };
  const matching = filterCards(cards, applied);
  // The card the page was opened on is drawn even if it is far down the list.
  const shown = matching.filter((card, index) => index < limit || card.id === focus?.id);

  return (
    <div className="flex flex-col gap-6 pb-4">
      <div className="flex flex-col gap-2">
        <PageHead kicker="Recipe ideas" title="Library" dish={6} />
        <p className="text-stone-600">Recipe ideas you&apos;ve saved. Cooking steps stay on the original page.</p>
        {aiMock && (
          <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-900">
            No AI key yet, so links are read by a simple placeholder. Check each card.
          </p>
        )}
        {videoTitlesOnly && (
          <p className="text-sm text-stone-600">Without a YouTube key, only a video&apos;s title and channel are read.</p>
        )}
        {reading && <p className="text-sm text-stone-600">The AI is reading recipes from a file you imported. They appear as they&apos;re ready.</p>}
        <div className="flex flex-wrap gap-2">
          <Link href="/library/save-button" className={`${buttonClass.secondary} inline-flex items-center`}>
            Set up the save button
          </Link>
          <Link href="/library/import" className={`${buttonClass.secondary} inline-flex items-center`}>
            Import a file
          </Link>
        </div>
      </div>
      <AddLinks store={store} />
      {cards.length === 0 ? (
        <RecordList
          title="Recipe library"
          firstId={null}
          empty={
            <div className="flex flex-col items-start gap-3">
              <h2 className="text-[22px]">Start your library</h2>
              <p className="text-stone-600">Paste a link to a recipe, and it becomes a card you can open here.</p>
              <button
                type="button"
                className={buttonClass.primary}
                onClick={() => document.querySelector<HTMLElement>("textarea")?.focus()}
              >
                Add recipes by link
              </button>
            </div>
          }
        >
          <p className="text-stone-600">Your library is empty. Paste a link above.</p>
        </RecordList>
      ) : (
        <>
          <Filters
            cards={cards}
            filter={applied}
            onChange={(next) => {
              setFilter(next);
              setLimit(PAGE);
            }}
          />
          <p role="status" className="text-sm text-stone-600">
            {matching.length} of {cards.length} {cards.length === 1 ? "card" : "cards"}
          </p>
          {matching.length === 0 && (
            <div className="flex flex-col items-start gap-3">
              <p className="text-stone-600">No cards match.</p>
              <button type="button" className={buttonClass.secondary} onClick={() => setFilter(NO_FILTER)}>
                Clear search and filters
              </button>
            </div>
          )}
          <RecordList
            title="Recipe library"
            firstId={shown[0] ? String(shown[0].id) : null}
            initialId={focus ? String(focus.id) : undefined}
            empty={
              <div className="flex flex-col items-start gap-3">
                <h2 className="text-[22px]">No recipes match</h2>
                <p className="text-stone-600">Nothing in your library fits this search and these filters.</p>
                <button type="button" className={buttonClass.primary} onClick={() => setFilter(NO_FILTER)}>
                  Show every recipe
                </button>
              </div>
            }
          >
            <ul className="flex flex-col gap-2" aria-label="Recipes">
              {shown.map((card) => (
                <CardRow
                  key={card.id}
                  store={store}
                  card={card}
                  focus={card.id === focus?.id ? (focus.edit ? "edit" : "open") : undefined}
                />
              ))}
            </ul>
          </RecordList>
          {matching.length > shown.length && (
            <button type="button" className={buttonClass.secondary} onClick={() => setLimit(limit + PAGE)}>
              Show more
            </button>
          )}
        </>
      )}
      <Status store={store} />
    </div>
  );
}
