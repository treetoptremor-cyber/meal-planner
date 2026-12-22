VERDICT: FAIL

# Phase 12f verification: kitchen basics for an empty pantry

Checked by the verifier at `9bf1579` (builder commits `6b37266` … `9bf1579`, `git log 8772eff..9bf1579`). The fresh-clone check ran in `git clone --branch phase-12-dejeuner /Volumes/Dev/meal-planner <scratch>/v12f`, with `npm ci`, every API key unset, `MOCK_EXTERNAL=1` and `E2E_PORT=3113`. Verifier tests added: `tests/verifier/phase12f-basics.test.ts` (37 unit and integration tests) and `tests/verifier/phase12f-basics.spec.ts` (7 browser tests; each starts its own empty server on `E2E_PORT + 4`).

The question, the Basics group, the API and the setup project all hold up. One thing fails: a basic the user ticks is still put on the first shopping list when a recipe names it the usual way ("red pepper flakes", "fine sea salt", "low-sodium soy sauce", "neutral oil"). That defeats the reason the phase exists.

## Results

| Item | PASS/FAIL | Evidence |
|---|---|---|
| Fresh clone: `npm ci` | PASS | `added 475 packages … exit 0` |
| §3.1 `npm run typecheck` | PASS | `✓ Types generated successfully`, `typecheck=0` |
| §3.1 `npm run lint` | PASS | `lint=0` |
| §3.1 `npm test` (full unit suite) | PASS | `Test Files 69 passed \| 1 skipped (70)`, `Tests 2578 passed \| 1 skipped (2579)` (run before the verifier files were added) |
| §3.1 `npm run e2e` (fresh clone, `E2E_PORT=3113`) | PASS | `202 passed (8.3m)`, `e2e=0`; includes `[setup] basics.setup.ts` and all 5 tests in `tests/e2e/phase12f.spec.ts` |
| Done when: `tests/unit/empty-pantry.test.ts` and the full unit suite pass | PASS | `npx vitest run tests/unit/empty-pantry.test.ts tests/unit/basics-match.test.ts` gives `Test Files 2 passed (2)`, `Tests 21 passed (21)` |
| Done when: Playwright test starts from an empty pantry and gets the checklist once | PASS | `phase12f.spec.ts:93 ✓ an empty pantry is asked once…`; on a second visit `question` has count 0 |
| Done when: picks basics the mock week uses, plans, and finds them missing from the list | PASS (as written) | Same test: salt, olive oil and honey are used by the week and absent from `week.shopping`; cumin (not ticked) is listed. But see the row "First list doesn't ask for ticked basics" below |
| Done when: ticks every other line and ends with none unticked | PASS | Same test: `0 of N left to pick up`, and `shopping.filter(!checked)` is `[]` |
| Done when: skipping removes the question for good | PASS | `phase12f.spec.ts:165` (Skip, through a failed save) and `:204` (Escape); verifier `phase12f-basics.spec.ts` "Close and a tap outside each count as Skip, and stay answered after a reload" ✓ and "a tap on the dimmed page… is remembered as Skip" ✓ (request body `{"have":[]}`, `needed` false after reload) |
| Done when: Pantry Basics group shows states and changes them | PASS | `phase12f.spec.ts:218` ✓ (Not listed → In → Low → Out → In, one row only); verifier "the Pantry page's Basics group at phone size, and its failure state" ✓ (Low/In/Not listed shown; failed PATCH says "Couldn't change it." and leaves Low; Try again moves it to Out, still one salt row) |
| Done when: the question makes no external call | PASS | `phase12f-basics.test.ts` "asking, answering and skipping make no external call" ✓ and "GET says what to ask; POST adds exactly…" ✓: every `callCounters` entry is 0 after GET, POST `["salt","honey"]`, POST `[]`, GET |
| Done when: §5 passes | PASS | `final-v1-journey.config.ts`: `✓ §5 final acceptance journey, all 14 steps (mocked, phone size)`, `1 passed` |
| Backend matches the parent at `1e949cf` | PASS | `git -C /Volumes/Dev/meal-planner show 1e949cf:<file> \| diff - <file>` prints `SAME` for `basics.ts`, `basics-store.ts`, `api/pantry/basics/route.ts` and `tests/unit/empty-pantry.test.ts`. The `store.ts` hunks (`basicsAsked`, `markBasicsAsked`, `basicsAskedAt: _asked`) and `basicsBody` are identical line for line. The schema line matches the parent's line 73 |
| PGlite deadlock comment in `markBasicsAsked` kept | PASS | `src/lib/household/store.ts`: "Inside a transaction (`within`) the settings row must already exist: reading it here would wait on the transaction's own connection. `basicsAsked` makes sure of it." The same text is at parent lines 180–182 |
| Migration generated here, matches the schema | PASS | `drizzle/0018_basics_asked.sql`: `ALTER TABLE "settings" ADD COLUMN "basics_asked_at" timestamp with time zone;` Then `npx drizzle-kit generate` in the clone gives `No schema changes, nothing to migrate` |
| `getHousehold()` never carries `basicsAskedAt` | PASS | `phase12f-basics.test.ts` "the household read never carries when the question was asked" ✓ |
| Break: POST with names not in the list, other case, padded, mixed good and bad | PASS | 4 tests ✓: each is a 400 with an `error` string, adds no staple, and leaves `needed` true |
| Break: non-array (string, object, null, numbers, missing, bare array, extra key) | PASS | 7 tests ✓, each a 400 with nothing saved |
| Break: huge list (16 names; 20,000 names; 400 KB body) and non-JSON | PASS | 400 for each; the 400 KB body gets 400 or 413; nothing saved |
| Break: duplicates, answering twice, three answers at once | PASS | `["salt","salt","salt"]` gives one salt row. Two identical answers add nothing twice. `Promise.all` of 3 POSTs gives 200 ×3, one row per basic, and `needed` false |
| Break: skip is remembered even when the pantry empties again | PASS | Test ✓: after `{have: []}`, adding then deleting a staple leaves `needed` false |
| Break: unauthenticated | PASS | Browser test ✓: GET and POST `/api/pantry/basics` return 401, `/plan` and `/pantry` redirect to `/login`, and `needed` is still true afterwards. Route handler without a session: 401 for both methods |
| Break: failed GET then Load again | PASS | `phase12f.spec.ts:165` (Plan my week) and `:278` (Pantry): "Your kitchen basics didn't load." with Make the plan / Add food still enabled; Load again brings the sheet or list back |
| Break: failed POST keeps the draft; double tap sends once; Try again sends once | PASS | Verifier browser test ✓: a `dblclick` on Add to pantry sends 1 POST. The failure shows in the sheet in madder with the server's words. cumin and salt stay pressed. Try again sends exactly 1 more POST with the same body. Pantry ends with cumin and salt, once each. Screenshot `verification/phase-12f/verifier-question-failed-375x812.png` |
| Break: planning while the sheet is open | PASS | Verifier browser test ✓: Make the plan sits inside `[inert]`. A trial click is refused, 40 Tabs never leave the dialog, Enter sends no `POST /api/plan` (count 0). After Skip, Make the plan sends exactly 1 and the week is planned |
| Break: hard rules with a pantry of basics (hostile AI) | PASS | Test ✓: a soy, sesame, fish and milk household ticks all 15 basics, soy sauce included. A `plan-meals` mock returns only pesto, ghee, fish sauce plus soy sauce, Worcestershire, and tahini plus honey options, alongside one safe option. Nothing matching `/pesto\|ghee\|fish sauce\|worcestershire\|tahini\|sesame\|soy sauce\|tamari/` is in `state.days` or the stored `idea`/`alternates` |
| **Break: the first shopping list doesn't ask for basics the user ticked** | **FAIL** | Browser test `phase12f-basics.spec.ts` "basics ticked under the list's name aren't bought under a recipe's usual wording" ✘. Ticked chili flakes, salt, soy sauce and vegetable oil. The planned week's list still contains `"fine sea salt", "red pepper flakes", "low-sodium soy sauce", "neutral oil"`. Screenshot `verification/phase-12f/verifier-shopping-after-basics-375x812.png`. Unit test ✘ for 10 wordings, e.g. `expected [ 'red pepper flakes' ] to deeply equal []`, `[ 'distilled white vinegar' ]`, `[ 'neutral oil' ]`, `[ 'canola oil' ]`. `matchKey` gives `chili flakes → "chili flake"` but `red pepper flakes → "red pepper flake"`, `fine sea salt → "fine salt"`, `low-sodium soy sauce → "low sodium soy sauce"`, `white vinegar → "white vinegar"`. The extraction prompt keeps the recipe's own name, and the app's own pickle template asks for "white vinegar" (`src/lib/prep/recipe.ts:311`) |
| §3.2 hard rules | PASS | Above, plus the existing adversarial suites inside `npm test` and `npm run e2e` all pass |
| §3.3 no secret in the browser | PASS | After `npm run build` in the clone: `grep -rlE 'AI_API_KEY\|FDC_API_KEY\|YOUTUBE_API_KEY\|SESSION_SECRET\|APP_PASSWORD\|BLOB_READ_WRITE_TOKEN\|DATABASE_URL\|e2e-test-session-secret\|e2e-test-password' .next/static \| wc -l` gives `0` |
| §3.4 AI responses validated | PASS (unchanged) | 12f adds no AI call; existing schema and retry tests pass |
| §3.5 375×812: no sideways scroll, 44 px targets | PASS | The verifier's `look()` checks `scrollWidth - innerWidth ≤ 0` and no visible control under 44×44 on the sheet, the failed sheet, the Pantry Basics group, its failure state, and the shopping list. Screenshots: `verification/phase-12f/verifier-question-375x812.png`, `verifier-question-failed-375x812.png`, `verifier-pantry-basics-375x812.png`, `verifier-pantry-basics-failed-375x812.png`, `verifier-shopping-after-basics-375x812.png`; builder's `question-780x844.png` and `pantry-basics-780x844.png` reviewed. The builder's spec also runs axe (no serious or critical) at 375 and 780 px ✓ |
| §3.6 no full instructions stored | PASS (unchanged) | 12f stores only staple names and one timestamp |
| §3.7 call budgets | PASS | Basics GET/POST and Pantry taps (`POST /api/pantry`, `PATCH /api/pantry/[id]`): 0 calls (counters above; the pantry POST route calls `addItems` only). Repeats: 0 |
| Regressions: earlier phases | PASS | Full unit and e2e suites above. `phase12a-empty.config.ts` `1 passed`, `phase12e-phone.config.ts` `1 passed` (empty databases, no setup project) |
| `normalize.ts` → `text.ts` move keeps cache keys | PASS | The bodies of `IRREGULAR`, `UNCHANGED`, `singularize`, `normalizeText` and `normalizeIngredientName` are identical (`diff` prints `SAME-BODIES`). `normalize.ts` re-exports them, and `text.ts` has no imports |

