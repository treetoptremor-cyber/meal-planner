VERDICT: PASS

# Phase 12d independent verification, round two

I verified builder commit `722844e` including fix `f10f29a` in a fresh local clone of `phase-12-dejeuner` at `/private/tmp/verify12d-r2.xEvOSZ`. The clone’s tip was `536032f`, the first report. Its application and tests matched `722844e` exactly. No verifier tests changed after the first verdict. Browser runs used production builds, in-memory databases, mocked services and port 3113.

## Required fixes rechecked

1. **Library swaps now stay within budget.** The first selection and re-selection of an imported apple recipe with no cached nutrition made zero calls across all adapters. Listing, choosing by key and taking the first choice all passed. The same fixture made two nutrition calls in round one.
2. **Something new now makes just one AI call.** The unchanged cold-cache breakfast, lunch and dinner checks returned one meal each with no other calls. In round one these made nine, six and six nutrition calls respectively.

The application change removes the two eager lookups from `src/lib/plan/store.ts`. Stored nutrition still recalculates for the changed meal and linked lunch. A corrected local match stayed at 63 kcal. An uncached match was identified as missing until the explicit lookup filled both meals at 52 kcal. Opening an imported card and initial planning retain their prior lookup paths. The 20 focused tests in `tests/verifier/phase12d-library.test.ts` and `tests/unit/swap.test.ts` passed in 3.14 s. No further fixes are required for 12d.

## Done when

| Requirement | Result and evidence |
| --- | --- |
| Peanut and time exclusions | PASS. The browser fixture showed “Contains peanuts · Household allergy” and “90 min · Weekday limit 30 min”. The two POST formats rejected the peanut card. The independent empty-list test checked all ten ranked exclusions and a remainder of five, including a stored pick first. A direct attempt to select an unlisted exclusion failed too. |
| Ranking and determinism | PASS. A stored pick beat a usable prep, pantry cover, then a loved meal. An otherwise fast repeat ranked last. Equal times broke by title and then ID. Repeated reads produced identical lists. The builder fixture also reversed the source map. |
| Choose for me, library swaps and Something new | PASS. Both revised budgets passed. The first eligible item was selected. Swaps made no AI calls. Something new made one AI call. |
| Stale choices | PASS. An added eater with a sesame allergy plus an edited recipe invalidated both choices. Authenticated requests by ID and by key returned 409. Refresh returned only the titles and reasons. The browser independently refreshed after a changed sesame rule. See [the refreshed list](Phone-swapStale.png). |
| Failed saves, portions and purchases | PASS. A forced history insertion failure preserved separate 300 g dinner and 250 g lunch portions, both weeks, checked purchases and empty swap history. A second test forced a shopping insert failure. On success 60 g on hand left 140 g to buy and both meals showed 52 kcal per serving. See [retry](Phone-swapFailed.png). |
| Leftovers, dates and eaters | PASS. A change initiated from Monday lunch returned Monday’s week and updated Sunday dinner. Both portions reset. The unrelated dinner stayed in place. Eaten Monday leftovers blocked both actions on Sunday. |
| 50 randomized swaps | PASS. The independent seeded loop committed 50 cross-week selections and checked each resulting meal against an allowlist, with peanut, sesame, shellfish and vegetarian exclusions. A renamed dressing changed to contain tahini after the first read and was refused. No adapter was called. The builder’s separate 50-swap loop passed too. |
| §5 | PASS within 12d. Both independent acceptance runs and the project journey passed. The swap part of step 14 was separately exercised with the sesame exclusion and a safe replacement. The end-to-end 14-step sign-off awaits 12e. |

## Fresh-clone runs and §3

| Command or invariant | Result |
| --- | --- |
| Installation, type and lint checks | PASS. `npm ci`, `npm run typecheck` and `npm run lint` succeeded, including the unchanged round-one regressions. |
| Unit and integration tests | PASS. `npm test -- --maxWorkers=4` gave 2,479 passed and one skipped in 50.19 s. The conditional Phase 10 test requires an external Phase 9 fixture. The six updated older files passed in the full suite. |
| Browser regression suite | PASS. `npm run e2e` passed all 168 in 7.6 min. |
| Journeys | PASS. `npm run e2e:journey` passed 1/1 in 21.0 s. Playwright with `tests/verifier/final-journey.config.ts` passed 5/5 in 19.3 s and `tests/verifier/final-v1-journey.config.ts` passed 1/1 in 19.9 s, including all 13 pre-Phase-12 steps. |
| Hard rules | PASS. Unsafe items appeared as unavailable explanations only. The store and authenticated HTTP checks above covered both directions across a week boundary and new household restrictions. |
| Client secrets | PASS. Zero files in `.next/static` contained tested key names, the mock password or the session secret. |
| AI responses | PASS. The adapter and library planning tests validated schema rejection, one retry and a clear error on repeated failure. |
| Phone and spread | PASS. `SHOTS_DIR=verification/phase-12d npx playwright test -c playwright.shots.config.ts phase12d` passed in 22.1 s. It reproduced all 19 PNGs without a tracked difference. No horizontal overflow or controls under 44 px in the picker. Checked [empty](Phone-swapEmpty.png), [list](Phone-swapList.png), [loading](swapLoading.png), [busy](swapBusy.png), [spread](Notebook-swapList.png) and [open meal](Phone-Updated-meal.png). Show more exposed choices after the first 20. Retry submitted the same choice. |
| No full instructions in storage | PASS. Existing import and library sanitation tests passed. Swap stores the same short dish representation. |
| External call budgets and repeats | PASS. The independent repeated reads, refused choices and all 50 successful ordinary library transactions left adapter counters at zero. |

## Interpretations

Stored picks lead pending design feedback. A reviewed typed breakfast in My breakfasts has no duration field in Phase 10. I accepted “Time unknown” for that specific case. Other unknown durations were excluded. A batch with only 100 g left for a 200 g serving was refused. The sample’s Restore original meal control is outside the listed requirements. Meal names, slot paintings and the page that opened the sheet differ from the static lunch proof as expected for a real dinner fixture.

The two independent journeys now open the chooser explicitly. The obsolete 14-slot Phase 8 journey remains outside these configurations as documented in the handoff.
