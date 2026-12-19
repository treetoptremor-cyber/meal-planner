VERDICT: PASS

# Phase 12c independent verification, round 2

All four findings from the first report (`467df01`) are resolved. I verified the builder's `c08530a` in a fresh clone of `phase-12-dejeuner` at `/private/tmp/verify12cr2.l4Tk4f`. The cloned HEAD was `467df01`, which adds only the first report and evidence to the build. I added a further history and safety test in `3f42bd8` and ran it in the clone. No application files or builder tests were changed. I used an independent Codex pass because the requested Claude verifier was unavailable.

## Four fixes checked again

1. **Cooked quantities pass.** Two 300 g dinners and two 200 g lunches against a 250 g serving still require 320 g of radishes and 680 g of the other ingredient after cooking. A correction leaves those amounts and the linked lunch unchanged. Undoing cooking restores the plan.
2. **Historical nutrition passes.** Doubling a cooked recipe's weight on its library card leaves a 200 g correction at 312 kcal against the original 390 kcal. Undo restores 390 kcal. A separate legacy test checks the stored log when the meal has no snapshot. The new history case checks a 300 g dinner and a 225 g eaten lunch after replacing the library ingredients. Both keep their original titles, weights and ingredients. Editing the lunch to 200 g and undoing gives 351 → 312 → 351 kcal while dinner stays at 468 kcal. A later radish allergy hides both historical dishes and blocks edits on both.
3. **Cup eligibility passes.** Mashed potatoes cannot use a raw potato cup or a raw prep-table estimate. A measured 125 g cup wins over a 110 g sliced-food match and a 100 g volume estimate. The chopped match is excluded. When no suitable weight exists the sheet keeps the draft and requests grams or ounces.
4. **Validation passes.** The [mixed-separator error](verifier-mixed-separators.png) keeps the original text and focuses the invalid field. The [decimal-comma draft](verifier-decimal-comma.png) sent 300.5 g with a 250.5 g and 2.5 cup yield. Both yield fields received focus in order when invalid. The [estimated cup notice](verifier-estimated.png) shows the source and 123.457 g per cup before saving. Only that display check substitutes an estimate in the plan response. Eligibility and precedence use the actual resolver.

## Done when

| Check | Result and evidence |
| --- | --- |
| Planned meal arithmetic | PASS. A 300 g portion divided by 250 g gave exactly 1.2, 192 g of radishes for two and 468 kcal each. Smaller and larger edits, including 250.00025 g, preserved unrounded quantities. |
| Nutrition only and undo | PASS. 390 → 312 → 390 kcal and 25 → 20 → 25 mg calcium for one serving, double for the second diner taking two servings. Stock, cooking events, checked purchases and linked meals stayed fixed. See fixes 1 and 2. |
| Unit precision | PASS. 10.5 oz retained 297.6699928125 g, shown as 297.67 g. Four switches from 300.1234 g to 10.587 oz and back returned the original input exactly. |
| Cup priority and refusal | PASS. See fixes 3 and 4 and [unknown cup](portionUnknown.png). |
| Limits, missing yield, failed save and retry | PASS. Empty, 0, −1, mixed separators and 6,000 g were refused. The server accepted 1 and 5,000 g and rejected values just outside. A missing basis required yield. Save was disabled in flight. An intercepted 503 preserved the old meal and draft, and retry sent the same body and saved it. See [saving](portionSaving.png) and [failure](portionError.png). |
| Remove, swap and checked shopping | PASS. The 160 g purchased line stayed checked through every change. The uncovered 32 g became a 35 g purchase. Remove restored the base ingredients. Swap bought 250 g of the new food and cleared the linked lunch's old portion too. |
| Safety and zero calls | PASS. Repeated portion edits, rejected edits, corrections and undo kept all mock call counters at zero. New allergies blocked both planned and historical meals and linked leftovers. |
| §5 | PASS for the scope of 12c. The 13-step independent journey passed. The 300 g lunch, ingredients and shopping change for step 14 passed in the portion phone test. The rest of step 14 belongs to later parts and final acceptance. See [Today](portionSaved.png) and [week detail](portionWeek.png). |

## Clean run and global invariants

All browser commands used `E2E_PORT=3113`, mock services, empty external credentials and a fresh in-memory database per run. The full browser run set `VERIFY_12C_SHOTS=1`. Logs are alongside the clone under its name with a stage suffix.

| Command or configuration | Result |
| --- | --- |
| `npm ci --no-audit --no-fund`, `npm run typecheck`, `npm run lint` | PASS. All exited 0. TypeScript and scoped ESLint also passed with the added history test. |
| `npm test` | PASS. 2,459 tests in 59 files, 56.56 s. One conditional Phase 10 test skipped because its external Phase 9 fixture was absent. |
| `npx vitest run tests/verifier/phase12c-portions.test.ts tests/unit/portion.test.ts` | PASS. All 15 tests, 7.61 s. |
| `npm run e2e` | PASS. 168/168 in 7.6 minutes, including both portion specs and all earlier browser regressions. |
| `npm run e2e:journey` | PASS. 1/1 in 20.2 s from an empty app. |
| `tests/verifier/final-journey.config.ts` | PASS. 5/5 in 18.8 s. |
| `tests/verifier/final-v1-journey.config.ts` | PASS. 1/1 in 19.3 s, all 13 steps including the farro and chickpea lunch. |

No key names, test password or session-secret values were found in `.next/static`. The adapter tests covered schema validation, one retry and a clear failure after a second invalid answer. Existing import and library checks confirmed recipe instructions stay out of storage. No new external calls or AI prompts were introduced. Phone checks at 375×812 found no horizontal scrolling or controls under 44 px in the portion sheet. I inspected the three refreshed verifier captures above.

## Interpretations

The scheduled meal's optional per-serving yield is reasonable because existing cards lack measured cup yields. Its ratio is equivalent to dividing the entire measured yield by its total cups. Complete ingredient weights provide a fallback base. Incomplete weights require a yield. The sample cup weights are illustrative, and the existing shopping increments apply after pantry coverage. In round one I applied migration 0017 to a 21-meal database at 0016 and confirmed every prior column stayed equal with all new portions null. The migration is unchanged in this build.
