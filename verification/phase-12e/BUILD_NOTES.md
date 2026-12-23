# Phase 12e · Made it, Started it and shopping

Built on the local phase-12-dejeuner branch after the 12d PASS. Codex filled the builder role because Claude was unavailable. No changes to tests/verifier and no outdated verifier assertions found.

## Implementation

- Each take and the yield have their own unit. Switching units keeps the original edit and converts only for display. Pantry deductions use the entry’s native quantity, with gram equivalents for batch math. Existing non-weight units remain available for jars, cans and other tracked items. Unknown unit weights give a warning. An actual cup weight on the prepared pantry entry wins over the table. A yield in grams alone does not establish grams per cup.
- Preserved the existing expected-yield, substitution, cooked switch, salt, freezer and date rules. Added a safety disclaimer and ready status. The saved batch records the request UUID, so retrying after a dropped response recovers the result. The transaction still checks the locked batch and saves the deductions and output together. Planning already looks up nutrition, so making a batch no longer repeats that lookup.
- Shopping allocates cooked pantry entries and preps together in expiry order, including readiness and batch input dates. The calculation travels with the current unchecked row. Each uncovered meal amount uses its own last contributing lot or the usual food ratio. Separate conversion steps are shown for different ratios. The disclosure refreshes the plan locally, keeping the previous row on failure. Unknown conversions retain their units and Edit offers a weight for the actual purchase. Fully covered needs disappear. No migration.
- The three Phase 12 USER_TODO.md entries were already present.

## Checks

| Check | Result |
| --- | --- |
| npm run typecheck, npm run lint, git diff --check | Passed |
| npm test | 2,487 passed, 1 skipped. Reran with local sockets after restricted socket errors |
| E2E_PORT=3112 npm run e2e | 170 passed in 7.8 minutes, including the two new batch tests |
| E2E_PORT=3112 npm run e2e:journey | 1 passed from empty. Independent §5 step 14 remains with the verifier |
| Focused phone setup plus shopping test on 3112 | Both passed after the final coverage adjustments and addition of the shopping test |
| .next/static | No matching API key names, session secret, test secret or test password |

All services mocked, Chromium 375×812. The batch tests use the real local API, including a deliberately lost POST response. The shopping screen test substitutes the plan response for reproducible sample rows. tests/unit/phase12e.test.ts exercises the real calculation separately. The full browser run preceded the final refinements for partial dry demand, mixed lots and missing weights. The verifier should rerun the complete suite from the committed tree.

Phone evidence in screens/ includes cups-and-ounces, yield-cups, check-failed, lost-response, missing-weight, ferment-dates, usual-ratio, measured-ratio and shopping-retry. Captures check width and tap sizes. Generate them with PREP_SHOTS=verification/phase-12e/screens E2E_PORT=3112 npm run e2e -- tests/e2e/household.spec.ts tests/e2e/prep.spec.ts.

## Round 2 · Fixes for independent review

Changes in a2f99f7 and f2bf7a8. All six defects were reproduced before their respective fixes.

- Canned beans stay separate from raw stock when a planned batch requires dry beans. Unused, expired or future batches cannot supply a ratio for an unknown cooked grain.
- A take recorded in cups uses the displayed weight even when the pantry also stores cups. One dry cup switched to cooked farro now deducts 190 g from 360 g and leaves 170 g. The saved batch also weighs 190 g. See [the phone form](screens/native-cup-switched.png).
- Each allocation records its own dry equivalent. The mixed 120 g manual and 150 g measured lots show their respective ratios of 2.4 and 2.5. They cover 110 g of a 200 g dry need.
- A shortfall is priced for the meal it belongs to. A measured batch that only covers tomorrow does not change today's ratio. Different shortfalls using different ratios have separate lines in the same explanation.
- Eligible prepared stock without a weight leaves the original row and Edit. Expired unweighed stock has no effect.

Checks on the fixed implementation used mocked services only. The full unit suite passed 2,501 tests with one skipped. A further mixed-day test was added and passed in the focused rerun of all 12 builder and 10 independent phase 12e cases. Typecheck, lint, whitespace and the client secret scan passed. Browser checks on 3112 passed all 28 tests across tests/e2e/household.spec.ts, tests/e2e/prep.spec.ts and tests/verifier/phase9*.spec.ts. The empty-database journey passed again. The full browser suite remains with the independent verifier because the pages-first test binds the adjacent verifier port. No verifier test edits or outdated verifier wording.
