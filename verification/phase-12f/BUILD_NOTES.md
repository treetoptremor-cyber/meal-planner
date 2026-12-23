# Phase 12f: build notes

Kitchen basics for an empty pantry. Branch `phase-12-dejeuner`.

## What was built

- **Backend**, copied from the parent checkout: `lib/pantry/basics.ts`, `basics-store.ts`,
  `api/pantry/basics/route.ts`, `tests/unit/empty-pantry.test.ts`, and the basics hunks of
  `household/store.ts` (with the PGlite deadlock comment) and `pantry/validation.ts`. Those six match
  the parent file for file. `git diff` there was empty (the changes look committed since the spec was
  written), so the hunks were taken from a plain `diff` of the two trees.
- `settings.basics_asked_at`, migration `drizzle/0018_basics_asked.sql`, generated here. The number is
  to be reconciled at merge.
- **The question** (`components/pantry/Basics.tsx`): a sheet on Plan my week for an unplanned week when
  `needed` is true. Chips in two groups, **Add to pantry** and **Skip**.
- **Basics group** on the Pantry page, in the empty pantry too. Tapping a basic that isn't listed adds
  a staple that is in; tapping a staple moves it in, low, out, in.

## Choices worth checking

- **Close, Escape and a tap outside count as Skip,** so it is asked once. Leaving the page altogether
  (Back, reload) without answering asks again.
- **Two pages:** the plan form opens at the preps there, not at "Anything new?", so the question is
  tied to the form and not to that one step. Otherwise a tablet user would plan without being asked.
- **A save that fails** stays in the sheet with Try again. Skip still works; if the skip can't be saved
  either, the page says so with Try again.
- **Names are matched as the shopping list matches them** (`basics-match.ts`), so "kosher salt" shows
  as salt. A measured amount of a basic (a jar of honey) shows "In" and opens its editor instead of
  cycling, because measured food has no low or out.
- To let the browser use that matching, the three name helpers moved from `cache/normalize.ts` (which
  imports `node:crypto`) to `cache/text.ts`. `normalize.ts` still exports them; cache keys are unchanged.
- A low or out staple reaches the shopping list once the week has a plan, as before.
- **The optional "Buy" wording was not done.** "Restock" is shown for any line with no amount, and
  telling a never-owned food from a low staple needs the list to carry that fact. A basic the user
  doesn't have normally shows its amount, not "Restock".

## For the design agent

Neither screen has a proof; both follow the existing sheet and pantry-row patterns. Please review:
the sheet's wording and chips, the Basics group's place (after "On the shelf"), the tap-to-cycle rows,
and that a basic in the pantry is listed both on the shelf and under Basics.
Screenshots: `question-375x812.png`, `question-780x844.png`, `pantry-basics-375x812.png`,
`pantry-basics-780x844.png` (`BASICS_SHOTS=verification/phase-12f` retakes them).

## Tests

- `tests/e2e/phase12f.spec.ts` covers the Done-when list. The question can be answered once per
  database, so each of its tests starts its own server on `E2E_PORT + 2` (3114), with an empty
  database. It removes nothing from the shared one.
- `tests/e2e/basics.setup.ts`, a new setup project in `playwright.config.ts`, answers the question
  once for the shared test household. Without it the sheet stands in front of Plan my week for the
  first specs that open it: the first full run had 16 failures, 8 of them verifier tests
  (`phase5-week`, `phase6-cooking`, `phase7-diary`, `phase9-prep`, `phase10-breakfast`,
  `phase12-review` twice, `phase12b-states`), several only because earlier tests timed out and left
  people behind. **No verifier test is out of date or edited** when run through this config. A verifier
  test of the question itself needs a fresh server.
- `tests/unit/basics-match.test.ts`: the matching, and that asking and answering make no external call.

## Mocks and USER_TODO

Nothing new is mocked and the question makes no external call. Added to `USER_TODO.md`: run
`npm run db:migrate` before deploying, and ask the design agent to review the two screens.

## Checks

| Check | Result |
|---|---|
| `npm run typecheck`, `npm run lint` | pass |
| `npm test` | 2578 passed, 1 skipped |
| `E2E_PORT=3112 npm run e2e` | 202 passed, verifier specs included |
| `final-v1-journey.config.ts` | pass |
| `phase12a-empty.config.ts`, `phase12e-phone.config.ts` (empty databases, no setup project) | pass |

§3: no key names or test values in `.next/static`. The 12f spec checks sideways scrolling, 44 px targets
and axe (nothing serious or critical) on both screens at 375 px and 780 px.

## Fix after the verifier's FAIL (`REPORT.md`, `8ed27a3`)

**A ticked basic was still bought under a recipe's usual wording.** `lib/pantry/basics-match.ts` now
holds a reviewed table of everyday names for each basic (red pepper flakes, fine sea salt,
low-sodium soy sauce, neutral and canola oil, white and distilled vinegar, and so on). It is a list
of exact names, matched with `matchKey`, not a word match.

- **Shopping list:** where the pantry holds a basic under any of its names, the week's needs under
  the other names count there: covered when it is in, one "Restock" line when it is low or out, and a
  measured amount counted once. When the pantry holds none of them, the list is exactly as before.
  The batch-only list of an unplanned week (the pickle template's "white vinegar") uses the same rule.
- **Basics group:** shows a variant as that basic, so tapping it changes that entry instead of adding
  a second.
- **Unchanged:** hard rules, the planner, swap ranking and what cooking subtracts.
- **Not treated as a basic:** smoked paprika, rice, red wine and cider vinegar, tamari, dark and
  gluten-free soy sauce, sesame and peanut oil, chili powder, garlic salt, Dijon mustard, hot honey.
- **Judgment calls to check** (the table is short on purpose): a plain "oil" counts as vegetable oil;
  "light soy sauce" as soy sauce; sweet paprika as paprika. Corn oil is not counted as
  vegetable oil. Sunflower and grapeseed oil are (the user's decision, 2026-12-22).

**One verifier check can't pass as written.** `phase12f-basics.spec.ts`, "basics ticked under the
list's name...", line 219 expects the text "red pepper flakes" to be on the shopping page before it
takes its screenshot. That only holds while the bug is there. A temporary copy without lines 218-220
passed, including its assertion that the list asks for none of the four. The file is not edited; the
verifier should drop those lines.


| Check after the fix | Result |
|---|---|
| `npm run typecheck`, `npm run lint` | pass |
| `npm test` | 2650 passed, 1 skipped (the verifier's `phase12f-basics.test.ts` included) |
| `E2E_PORT=3112 npm run e2e` | 208 passed, 1 failed: the stale check above |
| `final-v1-journey.config.ts` | pass |
