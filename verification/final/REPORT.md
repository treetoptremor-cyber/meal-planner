VERDICT: PASS

# Final acceptance through Phase 12

One independent Codex verification run completed all 14 steps of [§5](../../V1_BUILD_PLAN.md) in the same browser context and database. The application came from a fresh local clone of `phase-12-dejeuner` at `d8796b9`. Only the [extended journey](../../tests/verifier/final-v1-acceptance.journey.ts) and [its config](../../tests/verifier/final-v1-journey.config.ts) were copied in. Chromium used touch controls at 375×812 until the final two checks at 780×844. The app used an empty in-memory PGlite database, mocked services and no live keys. The browser date was Tuesday, June 8, 2027.

## Acceptance results

| Step | Result | Observations and screenshots |
| --- | --- | --- |
| 1 | PASS | [Sam and Alex](01-onboarded.png) persisted after reload. Sam’s sesame rule blocks tahini. Alex has no hard rules. |
| 2 | PASS | [Photo review](02a-photo-review.png) saved nothing before confirmation. The [pantry](02b-pantry.png) gained five more foods from the typed list. |
| 3 | PASS | All three links produced [library cards](03-library.png) with source URLs. |
| 4 | PASS | A library search and a [typed breakfast](04a-breakfast-review.png) produced [two choices](04b-my-breakfasts.png). The [21-meal week](04-week.png) alternated them over all seven mornings. |
| 5 | PASS | Wednesday breakfast and Thursday dinner changed. Friday got its own lunch. Removing Alex reduced [Saturday dinner](05-changes.png) by one serving. |
| 6 | PASS | [Three checked items](06-shopping.png) added three pantry entries with positive quantities. |
| 7 | PASS | The [pantry preview](07a-cook-preview.png) listed deductions. Cooking Monday dinner and [Tuesday breakfast](07b-cooked.png) changed stock each time. No quantity went negative. |
| 8 | PASS | [Notes](08-day-macros.png) showed the Tuesday breakfast, energy and protein. The day had one entry. |
| 9 | PASS | [A banana](09-snack.png) raised the energy total. Every daily macro matched the sum of both entries. |
| 10 | PASS | [Undo breakfast](10-undone.png) restored the exact earlier pantry snapshot. Monday dinner stayed cooked and Tuesday kept only the snack. |
| 11 | PASS | Switched [white rice to farro](11a-swap-grain.png), [planned three batches](11b-planned.png), [made them](11c-made-it.png) and found [cooked farro](11d-pantry.png) with a use-by date in the pantry. |
| 12 | PASS | The [copied save button](12a-save-button-setup.png) [saved](12b-saved.png), [undid](12c-undone.png) and [saved again](12d-saved-again.png), leaving one lemon chicken card. After [making chickpeas](12e-protein-made.png) and [replanning](12f-week-regenerated.png), switching Wednesday lunch produced a [farro and chickpea prep bowl](12g-prep-bowl-lunch.png). |
| 13 | PASS | [20 cards imported and 19 read](13a-imported-and-read.png), with [a dressing under Extras](13b-dressing-is-extra.png) and [one blank card](13c-blank-card.png). [Reimport](13d-reimported-nothing-new.png) left the library byte-identical. [Saturday’s dressing](13e-dressing-on-dinner.png) added [tarragon to shopping](13f-shopping-has-dressing.png). |
| 14 | PASS | The [300 g draft](14a-portion-draft.png) scaled the [lunch](14b-scaled-lunch.png) and [shopping list](14c-scaled-shopping.png). [Excluded](14d-excluded.png) explained the allergy and offered no button for Ginger noodles. Choosing [Farro with leeks](14e-chosen-dinner.png) kept Sunday’s eaters and led to the [40 g dry calculation](14f-dry-farro.png). Both [Today with This Week](14g-today-week.png) and [Pantry with Shopping List](14h-pantry-shopping.png) showed populated, adjacent, equal-width pages. |

## Step 14 checks

After the unchanged import checks, the test used the local settings, library and pantry APIs to set metric units, give three imported cards known ingredients and add 160 g of dry farro. It used the actual controls to choose the lunch, set the portion, pick a dinner and open the calculation. No plan, shopping or swap responses were substituted.

- Two 250 g servings used 160 g of radishes and 340 g of fennel. At 300 g each, the ingredients rose to 192 g and 408 g. The radish purchase increased from 160 g to 195 g with shopping rounding.
- Ginger noodles had sesame in the ingredients only. The sheet showed “Contains sesame · Household allergy” under Excluded. The selected dinner used 480 g of cooked farro. All 21 scheduled meals passed the allergen check again.
- The week needed 840 g cooked. The batch covered 360 g in date and expired Saturday. Sunday’s remaining 480 g divided by 2.4 required 200 g dry. With 160 g on hand the shopping row showed 40 g.
- At 780×844 the verifier measured both pages, checked their positions and confirmed actual meal and shopping rows were in view.

## Reproduction and scope

Run `npm ci --no-audit --no-fund` followed by `E2E_PORT=3113 npx playwright test --config tests/verifier/final-v1-journey.config.ts`. The config builds and starts a dedicated production server. Playwright reported one passing test in 23.8 seconds. The run saved 39 distinct screenshots. Each capture checked for horizontal overflow and visible tap targets smaller than 44 px. No uncaught page errors or planted recipe directions reached the checked results.

TypeScript and ESLint passed on the extended journey. The client asset scan found no tested secret names, test password or session secret. [Phase 12e’s independent report](../phase-12e/REPORT.md) covers the same application’s full suite, schema validation, mock call counters and other §3 checks. The full suite was not repeated for the verifier-only changes. Live smoke with real photos remains pending live credentials.
