VERDICT: FAIL

# Phase 12a verification: Look, menu and layout

Verified commit `c39d337` on branch `phase-12-dejeuner`. All runs had every API key unset and `MOCK_EXTERNAL=1`. The fresh clone used `E2E_PORT=3113` and the worktree used `E2E_PORT=3112`.

New verifier tests are in `tests/verifier/phase12a-look.spec.ts`, which has 14 tests. `VERIFY_SHOTS=1` writes its screenshots to `verification/phase-12a/verifier-*.png`.

As asked, I updated the out-of-date verifier tests. I changed only how they navigate and the renamed words: the menu instead of the nav bar, the "Déjeuner" home link instead of "Meal Planner", and Notes instead of Diary. The files are `phase7-diary.spec.ts`, `phase9-prep.spec.ts`, `final-acceptance.journey.ts`, `final-v1-acceptance.journey.ts` and `phase8-final.journey.ts`.

| Item | PASS/FAIL | Evidence |
|---|---|---|
| Fresh clone: `npm ci` | PASS | `git clone --branch phase-12-dejeuner … fresh-12a` gave `c39d337`, then `npm ci` returned `exit=0` |
| Fresh clone: `npm run typecheck` | PASS | `✓ Types generated successfully`, `exit=0` |
| Fresh clone: `npm run lint` | PASS | `eslint . --max-warnings=0`, `exit=0` |
| Fresh clone: `npm test` | PASS | `Test Files  56 passed \| 1 skipped (57)` and `Tests  2440 passed \| 1 skipped (2441)`, `exit=0` |
| Fresh clone: `npm run e2e` as committed | FAIL (expected) | `2 failed … 124 passed (7.9m)`. The failures were `phase7-diary.spec.ts:72` and `phase9-prep.spec.ts:51`, the out-of-date tests the builder reported. Both pass after my navigation update (next row). |
| Inv. 1: `npm run e2e` passes in full (worktree, tests updated) | FAIL | `E2E_PORT=3112 npm run e2e` gave `6 failed`, `134 passed (6.7m)`. All 134 earlier tests pass, including `phase7-diary.spec.ts:74` ✓, `phase9-prep.spec.ts:53` ✓, `phase3-nutrition` ✓ and all 15 builder `phase12a.spec.ts` tests ✓. The 6 failures are new verifier tests in `phase12a-look.spec.ts` that catch fix items 1–6. |
| Worktree typecheck and lint after test edits | PASS | `typecheck exit 0`, `lint exit 0` |
| `npm run e2e:journey` | PASS | `playwright test --config playwright.journey.config.ts` gave `✓ tests/journey/final.journey.ts:98:1 › the whole week, from an empty app`, `1 passed` |
| §5 passes (verifier journeys, updated) | PASS | `final-journey.config.ts`: `5 passed`, with `final-acceptance.journey.ts:92` ✓. `final-v1-journey.config.ts`: `✓ §5 final acceptance journey, all 13 steps`, `1 passed`. In step 14, the 780×844 side-by-side check passes (pair row below). Its portion, Swap and dry-weight parts belong to 12b–12d. |
| `phase8-final.journey.ts` (not a 12a item) | Pre-existing FAIL | It fails on `Expected length: 14 / Received length: 21` at line 190, because breakfasts came in Phase 10. The same failure happens at `e6e0b1c`, before 12a (`p8-before.log`: `✘ phase8-final.journey.ts:99:1`, `Expected length: 14`, `Received length: 21`). Navigation now works. `final-v1-acceptance` has replaced this journey and passes. |
| Every page at 375×812, 390×844, 780×844: no horizontal scroll, 44 px targets | PASS | `phase12a-look.spec.ts:275` ✓ covers 15 addresses plus `/login` and `/save`, at all 3 sizes, with the library sheet and menu open. It checks for window overflow, sideways scrolling in sheets, clipped elements and targets under 44 px. The builder's `phase12a.spec.ts:108` ✓ ×3 also passes. Screenshots: `verification/phase-12a/verifier-*-375.png` (21 files). |
| New look: type, colours, paper, masthead, menu, buttons | PASS | Fraunces and Figtree are computed and loaded, and dark `prefers-color-scheme` changes nothing (`phase12a-look.spec.ts:706` ✓). The builder screenshots match the proofs for paper, masthead, wordmark and brush buttons. The menu's 29 px title and 57 px rows come from the handoff `design.css` (`.sheet h2{font-size:29px}`, `.sheet .menurow{min-height:57px}`). |
| Two-page frame: sheets sit on the page that opened them | FAIL | At 780×844 the menu sheet measured `{"sheet":{"left":0,"right":440,…},"leftPage":{"left":0,"right":390}}`, so it crosses the seam by 50 px. In the proofs `Notebook-menu.png`, the sheet stops at the seam (x=390). The guide says: "Dim the originating page and block both leaves". See `verifier-library-sheet-780.png`. This is fix item 7. |
| Screenshots at 390×844 and 780×844 beside proofs | PASS | The builder's 46 PNGs in `verification/phase-12a/` are named after the proofs (`Notebook-*.png`, `*.png`, `*-375.png`). |
| 719 px one page, 720 px two, 1200 px book 780 centred | PASS | `phase12a.spec.ts:182` ✓ "one page under 720 px, two from 720, and a 780 px notebook centred above that" |
| Partner pair Today with This Week | PASS | `phase12a-look.spec.ts:315` ✓: `/today` and `/` both open as two pages at 780, one page at 390, and 3 meals with paintings on Today. See `verifier-pair-today-780.png` and `verifier-pair-week-780.png`. |
| Partner pair Batch preps with Review meals | FAIL | `phase12a-look.spec.ts:358` ✘ "controls and headings shown on both pages at /plan". 34 duplicates, for example `"Week of Feb 7, 2028"`, `"Shopping list (19)"`, `"Re-plan unlocked"`, and every meal row. See `verifier-plan-planned-780.png` beside the proof `Notebook-review.png`. This is fix item 3. |
| Partner pair Pantry with Shopping List | FAIL | Both pages open side by side (`:315` ✓), but they disagree. `phase12a-look.spec.ts:380` ✘ gave `"Pantry page shows ticked \"bell pepper\"": false` and `"Shopping List drops \"carrots\" added to the pantry": false`. In the same test, the API confirmed the pantry gained bell pepper and the list dropped carrots. See `verifier-pair-after-tick-780.png` ("Your pantry is empty" beside a ticked Bell pepper) and `verifier-pair-after-pantry-add-780.png`. This is fix item 2. |
| Five list pages keep scroll when a record opens | FAIL | `phase12a-look.spec.ts:434` ✘. Library, Prep, Foods and Profile pass (`verifier-record-{library,prep,foods,profile}-780.png`). Notes fails with `/notes scroll kept … Expected: <= 2, Received: 173`. The explore run measured `before {"top":604…}` and `after {"top":777…}`, and the day opens on the left page while the right page keeps Totals. This is fix item 4. |
| Menu reaches all 12 destinations; Log out logs out | PASS | `phase12a.spec.ts:283` ✓ "the menu reaches every destination, and Log out works" |
| Quick library sheet opens a card; Open library goes to full page | PASS | `phase12a-look.spec.ts:581` ✓: "Lemon Chickpea Skillet" goes to `/library?card=N` with that card open, and Open library goes to `/library`. |
| Every sheet: focus in, Tab inside, Escape and Close return focus, scroll unchanged | FAIL | `phase12a-look.spec.ts:512` ✘ `Table scene: focus moves in … Expected: true, Received: false` (×4: 390 and 780, Escape and Close). Explore output: `menu open: DIV … inDialog=true`, then `scene +650ms: BODY … inDialog=false`. The rest passes for Recipe library, Table scene and Edit the note: Tab and Shift+Tab stay inside, height is at most 93%, every leaf is inert, focus comes back and scroll is unchanged. This is fix item 5. |
| Cancel discards; reduced motion has no animation | PASS | The same test's Cancel and `reducedMotion: "reduce"` checks record no failures (only the 4 focus errors above). The builder's `phase12a.spec.ts:391` ✓ also passes. |
| Table scenes chosen and kept; Random never repeats and shows all four in four visits; no request carries the choice | PASS | `phase12a-look.spec.ts:599` ✓ covers 8 openings in a fresh browser (two rounds of four distinct scenes, no repeat), only the `mp_session` cookie, and no URL or body carrying `dejeuner.table` or the mode. With local storage blocked: "This browser can only keep your choice for this session." and Blue china (12) kept across 3 openings (`verifier-scene-session-only-375.png`). `phase12a.spec.ts:417` ✓. |
| No "Diary" text; `/diary` redirects to `/notes`; title and wordmark say Déjeuner | PASS | `phase12a-look.spec.ts:706` ✓. Explore output: `MEASURE /diary: 308 -> /notes`, `MEASURE /diary lands on /notes`. README line 1 is `# Déjeuner`. `phase12a.spec.ts:155` ✓. |
| axe: no serious or critical findings; text contrast WCAG AA | PASS | `phase12a-look.spec.ts:275` ✓ runs axe on every page at 3 sizes. Contrast is measured for all text: `VERIFIER axe left 1059 text nodes as "needs review" for contrast; each was measured by contrast() instead`. Text on the brush swatch has a lowest median of 7.24:1 and a lowest lightest-tenth of 4.97:1 (14 buttons). |
| Images under 3 MB | PASS | `find src/art -name "*.webp" … 1128 KB in 15 files`. Dishes are 300×300; scenes are 1024×1024. |
| No page loads a painting it doesn't show | FAIL | `phase12a-look.spec.ts:655` ✘ at 780×844, for example `"/pantry at 780: loaded scene-14…webp, shows no painting"`. The same happens on `/plan /shopping /library /prep /foods /notes /profile` (8 pages). It passes at 390. This is fix item 1. |
| Scene faces login, save-result and error pages, above the form on a phone | FAIL | Login and `/save` show the scene (`verifier-login-375.png`, `verifier-save-375.png`). The in-app error page (`src/app/(app)/error.tsx`) has none at 390: `phase12a-look.spec.ts:687` ✘ `a table scene at 390 … element(s) not found`. See `verifier-error-page-390.png` beside the proof `errorPage.png`. This is fix item 6. |
| Shopping section colours keyed by name | PASS | `phase12a-look.spec.ts:751` ✓ checks rgb values for all 12 sections |
| Saving strip: polite, time after 8 s, Try again, Dismiss | PASS | `phase12a-look.spec.ts:775` ✓ ("Still working (N s)" within 12 s, alert plus Try again, Dismiss) |
| Inv. 2 hard rules: nothing forbidden reaches the UI | PASS | 12a changes no server logic. `git diff e6e0b1c..c39d337 --stat -- src/app/api src/lib src/proxy.ts` lists only `src/lib/art.ts`, `src/lib/pantry/section-colors.ts` and `src/proxy.ts` (the `/diary` redirect). The adversarial unit tests pass in the 2440: pesto, fish sauce, Worcestershire, ghee and tahini cards in `phase11-library.test.ts:180-192`. In the browser, `phase5-week.spec.ts` ✓ (tahini never shown) and `phase10-breakfast.spec.ts` ✓ pass in the full run. |
| Inv. 3 secrets | PASS | Fresh clone `npm run build` with canary values for APP_PASSWORD, SESSION_SECRET, DATABASE_URL, AI_API_KEY, AI_PROVIDER, AI_MODEL, FDC_API_KEY, YOUTUBE_API_KEY, BLOB_READ_WRITE_TOKEN and BLOB_STORE_ID gave `build exit 0`. Grep of `.next/static` (55 files): `--- names:` (none), `--- values:` (none). |
| Inv. 4 schema validation, Inv. 6 no stored instructions | PASS | No server or database change in 12a (diff above). The unit suite covering these passes (2440 passed). |
| Inv. 5 at 375×812: no horizontal scroll, 44 px targets | PASS | See the every-page row. `phase9-prep.spec.ts` ✓ and `phase11-screens.spec.ts` ✓ phone checks also pass. |
| Inv. 7 call budgets | PASS | 12a adds no external calls (diff above). The counter-based budget tests in the unit suite pass, including repeats making 0 calls. |
| Auth: every page and API route without a session | PASS | `VERIFIER auth sweep: 65 API routes x 5 methods, open: []` (`phase11-screens.spec.ts:59` ✓). The new pages `/today /plan /shopping /notes /diary /design` and the rest gave `VERIFIER pages without a session: []` (`phase12a-look.spec.ts:795` ✓). |

