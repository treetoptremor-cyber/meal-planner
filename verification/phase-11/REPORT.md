VERDICT: FAIL

Phase 11 (commits 5e700da..9bcbea9), checked from a fresh clone at 9bcbea9 with `npm ci`, every API key unset and `MOCK_EXTERNAL=1`. The 11 tests that phase 11 made out of date were updated (see the section after the table). The verifier's new tests are `tests/verifier/phase11-library.test.ts`, `tests/verifier/phase11-import.test.ts` and `tests/verifier/phase11-screens.spec.ts`.

| Item | PASS/FAIL | Evidence |
|---|---|---|
| Inv 1: typecheck, lint, test, e2e with no keys | FAIL | `npm run typecheck` exit 0; `npm run lint` exit 0; `npm run e2e`: `105 passed (1.4m)`, `E2E=0`; `npm run e2e:journey`: `1 passed`. `npx vitest run` (out-of-date tests updated): `Tests 2 failed / 2351 passed / 1 skipped`. The 2 failures are fix items 1 and 2. |
| Inv 2: no meal that breaks a hard rule reaches the UI | PASS | `phase11-library.test.ts` "50 randomized plans": the hostile mock AI picks rule-breaking, unread, extra and made-up card IDs and writes meals with pesto, fish sauce, Worcestershire, tahini, shrimp paste, satay and chicken stock. Lunches are switched and dinners swapped. `VERIFIER 50 hostile plans: 7792 ready meals checked against eaters' rules, 202 AI calls answered by the hostile mock`, violations `[]` |
| Inv 3: no secret in `.next/static` | PASS | `npm run build` with placeholder values in every secret variable: `BUILD=0`. Grep of `.next/static` for the placeholder values and for AI_API_KEY, FDC_API_KEY, YOUTUBE_API_KEY, BLOB_READ_WRITE_TOKEN, SESSION_SECRET and APP_PASSWORD: `GREP_HITS= 0` |
| Inv 4: an invalid AI answer gets one retry, then a clear error | FAIL | `phase11-import.test.ts`: `VERIFIER batch invalid answer: 1 batch job(s), 3 requests answered, 10 cards left unread, failed=10`. There is no retry in batch mode. The same invalid answer without batch mode is retried (control test passes, 4 requests). See fix 1. |
| Inv 5: 375×812, no horizontal scroll, tap targets ≥44 px | PASS | `phase11-screens.spec.ts`: overflow `0px` and `small targets 0` on each screen. Screenshots: `verification/phase-11/verifier-save-button-setup.png`, `verifier-save-saved.png`, `verifier-save-logged-out.png`, `verifier-save-ask.png`, `verifier-import-done.png`, `verifier-library.png`, `verifier-check-these.png`, `verifier-week-with-extra.png`, `verifier-profile-packed-days.png` |
| Inv 6: no instructions stored | PASS | `phase11-import.test.ts` "no instructions from any field": nothing from instructions, recipeInstructions, description, raw or keywords, and no direction planted in an ingredient line, is in library_cards, api_cache, imports or any prompt. The screens spec: a direction planted in a page's recipeIngredient is not stored (`not.toMatch(/Bring to a boil\|simmer 20/)`) |
| Inv 7: call budgets; an exact repeat makes 0 calls | FAIL | Mostly holds (rows below). The exception: switching a lunch makes 2 calls when the first written lunch breaks a rule: `VERIFIER lunch switch after a rule-breaking answer: 2 AI calls`. See fix 2. |
| Auth: every page and API route without a session | PASS | `VERIFIER auth sweep: 62 API routes x 5 methods, open: []`. Every app page returns 307 to /login. `/save` returns 200 as a shell. Tricks on the /save path (`/save/../api/library`, `/SAVE`, encoded variants) leak no library data |
| Save script: allowed fields only (plain, @graph, array); no instructions or description | PASS | Builder e2e `phase11-save.spec.ts` (3 variants) passes in the clean run. Verifier: nested `@graph`→array Recipe with planted description, recipeInstructions, step, comment, articleBody, breadcrumbs: the payload outside the ingredient lines has no `PLANTED`, and its keys are within the allowed list |
| CSP-blocked page still gets its recipe to /save | PASS | Verifier spec: page CSP `default-src 'none'; connect-src 'none'; form-action 'none'` gives `Saved: Verifier Lentil Soup`, and the address fragment is cleared (`hash === ""`) |
| Selected text keeps only ingredient lines; with neither, nothing is saved and the app says what to do | PASS | `tests/unit/save.test.ts` "keeps only ingredient-like lines" and "saves nothing for …" pass; builder e2e "a page with no Recipe data" passes |
| Saving: 1 AI call, no fetch; again 0 calls and "Already saved"; Undo | PASS | `phase11-import.test.ts` "save button budgets": ai 1, fetcher 0, then `already` with ai+fetch+FDC = 0; unit "can be undone" passes |
| Saving a link that is a blank card fills it in | PASS | unit `save.test.ts` "fills in a blank card…" passes |
| No key or wrong key asks first; invalid or oversized data refused | PASS | verifier: wrong key gives `confirm`, 0 cards, 0 calls; 16 KB+ gives 413; localhost link gives 400 |
| Logged out: finishes after login without tapping again | PASS | verifier spec "logged out": the login form is shown, the data is not in the URL, and after login the save completes (keyless, so it asks first, per plan) |
| AI failure: saved unread with lines; Read again = 1 call, no fetch | PASS | unit `save.test.ts` "keeps the lines when the AI call fails…" passes |
| Setup page shows iPhone, computer and Android; copied script works | PASS | builder e2e "set up the button, copy it…" passes; `verifier-save-button-setup.png` |
| Import: 600 lines, chunks, no fetch, every line accounted for | PASS | unit `import.test.ts` "a file of 600 lines" passes. Verifier: 7 private or unsafe links (127.0.0.1, [::1], 10/8, 192.168/16, 169.254.169.254, file:, data:) are skipped, fetcher 0 |
| Import: exactly 1 batch job, ≤10 per request, no blanks or skipped lines | PASS | verifier: 25 recipes give `batches 1`, `items 3`, each ≤10 links |
| ~10 MB file: no request over 4 MB, inside time limit | PASS | unit `import.test.ts` "a file of about 10 MB" passes in the clean run |
| Fields outside the allowed list are never stored | PASS | see Inv 6 |
| A blank line becomes a blank card; a later import fills it | PASS | unit "fills in a blank card once the file has its ingredients" passes; `verifier-library.png` shows "Verifier blank line" |
| Re-import an unchanged file: nothing added, no job | PASS | verifier: second import gives `counts {new 0, already 25}`, batches still 1, ai+fetch+FDC = 0 |
| A longer file sends only its new lines | PASS | verifier: second job holds dishes 12–14 only |
| Edited card left alone; deleted stays deleted; bring-back makes 0 calls | PASS | unit `import.test.ts` "never changes a card the user edited", "leaves a deleted recipe deleted", "brings a deleted recipe back…, with no AI call" pass |
| Save button and file recognize the same recipe across link spellings | PASS | verifier: save then file with `VERIFIER-KITCHEN…/v-1/?utm_source=feed#top` gives `already 1`; file then save with `?ref=pin` gives `already`, 0 calls, 2 cards total |
| Keywords: Main+Dinner, Side+Dinner, Lunch, Brunch, Sauce/Dressing | PASS | verifier `it.each` on `sortByKeywords`: 8 cases pass |
| No keywords or category: Check these, never planned | PASS | verifier: the "Unsorted mystery" card is absent across generate and 2 re-plans; `verifier-check-these.png` |
| Quick with no time counts as ≤30 min | PASS | verifier `saysQuick(["Quick"])`, `saysQuick(["30 Minutes or Less"])`; unit "gives 30 minutes for a keyword…" passes |
| Nut-Free or Vegetarian keyword never passes a hard rule | PASS | unit `sorting.test.ts` "are not loosened by a … keyword" passes |
| Unread whole-line checks (chicken thighs, tahini) | PASS | verifier: vegetarian+sesame household; adding as an extra and as a breakfast is refused with 0 calls |
| Planner never shortlists unread; adding one by hand = 1 call | PASS | verifier hostile plans: an unread card never planned. Verifier "unread breakfast card set on a morning by hand": ai 1 |
| AI read: 25 new gives 1 job of 3 requests | PASS | verifier (as above) |
| Imported cards use the AI's names | PASS | unit "uses the AI's ingredient names, never names split by code" passes |
| Batch mode off: 3 ordinary calls; stop and resume sends the rest | PASS | unit "runs the same 3 requests as ordinary calls…" passes |
| A failed request leaves its recipes unread; Read again sends only those | PASS | verifier (no batch mode, request with dish 0 always invalid): ≤10 unread, then Read again makes ai 1, fetch 0, all read |
| Edited card keeps its edits; disagreement goes to Check these; nutrition waits | PASS | unit `import.test.ts` "keeps what the user edited…", "puts a disagreement…", "doesn't look up nutrition until…" pass |
| Extras: 50 plans never put an extra in a slot | PASS | unit `extras.test.ts` 50-plan test passes; verifier hostile plans (an extra's ID was offered as a pick) never show it as a meal |
| Extras on a meal, day and week: shopping, 0 calls; rule-breakers refused; a new person takes one off | PASS | verifier: pesto (peanut) refused on meal and week, Caesar/Worcestershire (vegetarian) refused on a day, the lemon dressing added and on the shopping list, ai 0. Unit "takes an extra off, with a note…" passes |
| Extras keep their place through a swap and a re-plan | PASS | verifier: `[["Garlic bread", day 3, "dinner"]]` after a swap and a re-plan |
| Making an extra deducts; undo restores exactly; meal macros include it | PASS | unit `extras.test.ts` "takes its food out of the pantry… undo puts it back exactly", "counts an extra on a meal in that meal's macros…" pass |
| ≥40 cards: exactly 1 call; 3 alternates; 3 swaps 0 calls | PASS | verifier with 45 cards: ai 1, every dinner `altCards` length 3, 3 swaps make 0 calls and give 3 titles |
| An off-shortlist or rule-breaking pick never reaches the week | PASS | verifier hostile plans (picks are trap IDs and 999999) |
| Pick call fails: week filled from code's scores | PASS | unit "fills the week from code's scores when the call fails, and says so" passes |
| Swapping an AI-written meal = 1 call, 1 meal | PASS | verifier: empty library dinner has `alternates []`; swap gives ai 1, new title, source ai |
| Lunch switch: 0 calls with a bowl or quick card, 1 when neither fits; switch back restores | FAIL | Quick card: ai 0, servings −2, and back restores servings and shopping (verifier PASS). Neither fits and the first written answer breaks a rule: **2 calls**. Fix 2 |
| Prep bowls: no tahini dressing (renamed); not before ready or after use-by; cook then undo is exact | PASS | unit `library-planning.test.ts` "prep bowls" block (5 tests) passes |
| Packed days; "doesn't keep" never before a leftover lunch | PASS | unit "gives a packed day a lunch that packs well", "never plans a card that doesn't keep…" pass |
| Every new screen at 375×812, and §5 passes | PASS | see Inv 5; `npm run e2e:journey`: `✓ the whole week, from an empty app`, steps 1–13 |
| Regressions (phases 0–10) | PASS | Full vitest: every earlier verifier and unit test passes after the 11 updates; e2e 105/105 |

## The 11 out-of-date verifier tests

Each was confirmed to fail only for a reason the plan lists under "Earlier checks this phase changes". Each was updated to change only that:

- `phase5-planner.test.ts`, three tests ("8 safe library dinners…", "library path: urgent foods…", "nothing already in the pantry…"): `ai 0` becomes `ai 1`. Where meaningful, a check that no meal is AI-written was added. Everything else is unchanged.
- `phase5-planner.test.ts` "one bad option in a slot…": AI-written lunches and dinners no longer keep alternates. Each swap is now asserted to make exactly 1 call and return a new AI meal. Breakfast swaps stay at 0 calls, because breakfast options keep their 2 alternates (Phase 10).
- `phase5-fix1.test.ts` (2 tests): `0` becomes `1` call, plus no AI-written meal.
- `phase10-breakfast.test.ts`, 4 tests: `ai 0` is replaced by `pickCallOnly`, which asserts exactly 1 call, no slot marked `write`, no breakfast asked for, and no AI-written meal. The re-plan in the "12 My breakfasts" test asserts ≤1 call (0 when the same question comes from the cache) with nothing written.
- `phase10-breakfast.test.ts` golden test: the only difference is Thursday's lunch after it is switched to its own meal (3 lines). It was the 25-minute dinner card "Bean tacos" (library) and is now the AI-written "Black bean rice bowl". Phase 11 allows only a bowl, a lunch-tagged or ≤20-minute card, or an AI lunch, and none of the fixture's cards qualify. Servings, eaters, guests, kind and every dinner still match the phase-9 golden. The test substitutes just that line, and the golden file is unchanged.

## Fix list for the builder

1. **An invalid answer inside a batch job is not retried (§3 invariant 4).** In batch mode, `collect()` in `src/lib/library/import.ts` marks a request whose answer fails validation as `failed` straight away. Invariant 4 needs one retry first. Phase 11's precedence covers earlier phases and §1–§2a, not the §3 invariants. Ordinary-call mode already retries, so the two modes behave differently.
   - Reproduce: `npx vitest run tests/verifier/phase11-import.test.ts -t "batch mode: a request whose answer is invalid"`. Output: `VERIFIER batch invalid answer: 1 batch job(s), 3 requests answered, 10 cards left unread, failed=10`.
   - Passing looks like: the requests whose answers were invalid are sent once more automatically, all together in one follow-up batch job or call per 10 recipes, with no Read again needed. Only if the retry is also invalid are the recipes left unread, with Read again offered. The test above passes (0 unread after `advanceImport`), and the budget test "25 new recipes: 1 batch job of 3 requests" still passes when every answer is valid.
2. **Switching a lunch to an AI-written lunch makes 2 calls when the first answer breaks a hard rule (§2a: "0, or 1 when only an AI-written lunch fits"; Done when: "and 1 when neither does").** `fillLunch` in `src/lib/plan/fill.ts` calls `writeMeal(..., { retry: true })`. That retries a rule-breaking answer, which is a hard-rule rejection, not an invalid schema. Swap and Something new already stop at 1 call.
   - Reproduce: `npx vitest run tests/verifier/phase11-library.test.ts -t "makes at most 1 call"`. Output: `VERIFIER lunch switch after a rule-breaking answer: 2 AI calls`.
   - Passing looks like: the switch makes exactly 1 call. If the written lunch breaks an eater's rule, the lunch shows "needs a pick" (or a clear error, like swap's `NO_SAFE_IDEA`), with no second call and nothing unsafe shown. A schema-invalid answer may still take invariant 4's one retry. The test above passes.
