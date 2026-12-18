"use client";

import { readNumber } from "@/lib/number-input";
import { useState } from "react";
import { Status } from "@/components/Status";
import { buttonClass, Field, inputClass, Toggle } from "@/components/ui";
import { useServerState } from "@/components/useServerState";
import type { BreakfastsState } from "@/lib/breakfast/store";
import { BREAKFAST_LIMITS, type BreakfastChoice, type BreakfastDraft } from "@/lib/breakfast/types";
import { isWeightUnit } from "@/lib/pantry/amounts";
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

/** A number above zero, `null` if the box is empty, or NaN if it holds something else. */
function amount(value: string): number | null {
  if (!value.trim()) return null;
  const read = readNumber(value, { what: "an amount" });
  return "value" in read ? read.value : NaN;
}

function draftsOf(reviews: Review[]): Omit<BreakfastDraft, "breaks">[] | string {
  const drafts: Omit<BreakfastDraft, "breaks">[] = [];
  for (const review of reviews) {
    const title = review.title.trim();
    if (!title) return "Give every breakfast a name.";
    const ingredients: BreakfastDraft["ingredients"] = [];
    for (const row of review.rows) {
      const name = row.name.trim();
      if (!name && !row.qty.trim() && !row.grams.trim()) continue;
      if (!name) return `Every ingredient of ${title} needs a name.`;
      const qty = amount(row.qty);
      const grams = amount(row.grams);
      if (Number.isNaN(qty) || Number.isNaN(grams)) return `The amounts for ${name} must be numbers above zero, or empty.`;
      ingredients.push({ name, qty, unit: qty === null ? null : row.unit, grams, query: row.query });
    }
    if (!ingredients.length) return `${title} needs at least one ingredient.`;
    drafts.push({ title, cuisine: null, ingredients });
  }
  return drafts;
}

