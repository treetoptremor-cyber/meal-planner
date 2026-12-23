"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { RecordView } from "@/components/shell/Record";
import { useNotebook, useSpread } from "@/components/shell/context";
import { ActionBar } from "@/components/shell/ActionBar";
import { Icon } from "@/components/shell/Icons";
import { Dish } from "@/components/Painting";
import type { DishNumber } from "@/art";
import { paintingsFor } from "@/lib/art";
import { Status } from "@/components/Status";
import { buttonClass, Field, inputClass, LoadFailed, Notice, Toggle, PageHead, Tools } from "@/components/ui";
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

const SOURCE_LABELS: Record<SourceType, string> = {
  blog: "Blog",
  youtube: "Video",
  seed: "Starter",
  import: "Imported",
  manual: "Your own",
};
const TIMES = [15, 30, 45, 60];

const RESULT_TEXT: Record<LinkResult["status"], string> = {
  added: "Added",
  unread: "Saved as a blank card",
  already: "Already in your library",
  rejected: "Not added",
};

function Amount({
  item,
  units,
  scale,
}: {
  item: LibraryCard["ingredients"][number];
  units: LibraryState["units"];
  scale: number;
}) {
  if (item.qty === null || item.unit === null) return item.grams ? formatWeight(item.grams * scale, units) : null;
  return formatAmount(item.qty * scale, item.unit, units);
}