## Builder deviations: decisions

| Deviation | Decision | Why |
|---|---|---|
| Scene art 1024 px wide instead of 1560 | Acceptable | Every source scene is 1024×1024 (`sips … art/11.png` gives `pixelWidth: 1024`). A 1560 px file could only be an upscale with no more detail and more bytes. The plan's other limits hold: WebP, under 3 MB. |
| `/` stays the full week; `/today` is a read-only stub until 12b | Acceptable | 12a requires Today in the menu and Today beside This Week, and both pass. Today's content (date heading, tabs, day arrows) is listed under 12b (plan line 546). |
| Fallback paintings: breakfast 4, lunch 3, dinner 10, extras 5 | Acceptable | The handoff's Today uses `meals=[[4,"Breakfast",…],[3,"Lunch",…],[10,"Dinner",…]]` (`icons.js:8`). The bread painting is "05 · Bread and wheat" (`Midjourney-shot-list.md`). |
| Ticking a shopping item doesn't refresh the Pantry page beside it | Not acceptable | The plan pairs Pantry with Shopping List side by side. Phase 5 says ticked items go into the pantry and nothing in the pantry appears on the list. Two pages showing opposite facts break that in both directions. This is fix item 2. |

## Fix list for the builder

1. **Paintings load on pages that don't show them (780×844).**
   - What's wrong: on `/plan`, `/pantry`, `/shopping`, `/library`, `/prep`, `/foods`, `/notes` and `/profile`, the default `ScenePage` renders on the right page before the page claims it, so a `scene-*.webp` downloads that never shows.
   - Reproduce: `E2E_PORT=3112 npx playwright test tests/verifier/phase12a-look.spec.ts -g "no page loads a painting"`. Or open `/pantry` at 780×844 in a fresh browser and watch for `scene-*.webp` in the network list.
   - Passing: the test passes. No page at 390 or 780 requests a painting that isn't drawn on screen.

