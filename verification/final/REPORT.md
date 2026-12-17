VERDICT: PASS

Final acceptance (§5, all 13 steps) was run from a fresh clone of `dcdf701` (`verify phase-11: PASS`) in a scratch folder. It used an empty in-memory PGlite database at 375×812, with every service mocked. Every command ran under `env -i PATH HOME TMPDIR MOCK_EXTERNAL=1 E2E_PORT=3221`, so no API key was set (`env | grep -c` for key names: `0`). No real keys, `.env.local`, `.data/` or `smoke:live` were used. No app code was changed.

The new journey test is `tests/verifier/final-v1-acceptance.journey.ts`, with its config `tests/verifier/final-v1-journey.config.ts`. It repeats steps 1–11 from `final-acceptance.journey.ts`, which was not modified, and adds steps 12 and 13. The recipe page and the 20-line recipe file are generated inside the test, so no `*.jsonl` file is committed.

To run it: `E2E_PORT=3221 MOCK_EXTERNAL=1 npx playwright test --config tests/verifier/final-v1-journey.config.ts`.

## Fresh clone and global checks
| Item | PASS/FAIL | Evidence |
|---|---|---|
| `npm ci` | PASS | `ci exit 0` |
| `npm run typecheck` | PASS | `✓ Types generated successfully`, `TC=0` |
| `npm run lint` | PASS | `LINT=0` |
| `npm test` | PASS | `Test Files 54 passed \| 1 skipped (55)`, `Tests 2393 passed \| 1 skipped (2394)`, `TEST=0`. The skipped test is `phase10-legacy.test.ts`, which uses `describe.skipIf(!ready)` and needs a saved phase-9 database copy |
| `npm run e2e` (phone viewport) | PASS | `111 passed (1.5m)`, `E2E=0` |
| Builder journey (`npm run e2e:journey`) | PASS | `✓ tests/journey/final.journey.ts › the whole week, from an empty app`, `BJ=0` |
| Previous final journey (steps 1–11, `final-journey.config.ts`) | PASS | `✓ final-acceptance.journey.ts:90:1 › §5 final acceptance journey`, `OF=0` |
| **§5 journey, 13 steps** | PASS | `✓ final-v1-acceptance.journey.ts:192:1 › §5 final acceptance journey, all 13 steps (mocked, phone size) (8.7s)`, `1 passed` |
| Inv. 2: hard rules in the UI | PASS | Every step checks that the screen text doesn't match `sesame\|tahin\|za'atar\|hummus\|halva`. All 21 meals after step 4, every swapped or switched meal, the 21 re-planned meals and the prep bowl are checked against `sesame\|tahin\|za.?atar\|hummus\|halva\|gomasio\|benne`. The unit suite (2393 passed) includes the adversarial sneak-in tests (pesto, fish sauce, Worcestershire, ghee, tahini) |
| Inv. 3: no secrets in the client | PASS | Built with canary values for `AI_API_KEY`, `FDC_API_KEY`, `YOUTUBE_API_KEY`, `BLOB_READ_WRITE_TOKEN`, `APP_PASSWORD` and `SESSION_SECRET`: `BUILD=0`, `canary in static: 0`, `canary anywhere in .next excl cache: 0`. `grep -rl` in `.next/static`: `AI_API_KEY=0 OPENAI_API_KEY=0 FDC_API_KEY=0 YOUTUBE_API_KEY=0 BLOB_READ_WRITE_TOKEN=0 APP_PASSWORD=0 SESSION_SECRET=0 DATABASE_URL=0 api.openai.com=0 api.nal.usda.gov=0`. The journey's final page HTML contains no test password or session secret |
| Auth on every route | PASS | e2e `phase11-screens.spec.ts`: `VERIFIER auth sweep: 65 API routes x 5 methods, open: []`. Every page except `/login` and `/save` redirects to `/login`, and path tricks on `/save` leak nothing |
| Inv. 4, 6, 7: validation, no instructions, call budgets | PASS | Covered by the unit suite (2393 passed), including the mock-counter budget and "repeat = 0 calls" tests for every §2a row. In the journey, the directions planted in the recipe page (`description`, `recipeInstructions`, a step line) and in the file (`instructions`, `description`, `raw`) never appear in `/api/library` (`not.toContain("PLANTED")`) |
| Inv. 5: 375×812 | PASS | At every one of the 32 screenshots: `scrollWidth - innerWidth ≤ 0` and no visible tap target under 44 px (both asserted) |

## §5 journey steps (screenshots in `verification/final/`)
| Step | PASS/FAIL | Evidence |
|---|---|---|
| 1. Onboard 2 people, one with a sesame allergy | PASS | `/api/household`: people `[Alex, Sam]`, exactly 1 primary. Sam's sesame terms contain `tahini`; Alex has no rules. Survives a reload. `01-onboarded.png` |
| 2. Pantry from a photo and a typed list | PASS | Pantry is `[]` before the photo review is confirmed. The typed list then adds exactly 5 items (carrot, spinach, turkey, rice, cumin). `02a-photo-review.png`, `02b-pantry.png` |
| 3. Add 3 library links | PASS | 3 cards, each with a link to its source URL. `03-library.png` |
| 4. Two breakfasts (one searched, one typed), generate a week | PASS | My breakfasts has 2 (lentil card from search, "Eggs and toast" typed and reviewed). The week has 21 meals, a breakfast on all 7 days, all from My breakfasts, never the same 2 mornings running, 2 distinct. Library meals link to the pasted URLs. First-week Monday lunch is `idea`. `04a-breakfast-review.png`, `04b-my-breakfasts.png`, `04-week.png` |
| 5. Swap a dinner and a breakfast, switch a lunch off leftovers, take a person off a dinner | PASS | Wednesday breakfast and Thursday dinner titles change. Friday lunch becomes `idea`, Thursday dinner drops 4 → 2 servings, and the shopping list changes. Alex taken off Saturday dinner: servings −1, Alex not in eaters. `05-changes.png` |
| 6. Shopping list, check off 3 | PASS | 3 checked. Pantry has +3 items, each with an amount > 0. `06-shopping.png` |
| 7. Mark 2 meals cooked, one a breakfast | PASS | Monday dinner and Tuesday breakfast: the pantry preview lists items, the pantry snapshot changes after confirming, and no qty is below 0. `07a-cook-preview.png`, `07b-cooked.png` |
| 8. Day view shows macros, breakfast included | PASS | `total-kcal` matches `/[1-9][\d,]* kcal/`. 1 entry, which is Tuesday's breakfast, and its totals show protein. `08-day-macros.png` |
| 9. Quick-log a snack | PASS | "a banana" appears; 2 entries. The day total equals the sum of entries for every macro, and kcal rises. `09-snack.png` |
| 10. Undo one cooked meal | PASS | Undoing Tuesday breakfast returns the pantry snapshot exactly to its state before cooking. Monday dinner stays "Cooked". The diary keeps only the snack. `10-undone.png` |
| 11. Grain template to another grain, plan, make, pantry shows it | PASS | White rice → Farro (name follows), saved, planned at 3 batches, Made it → Add to pantry. `cooked farro` is in the pantry with grams > 0 and a "Use by" date. `11a-swap-grain.png`, `11b-planned.png`, `11c-made-it.png`, `11d-pantry.png` |
| 12a. Save with the save button, undo, save again | PASS | The script is copied from the setup page's "Copy the bookmark for a computer" and run on a fixture page with a strict CSP. A new tab shows `Saved: Final Journey Lemon Chicken` ("3 ingredients · Dinner"), and the `#` fragment is cleared. **Undo** → `Save undone`, and the card is gone (0 matches). Saving again → `Saved: …`, with exactly 1 card: `course: main`, meal types include dinner, `sourceUrl` is the canonical link, and no `PLANTED` text is stored. `12a-save-button-setup.png`, `12b-saved.png`, `12c-undone.png`, `12d-saved-again.png` |
| 12b. Generate a week, switch a lunch, and it is a prep bowl from step 11's batch | PASS | A protein prep was also made (Chickpeas, 3 batches → `cooked chickpeas` 1320 g), because a bowl needs a base and a protein. "Re-plan unlocked" then regenerates 21 meals, none with sesame. Wednesday lunch shows "Leftovers from Tuesday" → **Give it its own meal**. Output: `VERIFIER step 12 Wednesday lunch: {"title":"Prep bowl: farro and chickpeas","source":"prep","ingredients":["cooked farro","cooked chickpeas"]}`, and the UI title matches `/Prep bowl:.*farro/i`. `12e-protein-made.png`, `12f-week-regenerated.png`, `12g-prep-bowl-lunch.png` |
| 13a. Import 20 recipes (with a dressing and a no-ingredients line); AI read finishes | PASS | Import summary: New recipes `20`, Skipped `0`, and `The AI has read all 19 recipes.` `/api/library`: 20 "File …" cards. `File Tarragon Dressing` has `course: "dressing"` and is listed under Kind = extras, while a main is not. `File Cut Short Pie` has `state: "blank"` and shows "No ingredients yet". The other 19 are `read`. `13a-imported-and-read.png`, `13b-dressing-is-extra.png`, `13c-blank-card.png` |
| 13b. Import the file again: nothing changes | PASS | Already in your library `20`, New recipes `0`, `Nothing new for the AI to read.` The full `/api/library` JSON is byte-identical before and after. `13d-reimported-nothing-new.png` |
| 13c. Add the dressing to a dinner; it's on the shopping list | PASS | Saturday dinner → Add an extra → search "tarragon" → `Extra: File Tarragon Dressing` is shown under the dinner. `/api/plan` shopping includes tarragon, and the Shopping list shows "Tarragon · 1 bunch". `13e-dressing-on-dinner.png`, `13f-shopping-has-dressing.png` |

