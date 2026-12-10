VERDICT: PASS

I verified phase 6 at commit `4b2ba2e` in a fresh clone in a temp folder. "Clean env" means `env -i PATH HOME TMPDIR MOCK_EXTERNAL=1` under `sandbox-exec`, with outbound network blocked except localhost. The network probe gave `000 curl_exit=7`. I added two test files: `tests/verifier/phase6-cooking.test.ts` (20 tests) and `tests/verifier/phase6-cooking.spec.ts` (2 tests). They are committed with my screenshots as `7f686f1 verify phase-6: PASS`. Every test passed the first time it ran against the app. The only fixes I made were to my own spec's selectors and expected values.

## Done when (Phase 6)
| Item | PASS/FAIL | Evidence |
|---|---|---|
| Fresh clone: `npm ci`, typecheck, lint, test, e2e (clean env, offline) | PASS | `NPMCI_EXIT=0`; `TC=0`; `LINT=0`; `TEST=0`, `Tests 1681 passed (1681)`; `E2E=0`, `60 passed`. With my files added: `Tests 1701 passed (1701)`, `62 passed`, typecheck and lint still 0 |
| Cooking leaves exactly the expected pantry amounts | PASS | 3 people, 1 guest and 3 leftover eaters give `servings 7`. Preview takes `{lentils:0.56 kg, onions:3.5, spinach:280 g}`. Pantry afterwards: `lentils [1.44,"kg",1440], onions [6.5,"item",975], spinach [20,"g",20]` ✓. Also correct when the next lunch is its own idea (2 servings), when a person is taken off (3), for an own-idea Monday lunch, for Sunday dinner including next Monday's lunch (4), and with earliest use-by taken first ✓ |
| Undo restores them exactly | PASS | Every pantry column (raw DB rows) equals the state before cooking. This covers a used-up entry, a split across two chicken entries, and a staple set to low. 3 more cook/undo rounds give the same result. A second undo is refused. 4 `cook_events` all have `undone_at` set. An entry the user deleted after cooking comes back with what was taken (`rice [200,"g",200]`) ✓ |
| Mixed units deduct correctly | PASS | All 6 conversions in one meal: cups from grams (flour 880 g), grams from cups (rice 2 cup), ml from cups (milk 3 cup), oz from lb (beef `[1,"lb",453.6]`), tbsp from ml (soy milk 940.85 ml), g from kg (potatoes `[1,"kg",1000]`). Undo restores all 6 exactly. In the UI, a weight-unit recipe taken from a cup entry shows 1 cup, and the pantry updates to match ✓ |
| Ticking off "2 lb chicken thighs" adds it | PASS | Two ticks at the same time add 1 entry: `{qty:2, unit:"lb", grams:907.2, kind:"tracked"}`, with use-by later than today. Calls `{ai:0, nutrition:0}`. The next cook preview takes 2 lb from it. Unticking removes it. In the UI, 3 ticked lines go into the pantry with dated `useBy` ✓ |
| Leftover lunches deduct nothing; Skipped deducts nothing | PASS | Cooking a leftover lunch is refused (preview too). Skipping a lunch and a dinner leaves the pantry rows unchanged and writes 0 `cook_events`. A skipped meal can't be cooked. UI skip: pantry unchanged ✓ |
| Never below zero; zero removes the item; staples never deducted, "running low?" asked | PASS | Taking 9999 g from 500 g removes the entry, and undo restores it. A request to take from a staple is refused (`/staple/`) and nothing changes. Preview lists staples under "Running low?" and sets them to Out when chosen; `qty` stays null ✓ |

## Global invariants and attacks
| Item | PASS/FAIL | Evidence |
|---|---|---|
| 1. Offline, no keys | PASS | See row 1 |
| 2. Hard rules | PASS | Skipping Sunday makes a new AI call for next Monday's lunch. I tested it with hostile AI answers (pesto, fish sauce, Worcestershire sauce, ghee, tahini) against peanut, sesame, vegetarian, shellfish and milk rules. The lunch shows `needs_pick`, `title:null`, and neither week's state matches those words ✓ |
| 3. No secrets in the browser | PASS | Built with canary values in every env var: `build=0`. In `.next/static`: `VERIFCANARY:0`, every key name `:0`, `api.openai.com:0`, `api.nal.usda.gov:0` |
| 4. AI validation, retry, clear error | PASS | Builder test "Sunday stays skipped even if no new lunch can be found" (bad AI answer gives `needs_pick`, no crash) passes. The phase 5 retry tests pass |
| 5. 375×812 layout | PASS | No horizontal scroll and no tap target under 44 px (checkboxes included). Screenshots: `verification/phase-6/verifier-cook-preview.png`, `verifier-cook-preview-edited.png`, `verifier-cooked.png`, `verifier-skipped.png`, `verifier-shopping-ticked.png` |
| 6. No recipe instructions stored | PASS | `cook_events.deductions` holds only the keys `items` and `staples`, with no recipe text |
| 7. Call budgets | PASS | Preview, cook, undo, skip and ticking every line: `{ai:0, nutrition:0}`. Skipping Sunday: ≤1 call (≤2 with hostile answers). Repeating skip / unskip / skip: `{ai:0, nutrition:0}` |
| Auth | PASS | Without a session, 6 pages answer `307 → /login`. 26 API routes × 5 methods, with no cookie and with a forged one, answer 401/405 (logout never 500) |
| Concurrency | PASS | 3 cooks sent at the same time: 1 succeeds and rice is deducted once. 2 undos at the same time: 1 succeeds |
| Cooked meal is protected | PASS | Swap, guest edits and skip are refused. A re-plan keeps the meal (same id and title, still cooked), and it can still be undone |
| Input validation | PASS | Negative and NaN amounts, bad dates, and extra keys are all refused by `cookBody`/`checkBody` |
| smoke:live | PASS | `Skipped: database, ai, nutrition, storage, youtube, fetcher` / `Ran: 0, failed: 0` |
| Regressions (phases 0–5) | PASS | All earlier builder and verifier tests are among the 1701 unit and 62 e2e passes |

No fix items.
