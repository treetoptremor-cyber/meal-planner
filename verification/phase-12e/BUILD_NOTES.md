# Phase 12e · Made it, Started it and shopping

Built on the local phase-12-dejeuner branch after the 12d PASS. Codex filled the builder role because Claude was unavailable. No changes to tests/verifier and no outdated verifier assertions found.

## Implementation

- Each take and the yield have their own unit. Switching units keeps the original edit and converts only for display. Pantry deductions use the entry’s native quantity, with gram equivalents for batch math. Existing non-weight units remain available for jars, cans and other tracked items. Unknown unit weights give a warning. An actual cup weight on the prepared pantry entry wins over the table. A yield in grams alone does not establish grams per cup.
- Preserved the existing expected-yield, substitution, cooked switch, salt, freezer and date rules. Added a safety disclaimer and ready status. The saved batch records the request UUID, so retrying after a dropped response recovers the result. The transaction still checks the locked batch and saves the deductions and output together. Planning already looks up nutrition, so making a batch no longer repeats that lookup.
- Shopping allocates cooked pantry entries and preps together in expiry order, including readiness and batch input dates. The calculation travels with the current unchecked row. Where multiple lots contribute, the last supplying lot determines the conversion of the remaining cooked shortfall. The disclosure refreshes the plan locally, keeping the previous row on failure. Unknown conversions retain their units and Edit offers a weight for the actual purchase. Fully covered needs disappear. No migration.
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

## Round 2 checkpoint

Reproduced all three initial findings in tests/unit/phase12e.test.ts before changing the implementation. All eleven checks now pass. The shopping allocator separates canned stock from dry batch inputs and excludes unused batches from conversion lookup. A cup take now converts through the displayed weight even if the entry itself is stored in cups. Next, confirm the saved value with the real phone form and run the wider mocked checks after the build directory is available.

Round 2 follow-up. The three additional failures from 9f39c42 were reproduced before the fix. Each remaining amount now keeps the lot that supplied it, so one meal cannot borrow a later meal's measured ratio. Each prepared lot covering dry demand reports the ratio actually applied during allocation. Eligible unweighed lots flag unresolved quantities for Edit. The mixed-day regression covers both ratios in a single row. All 22 focused tests and five phone checks passed. A wider phase 9 browser run and journey are running on 3112.