## Notes on how the journey was run (not failures)
- **Step 12, protein prep and batch size.** Bowls need a base and a protein (§4 phase 11, Prep bowls), and §5 step 11 makes only a grain. So the journey also makes a Chickpeas batch. Both batches are 3× so the week's meals can use some and a bowl still fits: with 1× batches, the re-plan put the farro and chickpeas into other meals, leaving less than a 2-person bowl (180 g grain + 150 g legume each). That is correct behaviour.
- **Step 12, choice of day.** The re-plan turned Friday's lunch (switched in step 5) into `Prep bowl: farro and chickpeas`. Bowls on consecutive days must differ, and only one bowl can be made from one grain and one legume, so Thursday correctly got a library lunch. The journey switches Wednesday, which has no bowl next to it. "Generate a week" is done with **Re-plan unlocked** on the current week, so the bowl falls inside the preps' use-by date (2027-06-12).
- **Out-of-date verifier test, not run by `npm run e2e`.** `tests/verifier/phase8-final.journey.ts` (run only through `phase8-journey.config.ts`) still expects a 14-slot week (`expect(planned).toHaveLength(14)`). That expectation is from before phase 10 and is not an app regression. Another session has uncommitted edits to that file, so it was not changed here.

## Live smoke
Not run, as instructed: this run was kept fully mocked, and the live `npm run smoke:live` run is the user's (`USER_TODO.md`).