function Nutrition({ card }: { card: LibraryCard }) {
  const { macros } = card;
  if (!macros) return null;
  const left = [...macros.unmatched, ...macros.unknownGrams];
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center">
        <h3 className="text-[21px] text-[var(--green)]">Per serving</h3>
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
    <div className="flex flex-col gap-2">
      <Notice>
        {check.reason === "disagree" && (
          <p>The recipe&apos;s keywords and the AI don&apos;t agree. It stays out of your week until you pick.</p>
        )}
        {check.reason === "unsorted" && (
          <p>This recipe came with no keywords or category. It stays out of your week until you say what it is.</p>
        )}
        {check.reason === "no-meal-type" && <p>Nothing says which meal this is for. It stays out of your week until you say.</p>}
      </Notice>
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

function facts(card: LibraryCard) {
  const kcal = card.macros?.totals.kcal;
  return [
    card.creator,
    card.cookMinutes && `${card.cookMinutes} min`,
    card.cuisine,
    isExtraCourse(card.course) && COURSE_LABELS[card.course],
    card.mealTypes.map((type) => MEAL_TYPE_LABELS[type]).join(", "),
    typeof kcal === "number" && `${card.macros!.complete ? "" : "at least "}${Math.round(kcal)} kcal`,
    card.servings && `${card.servings} ${card.servings === 1 ? "serving" : "servings"}`,
  ]
    .filter(Boolean)
    .join(" · ");
}

function CardRow({
  card,
  painting,
  open,
  disabled,
  canEdit,
  select,
}: {
  card: LibraryCard;
  painting: DishNumber;
  open: boolean;
  disabled: boolean;
  canEdit: boolean;
  select: () => void;
}) {
  const status = card.check
    ? canEdit
      ? "Check this one"
      : "Not sorted yet"
    : card.state === "blank"
      ? card.sourceType === "import" || !canEdit
        ? "No ingredients yet"
        : "Blank card · fill it in"
      : card.state === "unread"
        ? "Not read yet"
        : facts(card);
  return (
    <li className="min-w-0 [overflow-wrap:anywhere]">
      <button type="button" className="row" aria-expanded={open} disabled={disabled} onClick={select}>
        <Dish n={painting} size={64} />
        <div className="main">
          <span className="block font-serif text-[21px] leading-tight text-[var(--green)]">{card.title}</span>
          {status && <small>{status}</small>}
        </div>
        <Icon name="next" size={14} />
      </button>
    </li>
  );
}

/** `painting` is the one it had in the list, so opening a recipe never changes its picture. */
type RecordProps = { store: LibraryStore; listed: LibraryCard; painting: DishNumber; edit: boolean; close: () => void };

/** Only fetch a slim card's details when opened. A failed read must not stay on Opening… forever. */
function Recipe({ store, listed, painting, edit, close }: RecordProps) {
  const [fetched, setFetched] = useState<{ of: LibraryCard; card: LibraryCard | null }>();
  const [attempt, setAttempt] = useState(0);
  const { request, ready } = store;
  // Only the owner changes the shared library.
  const { canEdit } = store.value;
  const [view, setView] = useState<"recipe" | "edit" | "lines" | "delete">(edit && canEdit ? "edit" : "recipe");
  const [single, setSingle] = useState(false);
  const notebook = useNotebook();
  const body = notebook?.[notebook.spread ? "right" : "left"].body;
  useEffect(() => {
    body?.scrollTo({ top: 0 });
  }, [body, view, listed.id]);
  useEffect(() => {
    if (!listed.slim || !ready) return;
    let current = true;
    request<{ card: LibraryCard }>("GET", `/api/library/${listed.id}`).then(
      (answer) => current && setFetched({ of: listed, card: answer.card }),
      () => current && setFetched({ of: listed, card: null }),
    );
    return () => {
      current = false;
    };
    // The store creates a new request function on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listed, ready, attempt]);
  const card = listed.slim ? (fetched?.of === listed ? fetched.card : undefined) : listed;
  // Imported ingredients wait for the first open so thousands never get looked up at once.
  const lookedUp = useRef(false);
  const due = !store.disabled && card?.sourceType === "import" && card.state === "read" && card.needsLookup && !card.macros;
  useEffect(() => {
    if (!due || lookedUp.current) return;
    lookedUp.current = true;
    void store.send("POST", `/api/library/${listed.id}/nutrition`, undefined, "Looking up foods…");
    // Once per card.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [due]);

  // With two pages the library is beside, so there is nothing to go back to. The gap keeps
  // the other action where it was.
  const spread = useSpread();
  const back = spread ? <span /> : (
    <button type="button" className="link" onClick={close}>
      Back to Library
    </button>
  );
  if (!card)
    return (
      <>
        <PageHead kicker="Recipe library" title={listed.title} dish={painting} />
        {card === null ? (
          <LoadFailed
            what="This recipe"
            disabled={store.disabled}
            onRetry={() => {
              setFetched(undefined);
              setAttempt(attempt + 1);
            }}
          />
        ) : (
          <p role="status">Opening…</p>
        )}
        {!spread && <ActionBar>{back}</ActionBar>}
      </>
    );
  if (view === "edit" && canEdit) return <CardEditor store={store} card={card} onClose={() => setView("recipe")} />;
  const blank = card.state === "blank";
  const importedBlank = blank && card.sourceType === "import";
  const unread = card.state === "unread" || (blank && !importedBlank);
  const lines = [...new Set(card.ingredients.flatMap((item) => item.line ?? []).concat(card.lines))];
  const title =
    view === "delete"
      ? "Delete"
      : view === "lines"
        ? "Original lines"
        : card.check && canEdit
          ? "Check this one"
          : importedBlank && canEdit
            ? "Blank card · fill it in"
            : unread
              ? "Not read yet"
              : single
                ? "For one serving"
                : card.title;
  const scale = single ? 1 : (card.servings ?? 1);
  const editButton = canEdit && (
    <button
      type="button"
      className={card.check ? buttonClass.primary : "link"}
      disabled={store.disabled}
      onClick={() => setView("edit")}
    >
      Edit
    </button>
  );
  const source = card.sourceUrl && (
    <a href={card.sourceUrl} target="_blank" rel="noopener noreferrer" className={buttonClass.primary}>
      {card.sourceType === "youtube" ? "Watch the video" : "Open the recipe"}
    </a>
  );
  return (
    <>
      <PageHead kicker="Recipe library" title={title} dish={painting} />
      <div className="flex flex-col gap-3 [overflow-wrap:anywhere]">
        {title !== card.title && view !== "lines" && <h2 className="text-[21px]">{card.title}</h2>}
        {view === "lines" ? (
          <>
            <ul aria-label="Original lines">
              {lines.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
            {card.partial && <Notice>The ingredient list may be incomplete. Check the source.</Notice>}
            <button type="button" className="row justify-between" onClick={() => setView("recipe")}>
              As the recipe lists them <Icon name="next" size={14} />
            </button>
          </>
        ) : (
          <>
            {view !== "delete" && (
              <>
                {card.summary && <p>{card.summary}</p>}
                {facts(card) && <p className="quiet">{facts(card)}</p>}
                {blank && !canEdit && <Notice>No ingredients yet. Your week uses it once it has them.</Notice>}
                {importedBlank && canEdit && (
                  <Notice>No ingredients yet. Open the recipe and use the save button, or import a file that has them.</Notice>
                )}
                {blank && !importedBlank && canEdit && (
                  <Notice>Couldn&apos;t read this link: {card.readProblem ?? "No ingredients yet."}</Notice>
                )}
                {card.state === "unread" && (
                  <Notice>
                    {(canEdit && card.readProblem) || "The AI hasn't read this recipe yet."} Your week uses it once it has been read.
                  </Notice>
                )}
                {card.check &&
                  (canEdit ? (
                    <Check store={store} card={card} />
                  ) : (
                    <Notice>This recipe hasn&apos;t been sorted yet. It stays out of your week until it has.</Notice>
                  ))}
                {card.partial && <Notice>The ingredient list may be incomplete. Check the source.</Notice>}
                {unread && canEdit && (
                  <Link className="link" href="/library/save-button">
                    Set up the save button
                  </Link>
                )}
                {importedBlank && canEdit && (
                  <Link className="row justify-between" href="/library/import">
                    Import a file <Icon name="next" size={14} />
                  </Link>
                )}
                {card.ingredients.length > 0 && card.servings !== null && (
                  <div className="flex flex-wrap gap-2">
                    <Toggle pressed={!single} onClick={() => setSingle(false)}>
                      As the recipe lists them
                    </Toggle>
                    <Toggle pressed={single} onClick={() => setSingle(true)}>
                      For one serving
                    </Toggle>
                  </div>
                )}
                {card.ingredients.length > 0 && !card.servings && <h3>For one serving</h3>}
                {card.state === "unread" && (
                  <ul aria-label="Ingredient lines">
                    {lines.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                )}
              </>
            )}
            {card.ingredients.length > 0 && (
              <ul aria-label="Ingredients">
                {card.ingredients.map((item, index) => (
                  <li key={index} className="row">
                    <span className="main first-letter:uppercase">{item.name}</span>
                    <span className="qty">
                      <Amount item={item} scale={scale} units={store.value.units} />
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {view === "delete" && canEdit ? (
              <div className="flex flex-col items-start">
                <button
                  type="button"
                  className="link danger"
                  disabled={store.disabled}
                  onClick={() => void store.send("DELETE", `/api/library/${card.id}`, undefined, "Deleting…", close)}
                >
                  Tap again to delete
                </button>
                <button type="button" className="link" onClick={() => setView("recipe")}>
                  Cancel
                </button>
              </div>
            ) : (
              <>
                <Nutrition card={card} />
                {lines.length > 0 && (
                  <button type="button" className="row justify-between" onClick={() => setView("lines")}>
                    Original lines <Icon name="next" size={14} />
                  </button>
                )}
                {card.tags.length > 0 && <p className="quiet">Tags: {card.tags.join(", ")}</p>}
                {card.note && <p className="whitespace-pre-line">Note: {card.note}</p>}
                <Tools>
                  {card.needsLookup && (
                    <button
                      type="button"
                      className="link"
                      disabled={store.disabled}
                      onClick={() => void store.send("POST", `/api/library/${card.id}/nutrition`, undefined, "Looking up foods…")}
                    >
                      Look up nutrition
                    </button>
                  )}
                  {unread && canEdit && (
                    <button
                      type="button"
                      className="link"
                      disabled={store.disabled}
                      onClick={() => void store.send("POST", `/api/library/${card.id}/read`, undefined, "Reading the recipe…")}
                    >
                      {blank ? "Read the link again" : "Read again"}
                    </button>
                  )}
                  {source && !card.check && editButton}
                  {canEdit && (
                    <button type="button" className="link danger" disabled={store.disabled} onClick={() => setView("delete")}>
                      Delete
                    </button>
                  )}
                </Tools>
              </>
            )}
          </>
        )}
      </div>
      <ActionBar>
        {back}
        {view !== "delete" && (canEdit && (card.check || !source) ? editButton : source)}
      </ActionBar>
    </>
  );
}

function AddLinks({ store, close }: { store: LibraryStore; close: () => void }) {
  const spread = useSpread();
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
      <PageHead kicker="Recipe library" title="Add recipes by link" dish={3} />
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
      {store.value.aiMock && <Notice>No AI key yet, so links are read by a simple placeholder. Check each card.</Notice>}
      {store.value.videoTitlesOnly && (
        <p className="quiet">Without a YouTube key, only a video&apos;s title and channel are read.</p>
      )}
      <Link href="/library/save-button" className="row justify-between">
        Set up the save button <Icon name="next" size={14} />
      </Link>
      <Link href="/library/import" className="row justify-between">
        Import a file <Icon name="next" size={14} />
      </Link>
      {!spread && (
        <ActionBar>
          <button type="button" className="link" onClick={close}>
            Back to Library
          </button>
        </ActionBar>
      )}
    </form>
  );
}

/** How many cards are drawn before "Show more": a library can hold thousands. */
const PAGE = 100;

function Filters({
  cards,
  filter,
  onChange,
  full,
  canEdit,
}: {
  cards: LibraryCard[];
  canEdit: boolean;
  full: boolean;
  filter: CardFilter;
  onChange: (filter: CardFilter) => void;
}) {
  const set = (patch: Partial<CardFilter>) => onChange({ ...filter, ...patch });
  const cuisines = [
    ...new Map(cards.flatMap((card) => (card.cuisine ? [[card.cuisine.toLowerCase(), card.cuisine]] : []))).values(),
  ].sort((a, b) => a.localeCompare(b));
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
      {full && (
        <>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Meal">
              <select
                className={inputClass}
                value={filter.meal}
                onChange={(event) => set({ meal: event.target.value as MealType | "" })}
              >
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
              <select
                className={inputClass}
                value={filter.source}
                onChange={(event) => set({ source: event.target.value as SourceType | "" })}
              >
                <option value="">Anywhere</option>
                {(["blog", "youtube", "import"] as const).map((source) => (
                  <option key={source} value={source}>
                    {SOURCE_LABELS[source]}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <div className="flex flex-wrap gap-2">
            <Toggle pressed={!filter.kind} onClick={() => set({ kind: "" })}>
              All
            </Toggle>
            <Toggle pressed={filter.kind === "main"} onClick={() => set({ kind: "main" })}>
              Mains
            </Toggle>
            <Toggle pressed={!!filter.kind && filter.kind !== "main"} onClick={() => set({ kind: "extras" })}>
              Extras
            </Toggle>
          </div>
          {!!filter.kind && filter.kind !== "main" && (
            <Field label="Kind of extra">
              <select
                className={inputClass}
                value={filter.kind}
                onChange={(event) => set({ kind: event.target.value as CardFilter["kind"] })}
              >
                <option value="extras">All extras</option>
                {COURSES.filter(isExtraCourse).map((course) => (
                  <option key={course} value={course}>
                    {COURSE_LABELS[course]}
                  </option>
                ))}
              </select>
            </Field>
          )}
        </>
      )}
      {canEdit && (checks > 0 || filter.check) && (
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
  const { cards, reading, canEdit } = store.value;
  const [filter, setFilter] = useState(NO_FILTER);
  const [filters, setFilters] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const [choice, choose] = useState<number | "add" | undefined>(focus?.id);
  const notebook = useNotebook();
  const spread = Boolean(notebook?.spread);
  useImportAnswers(store);
  const known = cards.some((card) => card.cuisine?.toLowerCase() === filter.cuisine.toLowerCase());
  const applied = known ? filter : { ...filter, cuisine: "" };
  const matching = filterCards(cards, applied);
  const shown = matching.filter((card, index) => index < limit || card.id === focus?.id);
  const paintings = paintingsFor(shown.map((card) => card.painting));
  const selected = shown.find((card) => card.id === choice) ?? (spread ? shown[0] : undefined);
  const add = canEdit && (choice === "add" || (spread && !cards.length));
  const showRecord = spread || !!selected || add;
  const close = () => choose(undefined);
  const clear = () => {
    setFilter(NO_FILTER);
    close();
  };
  const addButton = (
    <button type="button" className={cards.length ? buttonClass.primary : "row justify-between"} onClick={() => choose("add")}>
      Add recipes by link{!cards.length && <Icon name="next" size={14} />}
    </button>
  );
  const setup = (
    <Link href="/library/save-button" className={cards.length ? "link" : "row justify-between"}>
      Set up the save button{!cards.length && <Icon name="next" size={14} />}
    </Link>
  );
  const upload = (
    <Link href="/library/import" className={cards.length ? "link" : "row justify-between"}>
      Import a file{!cards.length && <Icon name="next" size={14} />}
    </Link>
  );
  const left = notebook?.left.body;
  useEffect(() => {
    if (!spread) left?.scrollTo({ top: 0 });
  }, [left, spread, choice, filters]);
  return (
    <>
      {(spread || !showRecord) && (
        <div className="record-view">
          <PageHead
            kicker={cards.length && !filters ? "Your kitchen" : "Recipe library"}
            title={!cards.length ? "Library" : filters ? "Search and filters" : "Recipe library"}
            dish={filters || !cards.length ? 3 : 4}
          />
          {reading && (
            <p className="quiet">The AI is reading recipes from a file you imported. They appear as they&apos;re ready.</p>
          )}
          {!cards.length ? (
            <>
              <p className="mb-3">
                {canEdit ? "Recipe ideas you've saved." : "Recipe ideas to plan with."} Cooking steps stay on the original page.
              </p>
              {canEdit ? (
                <>
                  <Notice>Your library is empty. Paste a link to get started.</Notice>
                  {addButton}
                  {upload}
                  {setup}
                </>
              ) : (
                <Notice>The library is empty for now.</Notice>
              )}
            </>
          ) : (
            <>
              <Filters
                cards={cards}
                filter={applied}
                full={filters}
                canEdit={canEdit}
                onChange={(next) => {
                  setFilter(next);
                  setLimit(PAGE);
                  close();
                }}
              />
              {filters ? (
                <p role="status" className="quiet mt-3">
                  {matching.length} of {cards.length} {cards.length === 1 ? "card" : "cards"}
                </p>
              ) : (
                <Tools>
                  <button type="button" className="link" onClick={() => setFilters(true)}>
                    Meal · Cuisine · Time
                  </button>
                  {canEdit && setup}
                </Tools>
              )}
              {!matching.length && (
                <>
                  <Notice>No cards match.</Notice>
                  <button type="button" className="link" onClick={clear}>
                    Clear search and filters
                  </button>
                </>
              )}
              <ul className="rows" aria-label="Recipes">
                {shown.map((card, index) => (
                  <CardRow
                    painting={paintings[index]}
                    key={card.id}
                    card={card}
                    disabled={store.disabled}
                    canEdit={canEdit}
                    open={!add && selected?.id === card.id}
                    select={() => choose(card.id)}
                  />
                ))}
              </ul>
              {matching.length > shown.length && (
                <button type="button" className="link" onClick={() => setLimit(limit + PAGE)}>
                  Show more
                </button>
              )}
              {(filters || canEdit) && (
                <ActionBar>
                  {filters ? (
                    <button type="button" className="link" onClick={() => setFilters(false)}>
                      Back to Library
                    </button>
                  ) : (
                    <>
                      {upload}
                      {addButton}
                    </>
                  )}
                </ActionBar>
              )}
            </>
          )}
        </div>
      )}
      <RecordView open={showRecord} title={add ? "Add recipes by link" : (selected?.title ?? "Recipe library")} heading={false}>
        <div className="record-view">
          {add ? (
            <AddLinks store={store} close={close} />
          ) : selected ? (
            <Recipe
              key={selected.id}
              listed={selected}
              painting={paintings[shown.indexOf(selected)]}
              store={store}
              edit={selected.id === focus?.id && focus.edit}
              close={close}
            />
          ) : (
            <>
              <PageHead kicker="Recipe library" title={cards.length ? "No recipes match" : "No recipes yet"} dish={3} />
              {cards.length > 0 && (
                <button type="button" className={buttonClass.primary} onClick={clear}>
                  Show every recipe
                </button>
              )}
            </>
          )}
          <Status store={store} />
        </div>
      </RecordView>
      {!showRecord && <Status store={store} />}
    </>
  );
}
