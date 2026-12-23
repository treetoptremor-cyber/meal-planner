"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { RecordView } from "@/components/shell/Record";
import { useNotebook, useSpread } from "@/components/shell/context";
import { ActionBar } from "@/components/shell/ActionBar";
import { Icon } from "@/components/shell/Icons";
import { Status } from "@/components/Status";
import { buttonClass, Field, inputClass, Notice, PageHead } from "@/components/ui";
import { useServerState } from "@/components/useServerState";
import { UsdaNote } from "@/components/nutrition/UsdaNote";
import { describePer100g } from "@/lib/nutrition/macros";
import { formatNutrient } from "@/lib/nutrition/micros";
import { FOOD_QUERY_LENGTH, type FoodCandidate, type FoodsState, type IngredientFood } from "@/lib/nutrition/types";

type Store = ReturnType<typeof useServerState<FoodsState>>;

// FoodData Central can supply a value with only its ID (including in the example data).
const labels: Record<number, string> = {
  1008: "Calories",
  2047: "Calories (general factors)",
  2048: "Calories (specific factors)",
  1062: "Energy",
  1003: "Protein",
  1004: "Fat",
  1085: "Fat",
  1005: "Carbs",
  1050: "Carbs",
  1079: "Fiber",
  2033: "Fiber",
};

