VERDICT: PASS

# Phase 12a verification, round 3: Look, menu and layout

Verified the fix commit `ddf3784` on branch `phase-12-dejeuner`. All runs had every API key unset and `MOCK_EXTERNAL=1`. The fresh clone used `E2E_PORT=3113` and the worktree used `E2E_PORT=3112`.

Both fixes from round 2 pass, and so do the new empty states. A failed first read leaves blank paper on the right page; the plan allows this (see the decisions below).

New verifier checks this round:
- In `tests/verifier/phase12a-look.spec.ts` (now 20 tests): a library search that matches nothing, and a list page whose first read fails.
- `tests/verifier/phase12a-empty.journey.ts`, run with `tests/verifier/phase12a-empty.config.ts`: a server with an empty database, checking that every menu page's right-hand page at 780×844 has something on it and loads only the painting it shows.

`VERIFY_SHOTS=1` writes the screenshots to `verification/phase-12a/verifier-*.png`.

| Item | PASS/FAIL | Evidence |
|---|---|---|
| Fresh clone: `npm ci`, typecheck, lint | PASS | `git clone --branch phase-12-dejeuner …` gave `ddf3784`. `npm ci` `exit=0`; typecheck `exit=0`; lint `exit=0` |
| Fresh clone: `npm test` | PASS | `Test Files  56 passed \| 1 skipped (57)` and `Tests  2440 passed \| 1 skipped (2441)`, `exit=0` |
| Fresh clone: `npm run e2e` | PASS | `exit=0`, `145 passed (6.8m)` |
| Fresh clone: `npm run e2e:journey` | PASS | `exit=0`, `✓ tests/journey/final.journey.ts:98:1 › the whole week, from an empty app`, `1 passed` |
| Fresh clone: verifier journeys (§5) | PASS | `final-journey.config.ts`: `5 passed`. `final-v1-journey.config.ts`: `✓ §5 final acceptance journey, all 13 steps`, `1 passed` |
| `phase8-final.journey.ts` (not a 12a item) | Pre-existing, out of scope | `Expected length: 14` / `Received length: 21`. This failed the same way at `e6e0b1c`, before 12a, because breakfasts arrived in Phase 10. It is not part of `npm run e2e` or `npm run e2e:journey`. `final-v1-acceptance` replaces it and passes. |
| Worktree `npm run e2e` with this round's checks | PASS | `E2E_PORT=3112 VERIFY_SHOTS=1 npm run e2e` gave `147 passed (6.8m)`, `exit 0`, with no failures. (An earlier run collided on port 3113 with my fresh-clone journeys in `pages-first.spec.ts`. Re-run alone it gave `✓ pages-first.spec.ts:41:1`, `1 passed`, and this clean run includes it.) Every `phase12a-look.spec.ts` test passes (✓ `:275` to `:967`). |
| Worktree empty-database check | PASS | `npx playwright test --config tests/verifier/phase12a-empty.config.ts` gave `✓ an empty app at 780x844: every menu page puts something on its right-hand page`, `1 passed` |
| Round 2 fix 1: Notes with no household | PASS | `:583` ✓, with "Set up your household" on the right page. The empty database shows the same: `verifier-empty-app-notes-780.png` has the heading and brush button on the right, and the left keeps "Add the people you cook for to keep notes.", as in the proof `Notebook-notesEmpty.png`. |
| Round 2 fix 2: Prep with every template deleted | PASS | `:601` ✓: the right page offers "New template" |
| New empty state: library search with no match | PASS | `:619` ✓. The list is empty and the right page offers an action. Tapping it clears the search, and the first card opens on the right (`verifier-library-no-match-780.png`). |
| New empty state: week, Today and Plan before setup face the table scene | PASS | `phase12a-empty.journey.ts` ✓. On `/today`, `/` and `/plan` the right page has a visible `[data-scene]`, and each loads exactly one scene file (`verifier-empty-app-today-780.png`). Library ("Add recipes by link"), Foods, Profile ("add each person"), Pantry and Shopping (Shopping List) and Prep (first template) each fill the right page in the empty app. No page loads a painting it doesn't show. |
| A failed first read: Load again on the left, blank paper on the right | PASS (allowed) | `:636` ✓: with GET `/api/prep?week=` answering 500, at 780 the left has **Load again**, the right has no record, and `no painting loaded for the blank page` (`[]`). Load again recovers and the first template opens on the right. See the decision below. |
| Round 1 fixes still hold | PASS | Paintings `:827` ✓. Pantry and Shopping List agree `:403` ✓ at both addresses (`VERIFIER /shopping reads after two changes: ["/api/pantry","/api/plan"]`). `/plan` `:358` ✓. Notes list and record `:472` ✓. Sheet focus `:662` ✓. Error page `:859` ✓. Sheets on their page `:732` ✓ and `:662` ✓. |
| Every page at 375×812, 390×844, 780×844: no horizontal scroll, 44 px targets | PASS | `:275` ✓ (15 addresses plus `/login` and `/save`, 3 sizes, with the menu and library sheet open). Builder's `phase12a.spec.ts` 16/16 ✓. Screenshots: `verifier-*-375.png`. |
| 719 / 720 / 1200; partner pairs side by side; five list pages keep scroll | PASS | `phase12a.spec.ts:182` ✓; `phase12a-look.spec.ts:315` ✓, `:358` ✓, `:403` ✓, `:472` ✓ |
| Menu reaches 12 destinations; Log out; quick library sheet | PASS | `phase12a.spec.ts:283` ✓; `phase12a-look.spec.ts:753` ✓ |
| Every sheet: focus in, Tab inside, Escape and Close return focus, scroll unchanged; reduced motion | PASS | `:662` ✓ (Recipe library, Table scene, Edit the note; 390 and 780) |
| Table scenes chosen and kept; Random; no request carries the choice | PASS | `:771` ✓; `phase12a.spec.ts:417` ✓ |
| No "Diary"; `/diary` redirects to `/notes`; Déjeuner | PASS | `:878` ✓; `phase12a.spec.ts:155` ✓ |
| axe: no serious or critical findings; WCAG AA contrast | PASS | `:275` ✓. `VERIFIER axe left 1056 text nodes as "needs review" for contrast; each was measured by contrast() instead`. Text on the brush has a lowest median of 7.24:1 and a lowest lightest-tenth of 4.97:1. |
| Images under 3 MB; no page loads a painting it doesn't show | PASS | `1128 KB in 15 files`; `:827` ✓; `phase12a-empty.journey.ts` ✓ |
| §5 passes | PASS | See the journey rows. Step 14's 780×844 side-by-side part passes (`:315` ✓). Its portion, Swap and dry-weight parts belong to 12b–12d. |
| Inv. 2 hard rules; Inv. 4; Inv. 6; Inv. 7 call budgets | PASS | No server change in 12a's fixes: `git diff --stat c040e3c..ddf3784 -- src/app/api src/lib src/proxy.ts` is empty, and round 2 showed the same for `c39d337..c040e3c`. The unit suite's adversarial and call-counter tests pass (2440). In the browser, `phase5-week.spec.ts` ✓ (tahini never shown) and `phase10-breakfast.spec.ts` ✓. The page-to-page re-reads are GETs that only read the database. |
| Inv. 3 secrets | PASS | Fresh clone at `ddf3784`: `npm run build` with canary values for the 10 secret names gave `build exit 0`. Grep of `.next/static` (55 files): `--- names:` (none), `--- values:` (none). |
| Auth | PASS | `VERIFIER auth sweep: 65 API routes x 5 methods, open: []`; `VERIFIER pages without a session: []` |

## Decisions

| Question | Decision | Why |
|---|---|---|
| A menu page whose first read fails: blank paper on the right until it loads, Load again on the left | Allowed | The plan asks the right page for "the first record by default, or the list's first useful action when it's empty". A failed read has neither a record nor an empty list; there is no list yet. For that case the guide says "A failed initial read offers Load again", and the proof `Notebook-notLoaded.png` puts **Load again** where the failed content belongs. Here that is the list's own page. A painting on the blank page would go against "no page loads a painting it doesn't show". The scene rule for error pages covers the route error page, which passes (`:859` ✓). `:636` confirms nothing stale shows, nothing is painted, and Load again recovers. |
| Scene art at 1024 px; `/today` as a stub; fallback paintings 4/3/10/5 | Acceptable (unchanged from round 1) | The sources are 1024×1024. Today's content is 12b. The fallback paintings match `icons.js:8` and the shot list's "05 · Bread and wheat". |
