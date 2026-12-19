VERDICT: FAIL

# Phase 12b, independent verification, round 2

I checked builder commit `0b391a7` on the local branch `phase-12-dejeuner` against 12a PASS `95b665f`, the first report (`43724d8`), the design guide and the phone proof index. Verification used Codex independently because the requested Claude verifier was unavailable. No app or builder tests were edited. The report includes all completed round 2 runs. Later app changes are outside this verdict.

## Checks and evidence

I cloned the named branch into `/private/tmp/verify12b.YJh4x7S4/repo`, ran `npm ci`, cleared external keys and used only fixture services, an in-memory database, Chromium and port 3113. The logs below are local scratch evidence in that clone's parent directory. Navigation changes are in `tests/verifier`, including both acceptance journeys. The tests still compare library hrefs, breakfast rotation, servings, pantry effects, diary totals and the actual source of the prep bowl. An earlier Phase 8 journey's obsolete pre-breakfast meal count remains outside the suites, per the handoff.

| Requirement | Result | Evidence |
| --- | --- | --- |
| Every applicable selector has a 390×844 screenshot | PASS | Parsed 243 phone entries. 210 matched case-sensitive filenames. The 33 exclusions match BUILD_NOTES, covering later portions and swaps, dry weights, yield units, proposed photos and the guide. All 211 PNGs including usdaLabel have the requested dimensions and distinct SHA-256 hashes. |
| Every state matches the proof apart from documented differences | FAIL | I inspected all 210 proof and app pairs in index order, in six 35-pair sheets (`sheet0.jpg` through `sheet5.jpg`). See fixes below. |
| Form refusals, decimal commas and saved drafts | PASS | The independent daily-target test verifies mixed separators, negatives and text, an announced error below the field, focus, retention and reload of 1800,5. The intercepted pantry POST retains the name and 1,5. Both passed in `full.log`. The prep batch, ingredient and barcode checks also passed in `focus.log`, including the conversion of 1,5 bars to 60 g. Source inspection shows the same readNumber/Field pattern in the breakfast review, prep, barcode, cooking and kitchen forms. |
| Slow and failed saves | PASS | The slow-save test showed elapsed time past eight seconds and a single request despite a repeat tap. Independent retry and Dismiss tests also passed in `full.log`. Two request bodies match, the stock count changes once, and Dismiss restores In in the UI and on the server. |
| Login and pending save | PASS | Wrong credentials returned focus to Password, repeated attempts showed Too many tries, and the unavailable and unconfigured cases were distinct. A pending save completed in the original tab. All passed in `full.log`. |
| No additional external calls, §3.2–4, 6–7 | PASS | `git diff 95b665f..0b391a7 -- src/lib src/app/api` changes only the 37-line local number parser. No schema, adapter, hard-rule filter, AI validation or persistence change. Unit tests including mock call counters, repeat-input budgets, schema failures, hard rules and directions passed. Client grep for API, session, password, blob and database names and e2e secret values in .next/static returned zero files. The §5 fixture separately checks sesame exclusion, planted instructions and secrets. |
| Clean suite, §3.1 and phone layout §3.5 | FAIL | Typecheck and lint passed, as did 2,443 unit tests with one skipped (`npm test -- --maxWorkers=3`). The 375×812 app sweep passed. Three browser regressions remain on this build. See fixes 1, 6 and 7 and the completed run below. |
| §5 | PASS for 13 applicable steps | `E2E_PORT=3113 npx playwright test --config tests/verifier/final-v1-journey.config.ts` passed in 19.6 s (`final-v1-journey.log`). Wednesday lunch was a prep bowl using cooked farro and cooked chickpeas. The screenshots are in the clone's `verification/final/`. The empty-app spread config passed in 10.8 s. Step 14 depends on 12c–e. |

## Cross-check of the thirteen first-round issues

1. **PASS.** All eight missing proofs are present. They show the prep summary, unsafe breakfast, substitution, ready ferment, paused import, opening card, synthetic camera and Check these sheet.
2. **FAIL.** The duplicates are gone. Some distinct captures still represent different states from their proofs. See fixes 2–4.
3. **PASS for the previously inline actions.** The meal, ratings, breakfast, batch, prep picker, intake, extra and recipe-note sheets now visibly cover a dimmed page. Independent journeys exercise the diner's dialog, cooking and own-meal choice. The single existing planner choice and the synthetic camera are explained in BUILD_NOTES.
4. **FAIL overall.** Compact week, expanded day and one-day review are present, but the unplanned week loses a warning and the failed review returns to intake.
5. **FAIL overall.** The index/record split and bars now appear throughout Profile, Prep, Library, Pantry, Notes, Foods and Shopping. The remaining script and planning states are below.
6. **PASS for the named failures.** Copy, camera, key and barcode failures use explicit words and a madder notice. The distinct allergy-notice issue is in fix 4.
7. **PASS for the daily-target regression.** The original test passed. More form checks are in `phase12b-states.spec.ts`.
8. **PASS.** Independent label checks pass on the person, rules, card and ingredient forms. The extras sheet shows Add to and Search.
9. **PASS.** Breakfasts and PrepPicker now render LoadFailed and retry their GETs. The breakfast capture explicitly retries and checks the search action re-enables.
10. **PASS.** The nutrient record now names Calories, Protein, Fat, Carbs and Fiber. The match page places the information button beside the nutrition.
11. **PASS for the named tools.** The open meal shows the source and nutrition tools and Add an extra. The needs-pick view has the reason and Find a meal. The allergy presentation remains a separate difference.
12. **PASS.** The four table choices show full-colour artwork.
13. **PASS for the reported navigation break.** Both journeys now open Who's eating from Saturday dinner, check Alex's pressed state, close the dialog and verify servings and the updated people list.

