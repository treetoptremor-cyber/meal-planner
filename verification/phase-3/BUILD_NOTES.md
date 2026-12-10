# Phase 3 build notes: Nutrition engine

## Built
- Table `ingredient_foods` (migration `0003`): normalized name -> FDC food, per-100 g values, `user_confirmed`, plus the search used, data type, `source` (live or mock) and `matched_at`.
- `src/lib/nutrition/`:
  - `engine.ts`: `analyzeIngredients` (grams, matches, macros) and `matchFoods` (one search per unique name, details in batches of 20 or fewer).
  - `estimate.ts`: AI purpose `ingredient-match` (search query and grams), one batched call, cached per ingredient.
  - `choose.ts`: picks the food from the search results. `macros.ts`: nutrient IDs and arithmetic.
- `/foods` ("Foods" in the nav): every matched and unmatched ingredient with per-100 g values; search and pick another food, "This is right", or "Nothing fits". "Look up N pantry foods" fills it.
- API: `GET /api/foods`, `POST /api/foods/match`, `POST /api/foods/search`, `PUT /api/foods/[id]`.
- Nutrition adapter: search results now carry their nutrients.
- `smoke:live` now also checks the `ingredient-match` schema and that the chosen carrot has an energy value.

## Done when
| Item | Where it is tested (`tests/unit/nutrition.test.ts`) |
|---|---|
| Macros match the fixture values within 1% | "match the fixture FDC values" |
| No repeat lookups; 25 uncached: 25 searches, 2 detail requests | "25 uncached ingredients..." (also 1 AI call; the repeat makes 0, 0, 0) |
| Foundation energy under another nutrient ID | "finds energy on Foundation foods", "reads energy from whichever ID" |
| No match is flagged, never zero | "flags what it cannot count"; `tests/e2e/nutrition.spec.ts` for the screen |

## Choices
- **One search covers Foundation, SR Legacy and Survey (FNDDS).** Survey foods are used only when neither of the other two has a match, so there is never a second search.
- **The app picks from the results itself.** Real searches (demo key, 00:12 on 2026-12-10) showed FDC ranking a corn, peanut and olive blend above olive oil, and Foundation oils with no energy value at all. Foods without energy are skipped.
- **A match must contain every important word of the search,** otherwise the ingredient is left unmatched. This misses some foods rather than guessing.
- **Missing values stay unknown.** A total is `null` if nothing could be counted, and `incomplete` lists nutrients a counted food lacks. The one inference: fiber is 0 when carbs are 0.5 g or less.
- **Energy IDs,** in order: 1008, 2048, 2047, then 1062 (kJ).
- **Matches last 180 days;** the user's choices don't expire. Mock matches are ignored once an FDC key is set.
- **Failed lookups are not saved,** so they are tried again.
- **Nothing is looked up when pantry items are added** (§2a allows that action no other calls). It happens on the Foods button.

## For later phases
- Phases 4, 5 and 7: have their AI schema return `grams` and a search `query` per ingredient, and pass both to `analyzeIngredients`. It then makes no second AI call.
- `macros.complete` is false when anything was left out; show that wherever totals appear.
- If cards or meals store `macros_per_serving`, recompute them after a match is changed (`PUT /api/foods/[id]`), or compute on read.

## Mocked
The AI (the search is the name itself; weights are round example numbers) and FDC (32 made-up example foods). Match quality with real data is only partly checked: the picking rules were tried against a few real search results, and the real food-details response could not be checked (demo key over its limit).

## Checks
- In a clean copy with an empty environment and outbound network blocked (`sandbox-exec`): `typecheck`, `lint` pass; `test` 302 passed; `e2e` 43 passed (both include the verifier's tests); `smoke:live` skips all six services.
- `npm run build` with canary values in every secret: none, and no key names, in `.next/static`.
- Screenshots at 375x812: `foods-1-list.png` to `foods-3-corrected.png`; the other images are earlier screens re-captured with the new nav.

## USER_TODO additions
Look up foods again after adding the FDC key, check the matches, and run `smoke:live`.
