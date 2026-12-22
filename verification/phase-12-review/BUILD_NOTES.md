# Phase 12 review: build notes

Fixes for the 12 items in `REPORT.md`. Branch `phase-12-dejeuner`. Phase 12f is not touched.

## What changed

| # | Fix | Own test |
|---|---|---|
| 1 | One comma before exactly three digits is refused: "Write 1000 without the comma, or 1.5 with a point." `1,5`, `1,25` and `1.000` still read as decimals. | `tests/unit/number-input.test.ts` |
| 2 | Login follows an answer only when it is a redirect to a page. Anything else shows "can't check your password" and focuses Password. | `tests/e2e/phase12-review.spec.ts`, item 2 |
| 3 | Every dry-weight step is written in the household's units, from unrounded grams. The rounding note shows in both systems. Edit purchase takes ounces in US units and stores grams. | item 3 |
| 4 | Swap ranks recipes not yet planned this week first, straight after the stored picks. A planned one stays eligible and says "Also on Friday". | `tests/unit/swap.test.ts` |
| 5 | Of copies with the same title and ingredients, an eligible one is kept. | `tests/unit/swap.test.ts` |
| 6 | A POST to swap with an empty body is "Choose for me". | item 6 |
| 7 | Counted foods are listed by the item and solid foods are never listed by volume (`src/lib/plan/buying.ts`). | `tests/unit/shopping-units.test.ts` |
| 8 | Every invalid field is marked at once and focus goes to the first: setup (names, targets for every person, kitchen), Profile, pantry item fields, the review list, Made it and cooking amounts, the portion sheet and the card editor. Editing one field clears only its message. | items 8 |
| 9 | The portion sheet starts on ounces in US units and grams in metric; a meal with a portion keeps its unit. The serving line follows the unit, with grams beside it. | items 9 and 8 |
| 10 | Whole-number fields give whole-number examples. | `number-input.test.ts`, items 8 and 10 |
| 11 | `newRequestId()` falls back to `crypto.getRandomValues`. It was the only `randomUUID` call in `src/`. Copy buttons and the scanner already handle a missing secure context. | item 11, `tests/unit/request-id.test.ts` |
| 12 | With two pages, links to the page beside are hidden and the Pantry page has its label. The phone is unchanged. | item 12 |

The tests were written and seen to fail before the fixes (commit `464010b`), except `request-id.test.ts`,
which tests a helper that did not exist.

## Choices worth checking

- **1:** `0,125` is accepted. Nobody groups thousands after a zero.
- **4:** stored picks still rank first, as the plan's Order line says, even if already planned this week.
  Meals swapped away from a row are still ranked with the stored picks, as before.
- **7, counted foods:** eggs, lemons, limes, oranges, grapefruit, apples, bananas, pears, peaches,
  nectarines, mangoes, kiwis, avocados, onions, shallots, bell peppers, cucumbers, zucchini, eggplant,
  tomatoes, potatoes, sweet potatoes, and garlic (in cloves). The weight of one comes from the recipes,
  then the pantry, then a built-in figure. Canned, frozen, dried, jarred, pickled, baby and mini forms
  are not counted.
- **7, volume:** liquids stay in volume. Everything else with a known weight is listed by weight,
  including spices measured in spoons, rounded up to 5 g. With no weight to go by, the unit is kept.
  Uncertain rows keep their original unit, as 12e built them.
- **12:** the proofs show "Today / This Week" tabs, but with two pages each tab points at the page
  beside, so they are hidden there and This Week is headed by its dates. Also hidden with two pages:
  "Shopping List" on the Pantry, "View pantry" and "Fill your pantry" on Shopping, "Back to Library",
  "Prep" and "Back" on Prep records, "Profile" and "Close" on Profile records, "Foods" and "Notes".
  The design agent may want to look at this.

## Checks

| Check | Result |
|---|---|
| `npm run typecheck`, `npm run lint` | pass |
| `npm test` | 2513 passed, 1 skipped, 4 failed: the out-of-date verifier tests below |
| `E2E_PORT=3112 npm run e2e` | 180 passed, 3 failed: the out-of-date verifier specs below |
| `final-v1-journey.config.ts` | pass (all 14 steps) |

§3: no key names or values in `.next/static`. The browser suite covers 375 px width and 44 px targets
on the changed screens' existing specs.

Screenshots of the changed screens are beside this file (`REVIEW_SHOTS=<folder>` retakes them).

## Verifier tests now out of date

All in `tests/verifier/`, none edited. Copies with only the expected expression changed passed, so the
rest of each test still holds.

| Test | Why |
|---|---|
| `phase9-prep.test.ts`, "the shopping list asks only for the batch's real shortfall…" | Item 7: farro is listed in grams, not cups. |
| `phase10-breakfast.test.ts`, "guests and attendees on a breakfast…" | Item 7: pears are counted, not weighed. |
| `phase12c-portions.test.ts`, "retains purchases, exact sizes…" | Item 7: apples are counted (250 g is now 2). |
| `phase12d-library.test.ts`, "rolls both portions and a purchase back…" | Item 7: apples are counted (140 g is now 1). |
| `phase12a-look.spec.ts`, "the pages side by side agree at /shopping" and "at /pantry" | Item 7: the row is "bell pepper × 3"; the test's pattern allows no `×`. |
| `phase12c-sheet.spec.ts`, "portion sheet keeps exact drafts…" | Item 9: the sheet starts on ounces in US units. It needs to choose grams first. |

Item 4 broke no `phase12d` test.

## Builder tests updated

`plan.test.ts`, `cooking.test.ts` and `prep.test.ts` expected counted foods by weight or solids by
volume (item 7). `portion.spec.ts` assumed the sheet starts on grams (item 9).

## Mocks and USER_TODO

Nothing new is mocked and nothing was added to `USER_TODO.md`. No new external calls.

## Seen, not changed

In "Made it", an error under the yield field pushes the unit list down beside the message (the row is
bottom-aligned). The markup is as 12e left it.

## Not in this round

Migration numbering and barcode scanning, as `REPORT.md` says.