2. **Pantry and Shopping List disagree side by side.**
   - What's wrong: at 780×844 on `/shopping`, ticking an item on the right adds it to the pantry (API confirms), but the left page still says "Your pantry is empty". Adding an item by hand on the left removes it from the list (API confirms), but the right page still lists it.
   - Reproduce: `-g "the pages side by side agree"`.
   - Passing: after each change, both pages show the server's state without reopening, and the test passes.

3. **`/plan` at 780 is not Batch preps beside Review meals.**
   - What's wrong: with a planned week, both pages show the same week view, with 34 identical controls and rows.
   - Reproduce: `-g "Plan my week sits beside Review meals"`. Compare `verifier-plan-planned-780.png` with the proof `Notebook-review.png`.
   - Passing: the left page is the batch-preps step ("Choose your batch preps") with no week grid. The right page is the meals to review. No control or heading appears on both pages, planned or not.

4. **Notes doesn't keep the list's place, and opens the record on the left.**
   - What's wrong: at 780×420 on `/notes`, choosing the third day in "Last 7 days" moves the list from scrollTop 604 to 777. The day opens on the left page while the right page always shows Totals.
   - Reproduce: `-g "in all five list pages"`.
   - Passing: like Library, Prep, Foods and Profile, opening a Notes record keeps the left list's scroll within 2 px and shows the record on the right page. The first record shows by default (the guide's "Partner pages" and the proofs `Notebook-notes.png` and `Notebook-seven.png`).

5. **The Table scene sheet doesn't take focus when it opens.**
   - What's wrong: after Open menu, then Table scene, `document.activeElement` is `BODY` at both 390 and 780.
   - Reproduce: `-g "every sheet"`.
   - Passing: focus is inside the "Table scene" dialog as soon as it shows, and the test passes.

6. **The in-app error page has no table scene on a phone.**
   - What's wrong: `src/app/(app)/error.tsx` renders only `Problem`.
   - Reproduce: `-g "the error page has the table scene"`. The test makes GET `/api/foods` return `{broken:true}` and opens `/foods` at 390×844.
   - Passing: a table scene shows above "Something went wrong" at 390 (as in the proof `errorPage.png`) and faces it at 780.

7. **Sheets cross the seam at 780.**
   - What's wrong: the menu, library and other sheets are 440 px wide from x=0, so they overlap the right page by 50 px.
   - Reproduce: open the menu at 780×844 and read the dialog's `getBoundingClientRect()`, which gives `right: 440` while the left page's is `right: 390`. See `verifier-library-sheet-780.png`.
   - Passing: in the two-page layout, every sheet's right edge is at or before the seam (≤ 390 at 780×844), as in `Notebook-menu.png`. Both pages stay dimmed and blocked.
