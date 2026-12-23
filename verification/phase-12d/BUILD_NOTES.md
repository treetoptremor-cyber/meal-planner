# Phase 12d — Swap from the library

The existing meal row opens a sheet. Choose for me uses the first displayed key, and each recipe button uses its own key. The sheet shows 20 at a time, ten exclusions with a count of any remainder, loading, saving, retry, stale and empty states. A leftover lunch offers Change the dinner or Give it its own meal.

## Server behavior

- Authenticated GET /api/plan/meals/[id]/swap returns eligible rows and explanations. Exclusions have no key or ingredients. POST accepts a choice key, a cardId or an empty body for the first eligible choice. The server re-ranks from the current database before saving. A stale or forbidden selection returns 409 and the sheet reloads. Adding ?dinner=1 explicitly targets a linked dinner and returns the viewed week even across Sunday. Something new uses the separate /new endpoint, including from that dinner sheet.
- A serializable transaction includes the save, dependent portion resets, swap history and recomputation of servings, nutrition and shopping. A forced shopping insert failure leaves the plan and purchases unchanged. Swap uses no external service. Something new asks AI for one meal. Both calculate nutrition from local matches only, including for imported recipes. Unmatched foods stay uncounted until Look up nutrition is requested. Initial planning and opening a recipe card keep their existing behavior.
- The current dish and repeated copies with a matching normalized title and ingredient names are omitted. Same-title dishes with distinct ingredients remain distinct. Unused stored picks lead per the plan pending design feedback, followed by available prep use, pantry coverage, preference and rating scores, variety, time, title and ID. Previously shown picks lose priority to avoid bouncing between two alternatives. Recipes elsewhere in the week lose variety points.
- My breakfasts, breakfast cards and prepared breakfasts are supported. Typed My breakfasts have no cooking-time field and remain available with “Time unknown” when reviewed and saved by the household. Other unknown times are excluded. Phase 11 quick lunch cards and prep bowls remain available. Packed days also check any linked dinner. The explicit retry for a missing meal still requests a new idea through /new.
- The sample guide's Restore original meal is not a Phase 12d requirement. Slot paintings use the Phase 12 fallback. Evidence shows a Thursday dinner and dependent lunch using real mock library data, so titles, counts and paintings differ from the sample lunch.

## Checks

All external services were mocked. Browser checks used production builds, ephemeral databases and port 3112. The shots harness delays requests and injects a single failed save per size. The choices, stale rule change, retry, purchase rollback and linked meals use real application code.

| Check | Result |
| --- | --- |
| npm run typecheck and npm run lint | Passed |
| npm run test | Round two passed 2,479 tests with one skipped, including the new independent regressions from d63b581. |
| tests/unit/swap.test.ts | All ten passed. Includes 50 seeded successful transactions with peanut, sesame, shellfish, vegetarian and renamed tahini dressing exclusions, a forced rollback, linked eater changes, eligibility, sorted ties and AI counters. |
| E2E_PORT=3112 npm run e2e | Round one passed all 168 in 7.8 minutes. The initial tofu fixture conflicted with a soy rule, skipped cleanup on timeout and prefilled food matches. The replacement garden rice fixture and isolated settings cleared all five earlier failures. |
| E2E_PORT=3112 npm run e2e:journey | Passed from an empty database in both rounds. The complete Phase 12 step 14 including dry weight still needs 12e and final verification. |
| SHOTS_DIR=verification/phase-12d E2E_PORT=3112 npx playwright test -c playwright.shots.config.ts phase12d | Passed. Includes both HTTP selection formats refusing peanuts, a newly added sesame rule, protected repeated taps, 44 px controls, no sheet overflow, retry, Show more and selecting an item beyond 20. |
| Client assets | No tested key names, mock password or mock secret in .next/static. |

The 19 PNGs here cover swapLoading, swapList, swapBusy, swapFailed, swapEmpty and Updated-meal at 375×812 (Phone-), 390×844 (unprefixed) and 780×844 (Notebook-), plus Phone-swapStale.

## Verifier updates from the first round

The builder did not edit tests/verifier. The independent verifier updated the seven obsolete cases below and the two final journey selectors in 4bb3bfc.

| File and line | Changed expectation |
| --- | --- |
| phase5-planner.test.ts 215 | An empty library cannot swap. Something new is the one-call action. |
| phase8-security.test.ts 310–312 | An empty swap returns 400 with zero calls even at the AI limit. Exercise 429 through /new. |
| phase9-prep.test.ts 257 | Empty list reports “No safe recipe” and suggests Something new. |
| phase10-breakfast.test.ts 756–757 | Seed eligible breakfast cards after AI fill for two zero-call swaps. |
| phase11-library.test.ts 286 | Swap an AI dinner to an eligible library card with zero calls. Something new still makes one. |
| phase12c-portions.test.ts 81 and 144 | Seed a read 125 g apple card eligible for lunch and dinner instead of using the old free-text spare. |

The independent final-acceptance.journey.ts and final-v1-acceptance.journey.ts each now click Choose for me inside the Swap dialog after opening breakfast and dinner swaps. The separately obsolete phase8-final.journey.ts also assumes one tap.

## Round 2 — external call budgets

The first build kept automatic nutrition calls for a new imported choice and a newly written meal. Both were removed to satisfy §2a. Four fresh and cached apple cases verify local totals, explicit unknowns and linked lunch macros. Only an explicit Look up nutrition fills missing matches. The narrower planner, library-planning and swap suites passed all 89 tests. The full unit suite, typecheck and lint passed with the independent d63b581 regressions. E2E_PORT=3112 npm run e2e:journey passed. The targeted Phase 11 import test initially stopped at first login because the subset lacked its prior onboarding step. Including the normal household setup, all eight targeted browser cases passed on port 3112, covering the import, weekly plan, lunch switch and Something new. The verifier uses 3113 for independent browser checks.
