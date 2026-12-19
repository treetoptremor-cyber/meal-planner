# Phase 12c · Portion size

## What changed

- Migration `0017_meal_portion.sql` adds nullable JSON to the scheduled meal. Old rows need no backfill. The server recomputes the serving basis and checks the meal through the existing hard-rule gate. Swapping the dish clears the portion.
- The Portion size sheet works from Today and the week’s meal detail. It remembers the last unit and amount, uses exactly 28.349523125 g per oz, and keeps the original numeric input through unit changes. The form and API check the inclusive 1–5,000 g range. Failed requests keep the draft and replay the same request on Try again.
- Planned ingredients, shopping, prep coverage and pantry deductions use unrounded base servings. A dinner accounts for reserved lunches, including a lunch with its own explicit size. Shopping still rounds an uncovered purchase up to the next 5 g where applicable. In the worked example, 192 g needed less 160 g purchased leaves 32 g, shown as a 35 g purchase.
- The diary retains the original dish. A nutrition-only change updates its multiplier and stored macros for each eater, including micronutrients on read. Undo restores the prior multiplier. Undo cooking or eating returns to the planned size. The meal’s cooked quantities, deductions and linked rows do not take the correction.

## Design and interpretation

The recipe cards in this branch have no measured cup-yield fields. The sheet therefore adds an expandable Recipe yield control for the measured grams and optional cups in **one serving**. This ratio is equivalent to whole yield divided by total cups and stays on this scheduled meal. Without a measurement, the base is the sum of a complete set of ingredient weights. If a weight is missing, the sheet asks for the yield.

The server prefers the measured ratio, then locally stored household measures for the same food and preparation. For an estimate it requires usable volume or a known conversion for every ingredient and shows Estimated plus grams per cup. Otherwise cups are unavailable. The illustrative sample-dish weights are not global defaults. No new external calls, AI prompts, recipe instructions or authentication changes. The screenshots use real mock-plan data and the household’s unit settings. No existing selector changes were required. No files under `tests/verifier` were changed.

## Checks and evidence

- `npm run typecheck` and `npm run lint` passed. No key names or test secret values found in `.next/static`.
- `npm test` passed with 2,449 tests and 1 skipped. Local sockets were enabled for the existing smoke and network guard tests. All adapters were mocked.
- `tests/unit/portion.test.ts` covers 250 → 300 g, 192 g of radishes, 468 kcal, 390 → 312 → 390 kcal, two eaters with different serving counts, checked purchases, cooking and linked leftovers, change and remove, swap, missing weights, cup priority, hard rules and zero adapter calls.
- `tests/e2e/portion.spec.ts` passed in the full browser suite. It checks draft retention, all five invalid examples, conversion round trips, an intercepted HTTP 503, retry request equality, saving, reload, shopping, both page labels, remove and nutrition undo. Phone screenshots at 375 × 812 were reviewed. The test checks horizontal overflow and 44 px targets in the sheet. Set `PORTION_SHOTS=verification/phase-12c` to capture them.
- Sheet evidence includes `portion.png`, `portionOz.png`, `portionCup.png`, `portionInvalid.png`, `portionRange.png`, `portionUnknown.png`, `portionError.png` and `portionSaving.png`. Meal evidence includes `portionSaved.png`, `portionWeek.png`, `portionRemoved.png`, `portionEaten.png` and `portionAfter.png`.
- `E2E_PORT=3112 npm run e2e` passed all 167 tests, including the earlier verifier specs. `E2E_PORT=3112 npm run e2e:journey` passed 1/1 from a clean mock database. The added portion test covers the 12c portion of §5 step 14. The remaining step 14 work belongs to 12d and 12e, then final independent verification.