function ReviewForm({
  store,
  reviews,
  setReviews,
  onSave,
  onCancel,
  saveLabel,
}: {
  store: BreakfastStore;
  reviews: Review[];
  setReviews: (reviews: Review[]) => void;
  onSave: (drafts: Omit<BreakfastDraft, "breaks">[]) => void;
  onCancel: () => void;
  saveLabel: string;
}) {
  const change = (key: number, patch: Partial<Review>) =>
    setReviews(reviews.map((review) => (review.key === key ? { ...review, ...patch } : review)));
  const changeRow = (review: Review, key: number, patch: Partial<Row>) =>
    change(review.key, { rows: review.rows.map((row) => (row.key === key ? { ...row, ...patch } : row)) });

  function save() {
    const drafts = draftsOf(reviews);
    if (typeof drafts === "string") return store.setFailure({ message: drafts });
    onSave(drafts);
  }

  return (
    <div className="flex flex-col gap-3" aria-label="Review your breakfasts">
      <p className="text-sm text-stone-600">
        Check these. The amounts are for one serving. Nothing is saved until you tap {saveLabel}.
      </p>
      {reviews.map((review, number) => (
        <fieldset key={review.key} className="flex min-w-0 flex-col gap-2 rounded-lg border border-stone-300 p-3">
          <legend className="px-1 font-medium">Breakfast {number + 1}</legend>
          <input
            className={inputClass}
            aria-label={`Breakfast ${number + 1} name`}
            value={review.title}
            maxLength={120}
            onChange={(event) => change(review.key, { title: event.target.value })}
          />
          {review.breaks.length > 0 && (
            <p className="text-sm text-red-700">
              Not safe for {[...new Set(review.breaks.map((line) => line.split(":")[0]))].join(" and ")}: it won&apos;t be
              planned on mornings they eat.
            </p>
          )}
          {review.rows.map((row, index) => (
            <div key={row.key} className="flex flex-col gap-2 rounded-lg border border-stone-200 p-2">
              <input
                className={inputClass}
                aria-label={`Breakfast ${number + 1} ingredient ${index + 1} name`}
                placeholder="Ingredient"
                value={row.name}
                maxLength={PANTRY_LIMITS.nameLength}
                onChange={(event) => changeRow(review, row.key, { name: event.target.value })}
              />
              <div className="grid grid-cols-3 gap-2">
                <input
                  className={inputClass}
                  aria-label={`Breakfast ${number + 1} ingredient ${index + 1} amount`}
                  placeholder="Amount"
                  inputMode="decimal"
                  value={row.qty}
                  onChange={(event) => changeRow(review, row.key, { qty: event.target.value })}
                />
                <select
                  className={inputClass}
                  aria-label={`Breakfast ${number + 1} ingredient ${index + 1} unit`}
                  value={row.unit}
                  onChange={(event) => changeRow(review, row.key, { unit: event.target.value as Unit })}
                >
                  {UNITS.map((unit) => (
                    <option key={unit} value={unit}>
                      {unit}
                    </option>
                  ))}
                </select>
                <input
                  className={`${inputClass} read-only:bg-stone-100`}
                  aria-label={`Breakfast ${number + 1} ingredient ${index + 1} grams`}
                  placeholder="Grams"
                  inputMode="decimal"
                  readOnly={isWeightUnit(row.unit) && !!row.qty.trim()}
                  value={isWeightUnit(row.unit) && amount(row.qty) ? row.qty : row.grams}
                  onChange={(event) => changeRow(review, row.key, { grams: event.target.value })}
                />
              </div>
              <button
                type="button"
                className={`${buttonClass.danger} self-start`}
                aria-label={`Remove breakfast ${number + 1} ingredient ${index + 1}`}
                onClick={() => change(review.key, { rows: review.rows.filter((other) => other.key !== row.key) })}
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
              onClick={() =>
                change(review.key, {
                  rows: [...review.rows, { key: ++keys, name: "", qty: "", unit: "item", grams: "", query: "" }],
                })
              }
            >
              Add an ingredient
            </button>
            <button
              type="button"
              className={buttonClass.danger}
              onClick={() => setReviews(reviews.filter((other) => other.key !== review.key))}
            >
              Leave this one out
            </button>
          </div>
        </fieldset>
      ))}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={buttonClass.primary} disabled={store.disabled || !reviews.length} onClick={save}>
          {saveLabel}
        </button>
        <button type="button" className={buttonClass.secondary} onClick={onCancel}>
          Cancel
        </button>
      </div>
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
  onClose,
}: {
  store: BreakfastStore;
  chooseLabel: string;
  /** `alsoMine`: when `mineToo` is shown, whether it was ticked. */
  onChoose: (id: number, alsoMine: boolean) => void | Promise<void>;
  /** Offers to add what is picked to My breakfasts as well. */
  mineToo?: boolean;
  onClose: () => void;
}) {
  const [search, setSearch] = useState("");
  const [typing, setTyping] = useState("");
  const [reviews, setReviews] = useState<Review[] | null>(null);
  const [also, setAlso] = useState(true);
  const state = store.value;
  const words = search.trim().toLowerCase();
  const found = (state?.library ?? [])
    .filter((choice) => !words || `${choice.title} ${choice.keyIngredients.join(" ")}`.toLowerCase().includes(words))
    .slice(0, 8);

  const read = () =>
    void store.run("Reading your breakfasts…", async () => {
      const { drafts } = await store.request<{ drafts: BreakfastDraft[] }>("POST", "/api/breakfasts/parse", { text: typing });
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
    <div className="flex flex-col gap-4 rounded-lg border border-stone-300 bg-stone-50 p-3">
      {reviews ? (
        <ReviewForm
          store={store}
          reviews={reviews}
          setReviews={setReviews}
          onSave={save}
          onCancel={() => setReviews(null)}
          saveLabel="Save breakfasts"
        />
      ) : (
        <>
          <section className="flex flex-col gap-2" aria-label="Choose from the library">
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
              <Toggle pressed={also} onClick={() => setAlso(!also)}>
                Also add it to My breakfasts
              </Toggle>
            )}
            {state && found.length === 0 && <p className="text-sm text-stone-600">No cards match.</p>}
            <ul className="flex flex-col gap-2" aria-label="Library cards">
              {found.map((choice) => (
                <li key={choice.id} className="flex flex-col gap-2 rounded-lg border border-stone-200 bg-white p-2 [overflow-wrap:anywhere]">
                  <span className="font-serif text-[17px] leading-[1.25]">{choice.title}</span>
                  <span className="text-sm text-stone-600">
                    {choice.keyIngredients.join(", ")}
                    {choice.breakfast ? " · Breakfast" : ""}
                    {choice.mine ? " · In My breakfasts" : ""}
                  </span>
                  <Why choice={choice} />
                  <button
                    type="button"
                    className={`${buttonClass.secondary} self-start`}
                    aria-label={`${chooseLabel} ${choice.title}`}
                    disabled={store.disabled || (!mineToo && choice.mine)}
                    onClick={() => void onChoose(choice.id, mineToo ? also : true)}
                  >
                    {chooseLabel}
                  </button>
                </li>
              ))}
            </ul>
          </section>
          <section className="flex flex-col gap-2 border-t border-stone-200 pt-3" aria-label="Type them in">
            <Field label="Type breakfasts in" hint="One to a line. The AI reads them all at once; you check them before anything is saved.">
              <textarea
                className={`${inputClass} py-2`}
                rows={3}
                maxLength={BREAKFAST_LIMITS.text}
                placeholder={"oatmeal with banana\neggs and toast"}
                value={typing}
                onChange={(event) => setTyping(event.target.value)}
              />
            </Field>
            {state?.aiMock && (
              <p className="text-sm text-amber-800">No AI key is set, so typed breakfasts are read by a simple placeholder.</p>
            )}
            <button type="button" className={`${buttonClass.secondary} self-start`} disabled={store.disabled || !typing.trim()} onClick={read}>
              Read my breakfasts
            </button>
          </section>
          <button type="button" className={`${buttonClass.secondary} self-start`} onClick={onClose}>
            Close
          </button>
        </>
      )}
      <Status store={store} />
    </div>
  );
}

/** The breakfasts the household rotates through, kept from week to week. */
export function MyBreakfasts({ onChanged, disabled }: { onChanged: () => void; disabled?: boolean }) {
  const store = useBreakfasts();
  const [adding, setAdding] = useState(false);
  const mine = store.value?.mine ?? [];

  const change = (body: { add?: number[]; remove?: number[] }) =>
    store.run("Saving…", async () => {
      store.accept(await store.request<BreakfastsState>("PUT", "/api/breakfasts", body));
      onChanged();
    });

  return (
    <section className="flex flex-col gap-2" aria-labelledby="my-breakfasts">
      <h3 id="my-breakfasts" className="section-head !mt-1">
        My breakfasts
      </h3>
      <p className="text-sm text-stone-600">
        The week rotates through these, so you don&apos;t eat the same one two mornings running.
      </p>
      {store.value ? (
        mine.length ? (
          <ul className="flex flex-col gap-2" aria-label="My breakfasts">
            {mine.map((choice) => (
              <li key={choice.id} className="flex flex-col gap-2 rounded-lg border border-stone-300 bg-white p-3 [overflow-wrap:anywhere]">
                <span className="font-serif text-[18px] leading-[1.25]">{choice.title}</span>
                <span className="text-sm text-stone-600">{choice.keyIngredients.join(", ")}</span>
                {choice.breaks.length > 0 && (
                  <span className="text-sm text-red-700">
                    Not safe for {[...new Set(choice.breaks.map((line) => line.split(":")[0]))].join(" and ")} (
                    {choice.breaks.map((line) => line.split(": ")[1] ?? line).join("; ")}): never planned on mornings they eat.
                  </span>
                )}
                <button
                  type="button"
                  className={`${buttonClass.secondary} self-start`}
                  aria-label={`Remove ${choice.title} from My breakfasts`}
                  disabled={store.disabled || disabled}
                  onClick={() => void change({ remove: [choice.id] })}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-stone-600">None yet. Without any, the plan picks a few breakfasts for you.</p>
        )
      ) : (
        <p className="text-sm text-stone-600">{store.ready ? "My breakfasts didn't load." : "Loading breakfasts…"}</p>
      )}
      {adding ? (
        <Finder
          store={store}
          chooseLabel="Add"
          onChoose={async (id) => {
            await change({ add: [id] });
            setAdding(false);
          }}
          onClose={() => setAdding(false)}
        />
      ) : (
        <button
          type="button"
          className={`${buttonClass.secondary} self-start`}
          disabled={store.disabled || disabled || !store.value}
          onClick={() => setAdding(true)}
        >
          Add a breakfast
        </button>
      )}
      {!adding && <Status store={store} />}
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
  planStore: { send: (method: string, target: string, body?: unknown, working?: string, then?: () => void) => Promise<unknown> };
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
          await store.run("Saving…", async () => store.accept(await store.request<BreakfastsState>("PUT", "/api/breakfasts", { add: [id] })));
        }
        await planStore.send("PATCH", `/api/plan/meals/${meal.id}`, { cardId: id }, "Saving…", onClose);
      }}
    />
  );
}
