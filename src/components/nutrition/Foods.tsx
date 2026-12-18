"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { RecordList, RecordView, useRecord } from "@/components/shell/Record";
import { Status } from "@/components/Status";
import { buttonClass, Field, inputClass } from "@/components/ui";
import { useServerState } from "@/components/useServerState";
import { UsdaNote } from "@/components/nutrition/UsdaNote";
import { describePer100g } from "@/lib/nutrition/macros";
import { formatNutrient } from "@/lib/nutrition/micros";
import { FOOD_QUERY_LENGTH, type FoodCandidate, type FoodsState, type IngredientFood } from "@/lib/nutrition/types";

type Store = ReturnType<typeof useServerState<FoodsState>>;

/** Search FoodData Central and pick what this ingredient should count as. */
function MatchEditor({ store, food, onClose }: { store: Store; food: IngredientFood; onClose: () => void }) {
  const [query, setQuery] = useState(food.query || food.name);
  const [results, setResults] = useState<{ query: string; candidates: FoodCandidate[] } | null>(null);

  function search(event: FormEvent) {
    event.preventDefault();
    const text = query.trim();
    if (!text) return store.setFailure({ message: "Type the name of a food." });
    void store.run("Searching…", async () => {
      const { candidates } = await store.request<{ candidates: FoodCandidate[] }>("POST", "/api/foods/search", {
        query: text,
      });
      setResults({ query: text, candidates });
    });
  }

  const choose = (fdcId: number | null, searched?: string) =>
    void store.send("PUT", `/api/foods/${food.id}`, { fdcId, query: searched }, "Saving…", onClose);

  return (
    <div className="mt-3 flex flex-col gap-3 border-t border-stone-200 pt-3">
      <div className="flex flex-wrap gap-2">
        {food.fdcId !== null && !food.userConfirmed && (
          <button type="button" className={buttonClass.primary} disabled={store.disabled} onClick={() => choose(food.fdcId)}>
            This is right
          </button>
        )}
        {(food.fdcId !== null || !food.userConfirmed) && (
          <button type="button" className={buttonClass.secondary} disabled={store.disabled} onClick={() => choose(null)}>
            Nothing fits
          </button>
        )}
      </div>
      <form className="flex flex-col gap-2" onSubmit={search}>
        <Field label="Search for a different food">
          <input
            className={inputClass}
            value={query}
            maxLength={FOOD_QUERY_LENGTH}
            enterKeyHint="search"
            onChange={(event) => setQuery(event.target.value)}
          />
        </Field>
        <button type="submit" className={buttonClass.secondary} disabled={store.disabled}>
          Search
        </button>
      </form>
      {results &&
        (results.candidates.length === 0 ? (
          <p role="status">No foods found. Try a simpler name.</p>
        ) : (
          <ul className="flex flex-col gap-2" aria-label="Search results">
            {results.candidates.map((candidate) => (
              <li key={candidate.fdcId}>
                <button
                  type="button"
                  className="flex min-h-11 w-full flex-col items-start rounded-lg border border-stone-300 bg-white p-3 text-left disabled:opacity-60"
                  disabled={store.disabled}
                  onClick={() => choose(candidate.fdcId, results.query)}
                >
                  <span className="font-medium">{candidate.description}</span>
                  <span className="text-sm text-stone-600">
                    {candidate.dataType}
                    {candidate.per100g && ` · ${describePer100g(candidate.per100g)}`}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ))}
    </div>
  );
}

function FoodDetail({ food }: { food: IngredientFood }) {
  const summary = "flex min-h-11 cursor-pointer items-center text-sm font-medium";
  return (
    <>
      {!!food.portions?.length && (
        <details className="mt-2">
          <summary className={summary}>Portion sizes ({food.portions.length})</summary>
          <ul className="flex flex-col gap-1 text-sm" aria-label={`Portion sizes of ${food.name}`}>
            {food.portions.map((portion, index) => (
              <li key={index} className="flex justify-between gap-3">
                <span>{portion.label}</span>
                <span className="whitespace-nowrap text-stone-600">{Math.round(portion.grams * 10) / 10} g</span>
              </li>
            ))}
          </ul>
        </details>
      )}
      {!!food.allNutrients?.length && (
        <details className="mt-2">
          <summary className={summary}>All nutrients per 100 g ({food.allNutrients.length})</summary>
          <ul className="flex flex-col gap-1 text-sm" aria-label={`Nutrients in ${food.name}`}>
            {food.allNutrients.map((nutrient, index) => (
              <li key={index} className="flex justify-between gap-3">
                <span>{nutrient.name ?? `Nutrient ${nutrient.id}`}</span>
                <span className="whitespace-nowrap text-stone-600">{formatNutrient(nutrient.amount, nutrient.unit)}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

function FoodRow({ store, food }: { store: Store; food: IngredientFood }) {
  const [open, setOpen] = useRecord(String(food.id));
  return (
    <li className="rounded-lg border border-stone-300 bg-white p-3">
      <button
        type="button"
        className="flex min-h-11 w-full flex-col items-start text-left"
        aria-expanded={open}
        disabled={store.disabled}
        onClick={() => setOpen(!open)}
      >
        <span className="font-semibold first-letter:uppercase">{food.name}</span>
        {food.per100g ? (
          <>
            <span>{food.description}</span>
            <span className="text-sm text-stone-600">{describePer100g(food.per100g)}</span>
          </>
        ) : (
          <span className="text-amber-800">No match · left out of macros</span>
        )}
        {food.userConfirmed && <span className="text-sm text-emerald-800">Checked by you</span>}
      </button>
      <RecordView open={open} title={food.name}>
        <FoodDetail food={food} />
        <MatchEditor store={store} food={food} onClose={() => setOpen(false)} />
      </RecordView>
    </li>
  );
}

export function Foods({ initial }: { initial: FoodsState }) {
  const store = useServerState(initial, "/api/foods");
  const { foods, pantryToMatch, detailsToFetch, mock } = store.value;
  const groups: [string, IngredientFood[]][] = [
    ["Needs a match", foods.filter((food) => food.fdcId === null)],
    ["Matched", foods.filter((food) => food.fdcId !== null)],
  ];
  const first = groups.flatMap(([, group]) => group)[0];

  return (
    <div className="flex flex-col gap-6 pb-4">
      <div className="flex flex-col gap-2">
        <div className="flex items-center">
          <h1 className="text-2xl font-semibold">Foods</h1>
          {foods.some((food) => food.per100g) && <UsdaNote kind="per100g" />}
        </div>
        <p className="text-stone-600">
          The USDA food each ingredient counts as, with values per 100 g. Tap one to check or change it.
        </p>
        {mock && (
          <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-900">
            No FoodData Central key yet, so these are example values for about 30 common foods.
          </p>
        )}
      </div>
      {pantryToMatch > 0 && (
        <button
          type="button"
          className={buttonClass.primary}
          disabled={store.disabled}
          onClick={() => void store.send("POST", "/api/foods/match", undefined, "Looking up foods…")}
        >
          Look up {pantryToMatch} pantry {pantryToMatch === 1 ? "food" : "foods"}
        </button>
      )}
      {detailsToFetch > 0 && (
        <button
          type="button"
          className={buttonClass.secondary}
          disabled={store.disabled}
          onClick={() => void store.send("POST", "/api/foods/details", undefined, "Looking up foods…")}
        >
          Get micronutrients and portion sizes for {detailsToFetch} {detailsToFetch === 1 ? "food" : "foods"}
        </button>
      )}
      {foods.length === 0 && pantryToMatch === 0 && (
        <p className="text-stone-600">Nothing to match yet. Add food to your pantry first.</p>
      )}
      <RecordList
        title="Foods"
        firstId={first ? String(first.id) : null}
        empty={
          <div className="flex flex-col items-start gap-3">
            <h2 className="text-[22px]">No foods yet</h2>
            <p className="text-stone-600">Foods appear here once your pantry or recipes have ingredients to match.</p>
            <Link href="/pantry" className={`${buttonClass.primary} inline-flex items-center`}>
              Add food to your pantry
            </Link>
          </div>
        }
      >
      {groups.map(
        ([title, group]) =>
          group.length > 0 && (
            <section key={title} className="flex flex-col gap-2">
              <h2 className="text-lg font-semibold">{title}</h2>
              <ul className="flex flex-col gap-2" aria-label={title}>
                {group.map((food) => (
                  <FoodRow key={food.id} store={store} food={food} />
                ))}
              </ul>
            </section>
          ),
      )}
      </RecordList>
      <Status store={store} />
    </div>
  );
}
