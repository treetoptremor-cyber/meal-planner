VERDICT: PASS

I verified phase 7 at commit `1c94b9a` in a fresh clone in a scratch folder. "Clean env" means `env -i PATH HOME TMPDIR MOCK_EXTERNAL=1` under `sandbox-exec`, with all outbound network blocked except localhost. The network probe gave `000 curl_exit=7`. I added two test files: `tests/verifier/phase7-tracking.test.ts` (18 tests) and `tests/verifier/phase7-diary.spec.ts` (2 tests). They are committed with my screenshots as `b04a3d9 verify phase-7: PASS`. I changed no app code. The only fixes I made were to my own spec's selectors.

## Done when (Phase 7)
| Item | PASS/FAIL | Evidence |
|---|---|---|
| Fresh clone: `npm ci`, typecheck, lint, test, e2e (clean env, offline) | PASS | `NPMCI_EXIT=0`; `TC=0`; `LINT=0`; `TEST=0`, `Tests 1728 passed (1728)`; `E2E=0`, `65 passed`. With my files added: `Tests 1746 passed (1746)`, `67 passed`, typecheck and lint still 0 |
| Cooked logs 1 serving per eater; Ate it does the same for a leftover lunch | PASS | Dinner with eaters [Ana, Cy] plus 3 guests: rows for Ana and Cy only, `servings 1`, on the meal's date, `{ai:0, nutrition:0}`. kcal equals the FDC salmon and potato values per 100 g × grams. Ate it logs the lunch's own eaters (Ana, Bo) with the same per-serving totals as the dinner, `{ai:0, nutrition:0}`. A cooked own-idea lunch logs only its eaters. UI: Who ate shows 1 for each person (`verifier-who-ate.png`, `verifier-ate-it.png`) |
| Who ate and servings can be edited | PASS | `setAte` with 1.5 and 0.5 gives totals of 1.5× and 0.5× the single serving (±1 kcal rounding). Taking Bo off removes his entry, and undoing cooking removes all entries. In the UI, + makes it 1.5, and the diary entry shows `1.5` |
| Daily totals = sum of entries | PASS | Meals, a leftover, servings 1.5 and 5 quick logs over 3 days: kcal, protein, carbs, fat and fiber each equal the sum of the entries on every day. Each 7-day row equals that day's diary, and the average is the mean of the logged days (±0.5). "2 eggs and toast" is within 1% of the FDC fixtures. In the UI, the totals for kcal, protein and fiber equal the sum of the entries before and after + |
| Editing servings updates the totals | PASS | `setServings(stew, 0.5)` gives `round(600×0.5)`, and the day still equals the sum. Same after `setServings` ×2 and after removing an entry. In the UI the total goes up after +, and the sums still match |
| Estimates clearly labeled | PASS | When FDC has no match: `isEstimate:true` on the entry, each part, the day and the 7-day row. When one ingredient of a dish has no match, that whole dish uses the estimate (`[true,false]`), kcal = 321 + the banana's USDA value. In the UI there is an "Estimate" badge on the entry and the Totals, plus "(estimate)" on the part. A USDA-only entry has no badge (`verifier-diary-day-targets.png`) |
| A person without targets sees totals only | PASS | Without targets, `targets:null`. With partial targets `{protein:100}`, only protein has a target. In the UI, a person without targets has `progressbar` count 0 and no " of " in any of the 5 totals (`verifier-diary-no-targets.png`). A person with targets has 3 progress bars and shows "of 1,800 kcal" |
| Quick log: 1 AI call even when the FDC match fails; same text again makes 0 | PASS | No FDC match: `ai=1`. Repeating it, including another person and different case or spaces: `{ai:0, nutrition:0}`. With FDC search and foods both down: `ai=1`, and the estimate is kept. "3 eggs" after "2 eggs": `{ai:1, nutrition:0}`. 5 identical quick logs at the same time: `ai=1` |
| Daily view with a person switcher that defaults to the primary person, plus a 7-day summary | PASS | Unit test: `getDiary(date)` returns the primary person. In the UI, the primary person's toggle is `aria-pressed=true` on load, there are 7 rows in "Last 7 days", and the average is shown |

## Global invariants and attacks
| Item | PASS/FAIL | Evidence |
|---|---|---|
| 1. Offline, no keys | PASS | See row 1 |
| 2. Hard rules | PASS | Tested a cooked dinner with shrimp, fish sauce and pesto. Adding a person with a shellfish rule through Who ate is refused (`/rules/`), and their diary stays empty. Ana's rules then changed to vegetarian and tree nut: her entry becomes "A planned meal", and the diary JSON contains none of pesto, fish sauce, worcestershire, ghee, tahini, shrimp or peanut. Adding a vegetarian to the salmon leftovers gives `needs_pick`, `title:null`, Ate it is refused (`/no leftovers/`), and no "salmon" appears |
| 3. No secrets in the browser | PASS | Built with canary values in every env var: `build=0`. In `.next/static`: `VERIFCANARY:0`, every key name `:0`, `api.openai.com:0`, `api.nal.usda.gov:0` |
| 4. AI validation, retry, clear error | PASS | Invalid answers ×2 throw `AiError` after exactly `ai=2` calls, and nothing is saved. Negative kcal and kcal=1e9 are refused by the schema. Recipe text gets a `role=alert` "cooking steps" message in the UI, and no entry is added (`verifier-quick-log-error.png`) |
| 5. 375×812 layout | PASS | No horizontal scroll and no tap target under 44 px on all 5 screens: `verification/phase-7/verifier-who-ate.png`, `verifier-ate-it.png`, `verifier-diary-day-targets.png`, `verifier-quick-log-error.png`, `verifier-diary-no-targets.png` |
| 6. No recipe instructions stored | PASS | The mock AI sent step-like names and extra `instructions`, `method` and `steps` fields. `intake_logs`, `api_cache` and `ai_calls` contain none of preheat, whisk, fold in, beat well, chop the onion or simmer. Recipe-like input is refused before any call (`ai=0`) |
| 7. Call budgets | PASS | See the quick log row. Cook, Ate it and setAte: `{ai:0, nutrition:0}` |
| Auth | PASS | Without a session, 7 pages (including `/diary`) answer `307 → /login`. 32 API routes (including `/api/intake*`, `/eat`, `/ate`) × 5 methods, with no cookie and with a forged one, answer 401/405 |
| smoke:live | PASS | `Skipped: database, ai, nutrition, storage, youtube, fetcher` / `Ran: 0, failed: 0` |
| Regressions (phases 0–6) | PASS | All earlier builder and verifier tests are among the 1746 unit and 67 e2e passes |

No fix items.
