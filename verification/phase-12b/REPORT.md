VERDICT: PASS

# Phase 12b independent verification, round 3

I verified builder commit `a7969d0` against the build plan, the Déjeuner guide and proofs, and both earlier reports (`43724d8` and `a85dedd`). The seven round-two fixes pass. No open Phase 12b fixes remain. The next three parts still own portion size, the library swap list, and units and dry-weight explanations.

I used an independent Codex verification pass because the requested Claude model was unavailable. I cloned the named branch into `/private/tmp/verify12br3.yysR1Kkf/repo` and verified the clone's HEAD before installing. All app checks ran on that commit with mock services, external keys cleared, Chromium and a fresh in-memory database on port 3113. No app or builder tests were changed. Logs named below are local to the clone's parent directory.

## Clean run and acceptance

| Command or configuration | Result | Evidence |
| --- | --- | --- |
| `npm ci --no-audit --no-fund`, `npm run typecheck`, `npm run lint` | PASS | All exited 0. See `results.log`. |
| `npm test -- --maxWorkers=3` | PASS | 2,443 passed in 57 files, 56.52 s. The one conditional Phase 10 migration test skipped because its external Phase 9 `LEGACY_DIR` fixture was absent. |
| `E2E_PORT=3113 npm run e2e` | PASS | 164 passed in 7.6 minutes in `full.log`, including the prior regressions and both updated verifier selectors. |
| `E2E_PORT=3113 npm run e2e:journey` | PASS | 1 passed in 20.8 s, from empty app to complete week. |
| `tests/verifier/final-v1-journey.config.ts` | PASS | 1 passed in 19.4 s. All 13 applicable §5 steps passed. Wednesday lunch used cooked farro and cooked chickpeas from the prepared batches. |
| `tests/verifier/final-journey.config.ts` | PASS | 5 passed in 18.6 s, including the 11-step journey and four Phase 11 checks. |
| `tests/verifier/phase12a-empty.config.ts` | PASS | 1 passed in 10.8 s. All empty two-page destinations showed their expected content. |
| `tests/verifier/phase12b-states.spec.ts` | PASS | 9 passed in 8.7 s in `states.log`. I added two adverse cases after starting the full run, then ran this entire file against the same build. Typecheck and scoped lint also passed with these additions. |

The three standalone configs ran with `E2E_PORT=3113 npx playwright test --config <path>`. The §5 step captures are in the clone's `verification/final/`. Step 14 depends on 12c–e. The obsolete standalone Phase 8 journey expecting 14 meals remains outside these suites as specified in the handoff.

## Done when and the seven round-two issues

| Requirement | Result | Independent evidence |
| --- | --- | --- |
| Phone states and matching proofs | PASS | Parsed the 243 phone selectors. All 210 in scope match exact filenames, plus `usdaLabel.png`. All 211 PNGs in this directory are 390×844 and have distinct SHA-256 hashes. The 33 excluded entries cover 18 portion/swap states, 6 dry-weight states, 4 yield-unit states, 4 proposed photo-log states and the guide. I compared every one of the 30 revised captures to its proof side by side (`sheet0.jpg`, `sheet1.jpg`, `proofs.log`). The other images are unchanged from the full round-two comparison. |
| 1. Unplanned-week warning | PASS | `phase5-week.spec.ts` checks the Keto Kay warning before and after planning, then changes a previously usable recipe to contain tahini and verifies the meal and shopping views exclude it. |
| 2. Previous week and failed save | PASS | `previousWeek.png` shows seven planned dates and This Week. `notSaved.png` shows the failed connection, Try again and the library link. The capture fixture interrupts a valid request and retries it. |
| 3. Review and failure states | PASS | `noFood.png`, `reviewFood.png` and `planFailure.png` show the separate records and actions. The new independent test forced three 503 responses, verified the original week and identical retry bodies, preserved the typed draft after Back and Dismiss, and checked that no plan was saved. |
| 4. Allergy notice | PASS | `watch.png` pairs the red Always check labels notice with the video link on a library meal. The AI disclosure is retained for AI meals. |
| 5. Script and barcode records | PASS | `script.png`, `copied.png` and `copyError.png` show the dedicated script record with Back, copy and feedback. `barcodeMissing.png` shows the no-match record and Quick log. The new test verifies the number remains editable and the quick log opens without the old failure or its retry action. |
| 6. Accessible day names | PASS | The full axe, contrast, overflow and 44 px sweep passed at 375×812, 390×844 and 780×844. Week rows now expose the date, dinner and detail in their accessible names. |
| 7. Unused scene | PASS | The independent cold-browser image sweep passed for both widths, including `/library/save-button`. Its right page is reserved before mounting the record. |
| Validation, labels and retained drafts | PASS | On the pantry, daily targets, batch size, prep ingredients and barcode, test coverage includes mixed separators, negative and nonnumeric strings, field-local alerts, keyboard focus, unchanged refusal text and decimal commas. The scanner converted 1,5 bars to 60 g. The target 1800,5 survived reload. The failed pantry POST retained the name and 1,5. The card, ingredient, person and rules label checks passed. |
| Slow save, retry, dismissal | PASS | The slow response showed elapsed time after eight seconds and only one request. The rejected pantry save retried with the same body and added one item. Dismiss left the saved stock status unchanged in both UI and API. |
| Login and pending save | PASS | Wrong credentials returned focus to Password. Repetition showed Too many tries with the retry window. The unconfigured and unreachable server checks passed separately. A pending recipe completed in the original tab. |
| No additional external calls, regressions and §5 | PASS | The clean run and all journey results above passed. The client and adapter checks below cover the call budget. |

The earlier first-round findings also remain closed. The eight missing captures are present, including `prepSummary.png`, `breakfastAllergy.png`, `substitute.png`, `fermentReady.png`, `paused.png`, `opening.png`, `camera.png` and `Check-these.png`. The actions now open sheets, the week is compact, review shows one day, and the five record lists preserve scroll. The failure notices, field feedback, visible labels, initial-read retries, named food nutrients, open-meal nutrition and extra tools, full-colour scene choices and both Alex selections in the independent journeys were checked against their evidence and tests.

I accepted the documented use of actual household data, dates and units, fallback paintings, mock disclosures, synthetic camera, placeholder script key, and actual planning progress. Import keeps its file picker with results, the planner retains the available choices and the shared examples keep editable controls. These differences preserve the existing behavior required for 12b. I found no remaining unexplained state differences in the revised comparisons.

## Global invariants

1. **PASS.** Clean typecheck, lint, unit and browser runs are recorded above.
2. **PASS.** The unsafe-card, prep, breakfast and extra regressions and §5 sesame checks passed. No server planner or hard-rule logic changed.
3. **PASS.** The production `.next/static` scan returned zero files matching the app's API, database, blob, password or session secret names and e2e secret values. The route and unauthenticated-page checks passed.
4. **PASS.** The existing AI schema, invalid-response retry and failure tests passed. No AI validation or adapter code changed.
5. **PASS.** Independent target, layout, accessibility and contrast checks passed across all three sizes. The phone proofs are in this directory.
6. **PASS.** No storage or schema change. The independent save and file-import fixtures also confirm the planted recipe directions do not enter the library.
7. **PASS.** Mock adapter counters and repeat-input tests passed, including the cache-budget suite. The only change under `src/lib` or `src/app/api` since 12a PASS `95b665f` is the local number parser.