## Numbered fixes for round 3

1. **Restore the unplanned-week hard-rule warning.** `src/components/plan/Week.tsx:384–401` leaves out PlanNotes on an empty week. Run `tests/verifier/phase5-week.spec.ts` with the Keto Kay fixture. The rule with no blocked foods must be disclosed before Plan my week as well as afterwards. The verifier still asserts this before planning.
2. **Capture the actual previous-week and recoverable-save states.** In `tests/shots/phase12b.shots.ts:408–410` the previous week is deliberately empty. Seed a planned previous week and show its seven day rows. At lines 854–856 an invalid URL produces a permanent failure. Intercept a valid save with a connection failure instead and show the retry and library actions in `notSaved.png`.
3. **Keep failed planning on Review meals.** `planFailure.png` shows Anything new? and Make the plan after the failure. Reproduce by failing POST /api/plan. Keep the previous plan intact and show the failed review with Back and retry. The same comparison shows `noFood.png` still headed Check before saving and `reviewFood.png` nested in the intake view. Show the intended titles and actions for those states.
4. **Match the allergy notice.** In `watch.png` the video meal has ordinary red text and a green AI disclosure. Render Always check labels in a madder notice as in the proof. See `src/components/plan/MealCard.tsx:506–508`. Keep any required source facts.
5. **Finish the remaining records or explain specific guide/plan conflicts.** In `script.png`, `copied.png` and `copyError.png`, script actions remain mixed with the device steps. Show the script record with Back, Copy and the applicable result. In `barcodeMissing.png` the scanner retains the original heading and lacks the proof's Quick log fallback. The guide permits typed entry after camera failure. It does not require withholding the fallback after a failed lookup. The import form retained alongside progress and results, mock source notes, real recipe data, and existing planner choices are explicitly explained in BUILD_NOTES and are accepted where the intended state and its actions remain clear.

6. **Repair accessible day names.** The independent axe sweep in phase12a-look.spec.ts:275 on / at 375 px reports label-content-name-mismatch for .week-summary. Preserve all visible day and dinner text in the accessible names. Rerun the sweep at all sizes.
7. **Avoid the unused table scene at 780 px on /library/save-button.** The independent painting test in `phase12a-look.spec.ts:832` recorded a request for scene-12 even though only dish-4 was shown. A separate cold-browser check reproduced the unnecessary request twice at 780×844, with scene-13 then scene-12. At 390×844 only dish-4 loaded (`scene.log`). The save setup opens its first record by default on the right, but `src/components/shell/nav.ts` omits this route from `fillsRightPage`. The fallback in `Notebook.tsx:96–99` therefore requests an eager scene before the record claims its page. Reserve the right page for the record on this route and rerun the image sweep.

## Completed browser runs

| Check at port 3113, all services mocked | Result |
| --- | --- |
| `npm run e2e` (`full.log`) | 157 passed, 5 failed in 6.2 minutes. All nine builder Phase 12b checks passed. Three app failures remain, listed above. |
| Focused independent checks after updating two selectors (`focus.log`) | 4 passed in 15.3 seconds. The five-page test now reads only the record title, excluding the secondary description. The Notes test verifies both the exact Estimate badge and the Includes AI estimates notice. The two additional validation tests also passed. |
| `npm run e2e:journey` (`bj.log`) | 1 passed in 21.4 seconds. |
| `tests/verifier/final-v1-journey.config.ts` (`final-v1-journey.log`) | 1 passed in 19.6 seconds, all 13 applicable steps. |
| `tests/verifier/final-journey.config.ts` (`final-journey.log`) | 5 passed in 17.9 seconds, including the 11-step journey and the four Phase 11 screen checks. |

The focused reruns used the same app commit. They account for two verifier failures in the original full run. No full-suite rerun or round 3 app changes are included in these results. TypeScript and lint passed again for the adjusted verification checks.
