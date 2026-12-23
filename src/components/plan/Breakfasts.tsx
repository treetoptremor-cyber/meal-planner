"use client";

import { readNumber } from "@/lib/number-input";
import { useRef, useState, type ReactNode } from "react";
import { ActionBar } from "@/components/shell/ActionBar";
import { Icon } from "@/components/shell/Icons";
import { Dish } from "@/components/Painting";
import { paintingsFor } from "@/lib/art";
import type { PlanState } from "@/lib/plan/types";
import { dayName } from "@/lib/plan/week";
import { Status } from "@/components/Status";
import { buttonClass, Field, focusFirstInvalid, inputClass, LoadFailed, Notice, PageHead, Toggle, without } from "@/components/ui";
import { useServerState } from "@/components/useServerState";
import type { BreakfastsState } from "@/lib/breakfast/store";
import { BREAKFAST_LIMITS, type BreakfastChoice, type BreakfastDraft } from "@/lib/breakfast/types";
import { isWeightUnit, gramsFor } from "@/lib/pantry/amounts";
import { PANTRY_LIMITS, UNITS, type Unit } from "@/lib/pantry/types";

export function useBreakfasts() {
  return useServerState<BreakfastsState | null>(null, "/api/breakfasts");
}
export type BreakfastStore = ReturnType<typeof useBreakfasts>;

// Editable text, so inputs can hold half-typed values.
interface Row {
  key: number;
  name: string;
  qty: string;
  unit: Unit;
  grams: string;
  query: string;
}
interface Review {
  key: number;
  title: string;
  breaks: string[];
  rows: Row[];
}

let keys = 0;
const text = (value: number | null) => (value === null ? "" : String(value));

const reviewOf = (draft: BreakfastDraft): Review => ({
  key: ++keys,
  title: draft.title,
  breaks: draft.breaks,
  rows: draft.ingredients.map((item) => ({
    key: ++keys,
    name: item.name,
    qty: text(item.qty),
    unit: item.unit ?? "item",
    grams: text(item.grams),
    query: item.query,
  })),
});

/** A message for each field that is wrong, by the field's key. */
type Problems = Record<string, string>;

function draftAmount(row: Row) {
  const qty = readNumber(row.qty, { what: "an amount" });
  if (!isWeightUnit(row.unit) || !row.qty.trim()) return row.grams;
  return "value" in qty ? text(gramsFor({ qty: qty.value, unit: row.unit })) : "";
}

/** What to save, or every field that is wrong. */
function draftsOf(reviews: Review[]): { drafts: Omit<BreakfastDraft, "breaks">[] } | { problems: Problems } {
  const drafts: Omit<BreakfastDraft, "breaks">[] = [];
  const problems: Problems = {};
  reviews.forEach((review, number) => {
    const title = review.title.trim();
    const label = title || `breakfast ${number + 1}`;
    if (!title) problems[`title-${review.key}`] = "Give every breakfast a name.";
    const ingredients: BreakfastDraft["ingredients"] = [];
    let filled = 0;
    for (const row of review.rows) {
      const name = row.name.trim();
      if (!name && !row.qty.trim() && !row.grams.trim()) continue;
      filled++;
      if (!name) problems[`name-${row.key}`] = `Every ingredient of ${label} needs a name.`;
      const qty = row.qty.trim() ? readNumber(row.qty, { what: "an amount" }) : { value: null };
      if ("error" in qty) problems[`qty-${row.key}`] = qty.error;
      const weight = draftAmount(row);
      const grams = weight.trim() ? readNumber(weight, { what: "the weight in grams" }) : { value: null };
      if ("error" in grams) problems[`grams-${row.key}`] = grams.error;
      if (name && "value" in qty && "value" in grams) {
        ingredients.push({
          name,
          qty: qty.value,
          unit: qty.value === null ? null : row.unit,
          grams: grams.value,
          query: row.query,
        });
      }
    }
    if (!filled) {
      const field = review.rows.length ? `name-${review.rows[0].key}` : `title-${review.key}`;
      problems[field] ??= `${title || `Breakfast ${number + 1}`} needs at least one ingredient.`;
    }
    drafts.push({ title, cuisine: null, ingredients });
  });
  return Object.keys(problems).length ? { problems } : { drafts };
}

function Actions({ sheet, children }: { sheet?: boolean; children: ReactNode }) {
  return sheet ? (
    <div className="flex items-center justify-between gap-3">{children}</div>
  ) : (
    <ActionBar>{children}</ActionBar>
  );
}