function FoodRecord({ store, food, close }: { store: Store; food: IngredientFood; close: () => void }) {
  const [query, setQuery] = useState(food.query || food.name);
  const [error, setError] = useState("");
  const [results, setResults] = useState<{ query: string; candidates: FoodCandidate[] }>();
  const [candidate, preview] = useState<FoodCandidate>();
  const [nutrients, showNutrients] = useState(false);
  const notebook = useNotebook();
  const body = notebook?.[notebook.spread ? "right" : "left"].body;
  const spread = useSpread();
  const searching = !!results?.candidates.length && !candidate;
  const title = nutrients ? "All nutrients per 100 g" : (candidate?.description ?? (searching ? "Search results" : food.name));
  useEffect(() => {
    body?.scrollTo({ top: 0 });
  }, [body, title]);

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = query.trim();
    if (!text) {
      setError("Type the name of a food.");
      event.currentTarget.querySelector("input")?.focus();
      return;
    }
    void store.run("Searching…", async () => {
      const { candidates } = await store.request<{ candidates: FoodCandidate[] }>("POST", "/api/foods/search", { query: text });
      preview(undefined);
      setResults({ query: text, candidates });
    });
  }
  const choose = (fdcId: number | null, searched?: string) =>
    void store.send("PUT", `/api/foods/${food.id}`, { fdcId, query: searched }, "Saving…", close);
  const values = candidate ?? food;
  // Food matches are shared, so only the owner changes them.
  const { canChange } = store.value;
  const nothing = canChange && (candidate || food.fdcId !== null || !food.userConfirmed) && (
    <button type="button" className="link" disabled={store.disabled} onClick={() => choose(null)}>
      Nothing fits
    </button>
  );

  return (
    <>
      <PageHead kicker="Foods" title={title} dish={3} />
      {nutrients ? (
        <>
          <h2 className="section-head">{food.description}</h2>
          <ul aria-label={`Nutrients in ${food.name}`}>
            {food.allNutrients?.map((nutrient, index) => (
              <li key={index} className="row justify-between">
                <span>{labels[nutrient.id] ?? nutrient.name ?? "Unnamed nutrient"}</span>
                <span className="qty">{formatNutrient(nutrient.amount, nutrient.unit)}</span>
              </li>
            ))}
          </ul>
          <UsdaNote kind="per100g" />
        </>
      ) : (
        <div className="flex flex-col gap-3">
          {!searching && (
            <>
              {!candidate && food.fdcId === null ? (
                <Notice>No match · left out of macros</Notice>
              ) : (
                <>
                  {!candidate && food.userConfirmed && <Notice tone="good">{canChange ? "Checked by you" : "Checked"}</Notice>}
                  {!candidate && <h2 className="section-head">{food.description}</h2>}
                  {values.per100g && (
                    <>
                      <div className="flex items-center gap-2">
                        Per 100 g <UsdaNote kind="per100g" />
                      </div>
                      <p>{describePer100g(values.per100g)}</p>
                    </>
                  )}
                  {!candidate && !!food.portions?.length && (
                    <>
                      <h3 className="section-head">Portion sizes ({food.portions.length})</h3>
                      <ul aria-label={`Portion sizes of ${food.name}`}>
                        {food.portions.map((portion, index) => (
                          <li key={index} className="row justify-between">
                            {portion.label}
                            <span className="qty">{Math.round(portion.grams * 10) / 10} g</span>
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                  {!candidate && !!food.allNutrients?.length && (
                    <button type="button" className="row justify-between" onClick={() => showNutrients(true)}>
                      All nutrients per 100 g <Icon name="next" size={14} />
                    </button>
                  )}
                </>
              )}
              <div className="flex flex-wrap items-center gap-3">
                {canChange && values.fdcId !== null && (candidate || !food.userConfirmed) && (
                  <button
                    type="button"
                    className={buttonClass.primary}
                    disabled={store.disabled}
                    onClick={() => choose(values.fdcId, candidate ? results?.query : undefined)}
                  >
                    This is right
                  </button>
                )}
                {nothing}
              </div>
            </>
          )}
          {canChange && <form className="flex flex-col items-start gap-1" onSubmit={search}>
            <div className="w-full">
              <Field label="Search for a different food" error={error}>
                <input
                  className={inputClass}
                  value={query}
                  maxLength={FOOD_QUERY_LENGTH}
                  enterKeyHint="search"
                  onChange={(event) => {
                    setError("");
                    setQuery(event.target.value);
                  }}
                />
              </Field>
            </div>
            <button type="submit" className="link" disabled={store.disabled}>
              Search
            </button>
          </form>}
          {results &&
            !candidate &&
            (results.candidates.length === 0 ? (
              <p role="status">No foods found. Try a simpler name.</p>
            ) : (
              <>
                <ul aria-label="Search results">
                  {results.candidates.map((item) => (
                    <li key={item.fdcId}>
                      <button type="button" className="row" disabled={store.disabled} onClick={() => preview(item)}>
                        <span className="main">
                          {item.description}
                          <small>
                            {item.dataType}
                            {item.per100g && ` · ${describePer100g(item.per100g)}`}
                          </small>
                        </span>
                        <Icon name="next" size={14} />
                      </button>
                    </li>
                  ))}
                </ul>
                {nothing}
              </>
            ))}
        </div>
      )}
      {/* With two pages the list is beside, so only the steps within this record have buttons. */}
      {(!spread || nutrients || candidate) && <ActionBar>
        {!spread && <button type="button" className="link" onClick={close}>
          Foods
        </button>}
        {nutrients && (
          <button type="button" className="link" onClick={() => showNutrients(false)}>
            Back to match
          </button>
        )}
        {candidate && (
          <button type="button" className="link" onClick={() => preview(undefined)}>
            Search results
          </button>
        )}
      </ActionBar>}
    </>
  );
}

export function Foods({ initial }: { initial: FoodsState }) {
  const store = useServerState(initial, "/api/foods");
  const { foods, pantryToMatch, detailsToFetch, mock, canChange } = store.value;
  const notebook = useNotebook();
  const spread = notebook?.spread;
  const [id, select] = useState<number>();
  const [examples, showExamples] = useState(false);
  const [query, setQuery] = useState<string>();
  const matches = foods.filter((food) =>
    [food.name, food.description]
      .join(" ")
      .toLowerCase()
      .includes(query?.trim().toLowerCase() ?? ""),
  );
  const groups: [string, IngredientFood[]][] = [
    ["Needs a match", matches.filter((food) => food.fdcId === null)],
    ["Matched", matches.filter((food) => food.fdcId !== null)],
  ];
  const active = matches.find((f) => f.id === id) ?? (spread ? matches[0] : undefined);
  const empty = !foods.length && !pantryToMatch;
  const pantry = (
    <Link href="/pantry" className={buttonClass.primary}>
      Pantry
    </Link>
  );
  const lookup = pantryToMatch > 0 && (
    <button
      type="button"
      className="row justify-between"
      disabled={store.disabled}
      onClick={() => void store.send("POST", "/api/foods/match", undefined, "Looking up foods…")}
    >
      Look up {pantryToMatch} pantry {pantryToMatch === 1 ? "food" : "foods"} <Icon name="next" size={14} />
    </button>
  );
  const left = notebook?.left.body;
  useEffect(() => {
    if (!spread) left?.scrollTo({ top: 0 });
  }, [left, spread, id, examples]);
  return (
    <>
      {(spread || !active) && (
        <div className="record-view">
          <PageHead
            kicker={empty || examples ? "Foods" : "Your kitchen"}
            title={empty ? "Nothing to match yet." : examples ? "Example values" : "Foods"}
            dish={3}
          />
          {empty ? (
            <>
              <p className="mb-4">Add food to your pantry first.</p>
              {!spread && pantry}
            </>
          ) : (
            <>
              {examples ? (
                <Notice>No FoodData Central key yet, so these are example values for about 30 common foods.</Notice>
              ) : (
                <>
                  <p>The USDA food each ingredient counts as, with values per 100 g. Tap one to {canChange ? "check or change it" : "see more"}.</p>
                  {mock && (
                    <button className="link" type="button" onClick={() => showExamples(true)}>
                      Example values
                    </button>
                  )}
                </>
              )}
              {query !== undefined && (
                <Field label="Search foods">
                  <input type="search" className={inputClass} value={query} onChange={(event) => setQuery(event.target.value)} />
                </Field>
              )}
              {!matches.length && query && <p role="status">No foods match.</p>}
              {groups.map(
                ([title, group]) =>
                  group.length > 0 && (
                    <ul key={title} aria-label={title}>
                      {group.map((food) => (
                        <li key={food.id}>
                          <button
                            type="button"
                            className="row"
                            aria-expanded={active?.id === food.id}
                            disabled={store.disabled}
                            onClick={() => select(food.id)}
                          >
                            <div className="main">
                              <span className="block first-letter:uppercase">{food.name}</span>
                              <small>
                                {food.description ?? "No match · left out of macros"}
                                {food.userConfirmed && (canChange ? " · Checked by you" : " · Checked")}
                                {food.per100g?.kcal != null && ` · ${Math.round(food.per100g.kcal)} kcal per 100 g`}
                              </small>
                            </div>
                            <Icon name="next" size={14} />
                          </button>
                        </li>
                      ))}
                    </ul>
                  ),
              )}
              {(!spread || !!foods.length) && lookup}
              {detailsToFetch > 0 && (
                <button
                  type="button"
                  className="row justify-between"
                  disabled={store.disabled}
                  onClick={() => void store.send("POST", "/api/foods/details", undefined, "Looking up foods…")}
                >
                  Get micronutrients and portion sizes for {detailsToFetch} {detailsToFetch === 1 ? "food" : "foods"}{" "}
                  <Icon name="next" size={14} />
                </button>
              )}
              <ActionBar>
                {examples || query !== undefined ? (
                  <button
                    className="link"
                    type="button"
                    onClick={() => {
                      showExamples(false);
                      setQuery(undefined);
                    }}
                  >
                    Foods
                  </button>
                ) : (
                  <button type="button" className={buttonClass.primary} onClick={() => setQuery("")}>
                    Search
                  </button>
                )}
              </ActionBar>
            </>
          )}
        </div>
      )}
      <RecordView open={!!active || !!spread} title={active?.name ?? "Foods"} heading={false}>
        <div className="record-view">
          {active ? (
            <FoodRecord key={active.id} store={store} food={active} close={() => select(undefined)} />
          ) : query ? (
            <button className="link" type="button" onClick={() => setQuery("")}>
              Show all foods
            </button>
          ) : (
            lookup || pantry
          )}
          <Status store={store} />
        </div>
      </RecordView>
      {!active && !spread && <Status store={store} />}
    </>
  );
}
