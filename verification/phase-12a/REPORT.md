VERDICT: FAIL

# Phase 12a verification, round 2: Look, menu and layout

Verified the fix commit `c040e3c` on branch `phase-12-dejeuner`. All runs had every API key unset and `MOCK_EXTERNAL=1`. The fresh clone used `E2E_PORT=3113` and the worktree used `E2E_PORT=3112`.

All 7 fixes from round 1 pass. I extended the verifier spec `tests/verifier/phase12a-look.spec.ts`, which now has 19 tests. It now covers:
- the Pantry and Shopping List pair from both addresses, with a check that the cross-page re-reads don't loop
- `/plan` for planned and unplanned weeks
- the Notes record on the right
- sheet placement at 719, 720, 780 and 1200 px
- empty list pages

Two empty list pages still leave the right page blank where the plan asks for the list's first useful action.

`VERIFY_SHOTS=1` writes the screenshots to `verification/phase-12a/verifier-*.png`.

| Item | PASS/FAIL | Evidence |
|---|---|---|
| Fresh clone: `npm ci`, typecheck, lint | PASS | `git clone --branch phase-12-dejeuner …` gave `c040e3c`. `npm ci` `exit=0`; `✓ Types generated successfully` `exit=0`; `eslint . --max-warnings=0` `exit=0` |
| Fresh clone: `npm test` | PASS | `Test Files  56 passed \| 1 skipped (57)` and `Tests  2440 passed \| 1 skipped (2441)`, `exit=0` |
| Fresh clone: `npm run e2e` (committed tests, including round 1's verifier spec) | PASS | `exit=0`, `140 passed (6.5m)` |
| Fresh clone: `npm run e2e:journey` | PASS | `exit=0`, `1 passed (14.7s)` |
| Fresh clone: verifier journeys (§5) | PASS | `final-journey.config.ts`: `5 passed`. `final-v1-journey.config.ts`: `1 passed` (all 13 steps). |
| `phase8-final.journey.ts` (not a 12a item) | Pre-existing FAIL | `Expected length: 14`, `Received length: 21`. It failed the same way at `e6e0b1c`, before 12a: breakfasts arrived in Phase 10. `final-v1-acceptance` replaces it and passes. |
| Inv. 1 in the worktree with the updated spec: `npm run e2e` | FAIL | `2 failed`, `142 passed (6.9m)`. The only failures are `phase12a-look.spec.ts:583` (Notes empty) and `:601` (Prep empty), which are fix items 1 and 2. Worktree typecheck and lint: `exit 0`. |
| Round 1 fix 1: no page loads a painting it doesn't show | PASS | `phase12a-look.spec.ts:784` ✓ checks every address at 390 and 780 in fresh browsers |
| Round 1 fix 2: Pantry and Shopping List agree | PASS | `:403` ✓ at `/shopping` and ✓ at `/pantry`. A tick on the right shows on the left Pantry, and food added on the left leaves the right list. Re-reads after two changes: `VERIFIER /shopping reads after two changes: ["/api/pantry","/api/plan"]` (same for `/pantry`), so no loop. See `verifier-pair-shopping-after-tick-780.png`. GET `/api/plan` and `/api/pantry` only read the database (`getPlanState`), so this adds 0 external calls. |
| Round 1 fix 3: `/plan` is Batch preps beside Review meals | PASS | `:358` ✓. A planned week has no control or heading on both pages; batch preps are on the left and meals (`…dinner` rows) only on the right. An unplanned week (reached with the right page's Next week) has "Make the plan" only on the left, and the right page says "Choose its batch preps and make the plan on the facing page." See `verifier-plan-planned-780.png` and `verifier-plan-unplanned-780.png`. |
| Round 1 fix 4: Notes keeps the list's place; the day opens on the right | PASS | `:472` ✓ at 780×420. Picking a day keeps scroll within 2 px. The right page shows that day's `diary-date`, Totals and Eaten, and none of them are on the left. See `verifier-record-notes-780.png`. On a phone, `phase7-diary.spec.ts` ✓. |
| Round 1 fix 5: Table scene sheet takes focus | PASS | `:619` ✓ "every sheet: focus in, Tab kept inside, Escape and Close return focus…" at 390 and 780, for Recipe library, Table scene and Edit the note |
| Round 1 fix 6: error page has the table scene | PASS | `:816` ✓: above the message at 390 and on the facing page at 780 (`verifier-error-page-390.png`, `verifier-error-page-780.png`) |
| Round 1 fix 7: sheets stay on the page that opened them | PASS | `:689` ✓ and `:619` ✓. At 720, 780 and 1200 the sheet's right edge is at or before the seam and it fills the left page. The cover dims both pages. At 719 and 390 the sheet is as wide as the page. See `verifier-menu-720.png` and `verifier-library-sheet-780.png`. |
| Every page at 375×812, 390×844, 780×844: no horizontal scroll, 44 px targets, axe, contrast | PASS | `:275` ✓ (15 addresses plus `/login` and `/save`, 3 sizes, with the menu and library sheet open). `VERIFIER axe left 1056 text nodes as "needs review" for contrast; each was measured by contrast() instead`. Text on the brush has a lowest median of 7.24:1 and a lowest lightest-tenth of 4.97:1. The builder's `phase12a.spec.ts` 15/15 ✓. |
| 719 / 720 / 1200 breakpoints; partner pairs side by side | PASS | `phase12a.spec.ts:182` ✓ and `phase12a-look.spec.ts:315` ✓ |
| Five list pages keep scroll; first record shows by default | PASS | `:472` ✓ for Library, Prep, Foods, Profile and Notes |
| Empty list: its first useful action on the right | FAIL | Library ("Add recipes by link"), Foods ("Add food to your pantry") and Profile ("Who do you cook for? Add each person on the left.") pass. In an empty app at 780 the explore run gave `EMPTY /notes: right="" actions=[] scene=0 \| left="Notes Add the people you cook for to keep notes. Set up your household"`. `:583` ✘ `the first useful action, on the right page … element(s) not found` (`verifier-notes-empty-780.png`; proof `Notebook-notesEmpty.png`). With every template deleted (starters stay deleted, `src/lib/prep/store.ts:75`), `:601` ✘ `a first useful action on the right page … element(s) not found` (`verifier-prep-empty-780.png`). These are fix items 1 and 2. |
| Menu: 12 destinations and Log out; quick library sheet | PASS | `phase12a.spec.ts:283` ✓; `phase12a-look.spec.ts:710` ✓ |
| Sheets: Cancel discards; reduced motion has no animation | PASS | `:619` ✓ |
| Table scenes: chosen and kept; Random rules; no request carries the choice | PASS | `:728` ✓ (8 openings, two rounds of four distinct scenes, session-storage fallback); `phase12a.spec.ts:417` ✓ |
| Name: no "Diary"; `/diary` redirects to `/notes`; Déjeuner | PASS | `:835` ✓ and `phase12a.spec.ts:155` ✓ |
| Images under 3 MB | PASS | `1128 KB in 15 files` |
| Builder deviations | Decided | Scene art at 1024 px: acceptable, because the sources are 1024×1024. `/today` as a stub: acceptable, because its content is 12b. Fallback paintings 4/3/10/5: acceptable, because they match `icons.js:8` and the shot list's "05 · Bread and wheat". Pantry not refreshing: fixed (round 1 fix 2). |
| Inv. 2 hard rules; Inv. 4; Inv. 6; Inv. 7 call budgets | PASS | The fix changes no server code: `git diff --stat c39d337..c040e3c -- src/app/api src/lib src/proxy.ts` is empty. The unit suite's adversarial and counter tests pass (2440). In the browser, `phase5-week.spec.ts` ✓ (tahini never shown) and `phase10-breakfast.spec.ts` ✓. |
| Inv. 3 secrets | PASS | Fresh clone at `c040e3c`: `npm run build` with canary values for the 10 secret names gave `build exit 0`. Grep of `.next/static` (55 files): `--- names:` (none), `--- values:` (none). |
| Inv. 5 phone layout | PASS | `:275` ✓ at 375×812. Screenshots: `verification/phase-12a/verifier-*-375.png` |
| Auth | PASS | `VERIFIER auth sweep: 65 API routes x 5 methods, open: []`; `VERIFIER pages without a session: []` |

## Fix list for the builder

1. **Notes with nobody to keep notes for leaves the right page blank.**
   - What's wrong: at 780×844, with no household, the left page has "Add the people you cook for to keep notes." and the **Set up your household** link. The right page is empty paper. The plan says "the open record shows on the right. That's the first record by default, or the list's first useful action when it's empty". The proof `Notebook-notesEmpty.png` shows **Set up your household** on the right page.
   - Reproduce: `E2E_PORT=3112 npx playwright test tests/verifier/phase12a-look.spec.ts -g "Notes with nobody"`. The test answers `/api/intake` with `person: null`, which is the server's own answer for an empty household. Or start the app with an empty database and open `/notes` at 780×844.
   - Passing: at two pages, the right page shows the Set up your household action (any link or button with that text), and the test passes. On a phone it stays as it is.

2. **Prep with no templates leaves the right page blank.**
   - What's wrong: Starter templates can each be deleted and stay deleted. When all are gone, at 780×844 the left page shows only Templates and **New template**, and the right page is empty paper. `RecordList` in `Prep.tsx` has no `empty`, unlike Library, Foods and Profile.
   - Reproduce: `-g "Prep with every template deleted"`. The test answers `/api/prep?week=` with `templates: []`.
   - Passing: with an empty template list at two pages, the right page offers the list's first useful action (for example New template), and the test passes.