function ReviewForm({
  store,
  reviews,
  setReviews,
  onSave,
  onCancel,
  saveLabel,
  sheet,
}: {
  store: BreakfastStore;
  reviews: Review[];
  setReviews: (reviews: Review[]) => void;
  onSave: (drafts: Omit<BreakfastDraft, "breaks">[]) => void;
  onCancel: () => void;
  saveLabel: string;
  sheet?: boolean;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [problems, setProblems] = useState<Problems>({});
  const error = (field: string) => problems[field] ?? null;
  const clear = (...fields: string[]) => setProblems((now) => fields.reduce((left, field) => without(left, field), now));
  const rowFields = (key: number) => [`name-${key}`, `qty-${key}`, `grams-${key}`];

  const change = (key: number, patch: Partial<Review>) =>
    setReviews(reviews.map((review) => (review.key === key ? { ...review, ...patch } : review)));
  const changeRow = (review: Review, key: number, patch: Partial<Row>) =>
    change(review.key, { rows: review.rows.map((row) => (row.key === key ? { ...row, ...patch } : row)) });

  function save() {
    const read = draftsOf(reviews);
    if ("problems" in read) {
      setProblems(read.problems);
      setTimeout(() => focusFirstInvalid(root.current), 0);
      return;
    }
    setProblems({});
    onSave(read.drafts);
  }

  return (
    <div
      ref={root}
      className="flex flex-col gap-3"
      role="region"
      aria-label="Review your breakfasts"
    >
      {!sheet && <PageHead kicker="This Week" title="Review breakfasts" dish={1} />}
      <p className="text-sm text-stone-600">
        Check these. The amounts are for one serving. Nothing is saved until you tap {saveLabel}.
      </p>
      {reviews.map((review, number) => (
        <fieldset key={review.key} className="flex min-w-0 flex-col gap-2 rounded-lg border border-stone-300 p-3">
          <legend className="sr-only">Breakfast {number + 1}</legend>
          <Field label="Breakfast" error={error(`title-${review.key}`)}>
            <input
              className={inputClass}
              aria-label={`Breakfast ${number + 1} name`}
              value={review.title}
              maxLength={120}
              onChange={(event) => { change(review.key, { title: event.target.value }); clear(`title-${review.key}`); }}
            />
          </Field>
          {review.breaks.length > 0 && (
            <p className="text-sm text-red-700">
              Not safe for {[...new Set(review.breaks.map((line) => line.split(":")[0]))].join(" and ")}: it won&apos;t be
              planned on mornings they eat.
            </p>
          )}
          {review.rows.map((row, index) => (
            <div key={row.key} className="flex flex-col gap-2 rounded-lg border border-stone-200 p-2">
              <Field label="Name" error={error(`name-${row.key}`)}>
                <input
                  className={inputClass}
                  aria-label={`Breakfast ${number + 1} ingredient ${index + 1} name`}
                  placeholder="Ingredient"
                  value={row.name}
                  maxLength={PANTRY_LIMITS.nameLength}
                  onChange={(event) => { changeRow(review, row.key, { name: event.target.value }); clear(`name-${row.key}`); }}
                />
              </Field>
              <div className="grid grid-cols-3 gap-2">
                <Field label="Amount" error={error(`qty-${row.key}`)}>
                  <input
                    className={inputClass}
                    aria-label={`Breakfast ${number + 1} ingredient ${index + 1} amount`}
                    placeholder="Amount"
                    inputMode="decimal"
                    value={row.qty}
                    onChange={(event) => {
                      changeRow(review, row.key, { qty: event.target.value });
                      clear(`qty-${row.key}`, `grams-${row.key}`);
                    }}
                  />
                </Field>
                <Field label="Unit">
                  <select
                    className={inputClass}
                    aria-label={`Breakfast ${number + 1} ingredient ${index + 1} unit`}
                    value={row.unit}
                    onChange={(event) => {
                      changeRow(review, row.key, { unit: event.target.value as Unit });
                      clear(`qty-${row.key}`, `grams-${row.key}`);
                    }}
                  >
                    {UNITS.map((unit) => (
                      <option key={unit} value={unit}>
                        {unit}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Grams" error={error(`grams-${row.key}`)}>
                  <input
                    className={`${inputClass} read-only:bg-stone-100`}
                    aria-label={`Breakfast ${number + 1} ingredient ${index + 1} grams`}
                    placeholder="Grams"
                    inputMode="decimal"
                    readOnly={isWeightUnit(row.unit) && !!row.qty.trim()}
                    value={draftAmount(row)}
                    onChange={(event) => { changeRow(review, row.key, { grams: event.target.value }); clear(`grams-${row.key}`); }}
                  />
                </Field>
              </div>
              <button
                type="button"
                className={`${buttonClass.danger} self-start`}
                aria-label={`Remove breakfast ${number + 1} ingredient ${index + 1}`}
                onClick={() => {
                  change(review.key, { rows: review.rows.filter((other) => other.key !== row.key) });
                  clear(...rowFields(row.key));
                }}
              >
                Remove
              </button>
            </div>
          ))}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={buttonClass.secondary}
              disabled={review.rows.length >= BREAKFAST_LIMITS.ingredients}
              onClick={() => {
                change(review.key, {
                  rows: [...review.rows, { key: ++keys, name: "", qty: "", unit: "item", grams: "", query: "" }],
                });
                // With a name typed, the only thing wrong up there was having no ingredient.
                if (review.title.trim()) clear(`title-${review.key}`);
              }}
            >
              Add an ingredient
            </button>
            <button
              type="button"
              className={buttonClass.danger}
              onClick={() => {
                setReviews(reviews.filter((other) => other.key !== review.key));
                clear(`title-${review.key}`, ...review.rows.flatMap((row) => rowFields(row.key)));
              }}
            >
              Leave this one out
            </button>
          </div>
        </fieldset>
      ))}
      <Actions sheet={sheet}>
        <button type="button" className="link" onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className={buttonClass.primary} disabled={store.disabled || !reviews.length} onClick={save}>
          {saveLabel}
        </button>
      </Actions>
    </div>
  );
}

function Why({ choice }: { choice: BreakfastChoice }) {
  if (!choice.breaks.length) return null;
  const who = [...new Set(choice.breaks.map((line) => line.split(":")[0]))].join(" and ");
  return (
    <span className="block text-sm text-red-700">
      Not safe for {who} ({choice.breaks.map((line) => line.split(": ")[1] ?? line).join("; ")}).
    </span>
  );
}

/**
 * Search the library or type breakfasts in. `onChoose` gets the id of the card picked or just
 * saved; `chooseLabel` says what picking it does ("Add" for My breakfasts, "Use it" for a morning).
 */
export function Finder({
  store,
  chooseLabel,
  onChoose,
  mineToo,
  initial = "library",
  onClose,
}: {
  store: BreakfastStore;
  chooseLabel: string;
  /** `alsoMine`: when `mineToo` is shown, whether it was ticked. */
  onChoose: (id: number, alsoMine: boolean) => void | Promise<void>;
  /** Offers to add what is picked to My breakfasts as well. */
  mineToo?: boolean;
  initial?: "type" | "library";
  onClose: () => void;
}) {
  const [mode, setMode] = useState(initial);
  const [search, setSearch] = useState("");
  const [typing, setTyping] = useState("");
  const [reviews, setReviews] = useState<Review[] | null>(null);
  const [also, setAlso] = useState(true);
  const state = store.value;
  const words = search.trim().toLowerCase();
  const found = (state?.library ?? [])
    .filter((choice) => !words || `${choice.title} ${choice.keyIngredients.join(" ")}`.toLowerCase().includes(words))
    .sort((a, b) => Number(b.mine) - Number(a.mine) || Number(b.breakfast) - Number(a.breakfast))
    .slice(0, 8);
  const foundPaintings = paintingsFor(found.map((choice) => choice.painting));

  const read = () =>
    void store.run("Reading your breakfasts…", async () => {
      const { drafts } = await store.request<{ drafts: BreakfastDraft[] }>("POST", "/api/breakfasts/parse", {
        text: typing,
      });
      setReviews(drafts.map(reviewOf));
    });

  const save = (drafts: Omit<BreakfastDraft, "breaks">[]) => {
    const keep = mineToo ? also : true;
    // What follows runs after the save has finished, as it may make requests of its own.
    void store
      .run("Saving your breakfasts…", async () => {
        const saved = await store.request<{ ids: number[]; state: BreakfastsState }>("POST", "/api/breakfasts/save", {
          breakfasts: drafts,
          addToMine: keep,
        });
        store.accept(saved.state);
        setReviews(null);
        setTyping("");
        return saved.ids[0];
      })
      .then((id) => (id === null ? undefined : onChoose(id, keep)));
  };

  return (
    <div className="flex flex-col gap-3">
      {reviews ? (
        <ReviewForm
          sheet={mineToo}
          store={store}
          reviews={reviews}
          setReviews={setReviews}
          onSave={save}
          onCancel={() => setReviews(null)}
          saveLabel="Save breakfasts"
        />
      ) : mode === "library" ? (
        <>
          {!mineToo && <PageHead kicker="This Week" title="Search your library" dish={1} />}
          <Field label="Search your library">
            <input
              className={inputClass}
              type="search"
              placeholder="Any card, such as “oatmeal”"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </Field>
          {mineToo && (
            <div>
              <Toggle pressed={also} onClick={() => setAlso(!also)}>
                Also add it to My breakfasts
              </Toggle>
            </div>
          )}
          {state && found.length === 0 && <p className="quiet">No cards match.</p>}
          {!state && store.ready && (
            <LoadFailed
              what="My breakfasts"
              disabled={store.disabled}
              onRetry={() => void store.send("GET", "/api/breakfasts", undefined, "Loading breakfasts…")}
            />
          )}
          <ul className="rows" aria-label="Library cards">
            {found.map((choice, index) => (
              <li key={choice.id}>
                <button
                  type="button"
                  className="row"
                  aria-label={`${chooseLabel} ${choice.title}`}
                  disabled={store.disabled || (!mineToo && choice.mine)}
                  onClick={() => void onChoose(choice.id, mineToo ? also : true)}
                >
                  <Dish n={foundPaintings[index]} size={64} />
                  <span className="main [overflow-wrap:anywhere]">
                    <span className="font-serif text-[18px] text-[var(--green)]">{choice.title}</span>
                    <span className="block quiet">
                      {choice.mine ? "In My breakfasts" : choice.breakfast ? "Breakfast" : choice.keyIngredients.join(", ")}
                    </span>
                    <Why choice={choice} />
                  </span>
                  <Icon name="next" size={16} />
                </button>
              </li>
            ))}
          </ul>
          <Actions sheet={mineToo}>
            <button type="button" className="link" onClick={onClose}>
              {mineToo ? "Cancel" : "My breakfasts"}
            </button>
            {/* What is typed in joins the shared library, so only the owner can. */}
            {state?.canType && (
              <button type="button" className="link" onClick={() => setMode("type")}>
                Type breakfasts in
              </button>
            )}
          </Actions>
        </>
      ) : (
        <>
          {!mineToo && <PageHead kicker="This Week" title="Type breakfasts in" dish={1} />}
          <Field label="Type breakfasts in">
            <textarea
              className={`${inputClass} py-2`}
              rows={3}
              maxLength={BREAKFAST_LIMITS.text}
              placeholder={"oatmeal with banana\neggs and toast"}
              value={typing}
              onChange={(event) => setTyping(event.target.value)}
            />
          </Field>
          <p className="quiet">One to a line. The AI reads them all at once. You check them before anything is saved.</p>
          {state?.aiMock && <Notice>No AI key is set, so typed breakfasts are read by a simple placeholder.</Notice>}
          <Actions sheet={mineToo}>
            <button type="button" className="link" onClick={onClose}>
              {mineToo ? "Cancel" : "Close"}
            </button>
            <button type="button" className={buttonClass.primary} disabled={store.disabled || !typing.trim()} onClick={read}>
              Read my breakfasts
            </button>
          </Actions>
        </>
      )}
      <Status store={store} inline={mineToo} />
    </div>
  );
}

/** The breakfasts the household rotates through, kept from week to week. */
export function MyBreakfasts({
  onChanged,
  disabled,
  plan,
  children,
}: {
  onChanged: () => void;
  disabled?: boolean;
  plan: PlanState;
  children: ReactNode;
}) {
  const store = useBreakfasts();
  const [adding, setAdding] = useState<"type" | "library" | null>(null);
  const [detail, setDetail] = useState<number | null>(null);
  const mine = store.value?.mine ?? [];
  const minePaintings = paintingsFor(mine.map((choice) => choice.painting));
  const change = (body: { add?: number[]; remove?: number[] }) =>
    store.run("Saving…", async () => {
      store.accept(await store.request<BreakfastsState>("PUT", "/api/breakfasts", body));
      onChanged();
      setAdding(null);
      setDetail(null);
    });
  const unsafe = mine.find((choice) => choice.id === detail && choice.breaks.length > 0);
  if (unsafe)
    return (
      <section className="flex flex-col gap-3" aria-label="Breakfast warning">
        <PageHead kicker="This Week" title="Breakfast · Hard rule" dish={1} />
        <h2 className="section-head">{unsafe.title}</h2>
        <Notice tone="bad" role="note">
          Not safe for {[...new Set(unsafe.breaks.map((line) => line.split(":")[0]))].join(" and ")} (
          {unsafe.breaks.map((line) => line.split(": ")[1] ?? line).join("; ")}). It won&apos;t be planned on mornings they
          eat.
        </Notice>
        <button
          type="button"
          className="link self-start"
          disabled={store.disabled || disabled}
          aria-label={`Remove ${unsafe.title} from My breakfasts`}
          onClick={() => void change({ remove: [unsafe.id] })}
        >
          Leave this one out
        </button>
        <Status store={store} />
        <Actions>
          <button type="button" className="link" onClick={() => setDetail(null)}>
            My breakfasts
          </button>
        </Actions>
      </section>
    );
  if (adding)
    return (
      <Finder
        store={store}
        chooseLabel="Add"
        initial={adding}
        onChoose={async (id) => {
          if (store.latest.current?.mine.some((choice) => choice.id === id)) {
            onChanged();
            setAdding(null);
          } else await change({ add: [id] });
        }}
        onClose={() => setAdding(null)}
      />
    );
  return (
    <section className="flex flex-col gap-3" aria-label="My breakfasts">
      <PageHead
        kicker="This Week"
        title={store.value && !mine.length ? "My breakfasts · Empty" : "My breakfasts"}
        dish={1}
      />
      {store.value ? (
        mine.length ? (
          <>
            <p>The week rotates through these, so you don&apos;t eat the same one two mornings running.</p>
            <ul className="rows" aria-label="My breakfasts">
              {mine.map((choice, index) => {
                const rotation = plan.days
                  .filter((day) => day.meals.some((meal) => meal.slot === "breakfast" && meal.title === choice.title))
                  .map((day) => dayName(day.date));
                return (
                  <li key={choice.id}>
                    <button
                      type="button"
                      className="row"
                      aria-expanded={detail === choice.id}
                      onClick={() => setDetail(detail === choice.id ? null : choice.id)}
                    >
                      <Dish n={minePaintings[index]} size={64} />
                      <span className="main [overflow-wrap:anywhere]">
                        <span className="font-serif text-[18px] text-[var(--green)]">{choice.title}</span>
                        <span className="block quiet">
                          {rotation.length ? rotation.join(" · ") : choice.keyIngredients.join(", ")}
                        </span>
                      </span>
                      <Icon name="next" size={16} />
                    </button>
                    {choice.breaks.length > 0 && (
                      <Notice tone="bad" role="note">
                        Not safe for {[...new Set(choice.breaks.map((line) => line.split(":")[0]))].join(" and ")} (
                        {choice.breaks.map((line) => line.split(": ")[1] ?? line).join("; ")}): never planned on mornings
                        they eat.
                      </Notice>
                    )}
                    {detail === choice.id && (
                      <button
                        type="button"
                        className="link danger"
                        aria-label={`Remove ${choice.title} from My breakfasts`}
                        disabled={store.disabled || disabled}
                        onClick={() => void change({ remove: [choice.id] })}
                      >
                        Remove
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
            <h2 className="section-head">Add a breakfast</h2>
          </>
        ) : (
          <p>None yet. Without any, the plan picks a few breakfasts for you.</p>
        )
      ) : store.ready ? (
        <LoadFailed
          what="My breakfasts"
          disabled={store.disabled}
          onRetry={() => void store.send("GET", "/api/breakfasts", undefined, "Loading breakfasts…")}
        />
      ) : (
        <p>Loading breakfasts…</p>
      )}
      <div>
        {(store.value && !store.value.canType ? (["library"] as const) : (["type", "library"] as const)).map((mode) => (
          <button
            key={mode}
            type="button"
            className="row"
            disabled={store.disabled || disabled || !store.value}
            onClick={() => setAdding(mode)}
          >
            <span className="main">{mode === "type" ? "Type breakfasts in" : "Search your library"}</span>
            <Icon name="next" size={16} />
          </button>
        ))}
      </div>
      {store.value && <Status store={store} />}
      {children}
    </section>
  );
}

/** Sets one morning to a card from the library, or to one typed in. */
export function MorningPicker({
  meal,
  planStore,
  onClose,
}: {
  meal: { id: number };
  planStore: {
    send: (method: string, target: string, body?: unknown, working?: string, then?: () => void) => Promise<unknown>;
  };
  onClose: () => void;
}) {
  const store = useBreakfasts();
  return (
    <Finder
      store={store}
      chooseLabel="Use this morning"
      mineToo
      onClose={onClose}
      onChoose={async (id, also) => {
        if (also && !store.latest.current?.mine.some((choice) => choice.id === id)) {
          await store.run("Saving…", async () =>
            store.accept(await store.request<BreakfastsState>("PUT", "/api/breakfasts", { add: [id] })),
          );
        }
        await planStore.send("PATCH", `/api/plan/meals/${meal.id}`, { cardId: id }, "Saving…", onClose);
      }}
    />
  );
}