## Rulings on the builder's choices

- **The `setup` project (`tests/e2e/basics.setup.ts`).** Acceptable. It posts `{have: []}` only to the shared e2e database, so the specs that stand for an existing household aren't blocked by a sheet a real household would see once. It hides nothing a first-time user meets. A real first-time user still gets the sheet: nothing in app code reads the setup. The suite still covers an unanswered household: 5 builder tests and 7 verifier tests each start an empty server without the setup, and `phase12a-empty`/`phase12e-phone` run on empty databases with `projects: undefined`. All pass. One caution for later specs: anything that tests the question must use its own server, as these do.
- **Close, Escape and a tap outside count as Skip and are remembered.** Accepted. This matches "asked once, always skippable". Each sends `{have: []}`, as the browser tests show. The draft is discarded, as Cancel does in every sheet (12a).
- **On two pages the question shows at the preps step.** Accepted. The two-page form opens at the preps, with "Anything new?" as a link. Tying the sheet to that step alone would let a tablet user plan without being asked, which goes against the phase's reason. It is still shown before the plan is made, and BUILD_NOTES records it.
- **A measured basic opens its editor instead of cycling.** Accepted. A tracked amount has no low or out in the data model. Cycling it would write a meaningless status, and the editor is the existing way to change an amount.
- **Optional "Buy" copy not done.** Accepted: the spec marks it optional.

## Fix list for the builder

1. **A ticked basic is still bought under a recipe's usual wording.**
   - **What's wrong:** ticking a basic only covers names whose `matchKey` equals the basic's own. Recipes, imports and the app's own pickle template name these foods differently, so the first list still asks the user to buy what they just said they have. The Pantry page's Basics group has the same gap: with a staple "red pepper flakes" in the pantry, "Chili flakes" shows "Not listed" (`basicEntries(["chili flakes"], [red pepper flakes staple])` returns `[null]`), and tapping it adds a second staple.
   - **To reproduce:** `E2E_PORT=3113 npx playwright test tests/verifier/phase12f-basics.spec.ts -g "usual wording"`. It saves two recipes using "red pepper flakes", "fine sea salt", "low-sodium soy sauce" and "neutral oil", ticks Chili flakes, Salt, Soy sauce and Vegetable oil, and plans. The list shows all four (see `verification/phase-12f/verifier-shopping-after-basics-375x812.png`). For the unit test, run `npx vitest run tests/verifier/phase12f-basics.test.ts -t "covers a recipe"`.
   - **What passing looks like:** each basic covers these wordings, both on the shopping list and on the Pantry page's Basics group:
     - chili flakes: red pepper flakes, crushed red pepper, chilli flakes
     - salt: fine sea salt, flaky sea salt
     - soy sauce: low-sodium soy sauce
     - vinegar: white vinegar, distilled white vinegar
     - vegetable oil: neutral oil, canola oil

     Both verifier files then pass in full (`37 passed`, `7 passed`), and the full unit and e2e suites still pass. Keep different products apart: smoked paprika, red wine vinegar, tamari and sesame oil are not the basics they resemble, and none of this may touch hard-rule matching.
