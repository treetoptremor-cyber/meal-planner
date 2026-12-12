VERDICT: FAIL

# Phase 10 (breakfast) verification, round 1 (commit 4f1fc23)

*Saved by the main session from the verifier's returned text, because the verifier's Write tool refused to create a report file.*

New verifier files:
- `tests/verifier/phase10-breakfast.test.ts` (33 tests)
- `tests/verifier/phase10-breakfast.spec.ts` (2 browser tests)
- `tests/verifier/phase10-legacy.test.ts`: opens a database written by phase-9 code with phase-10 code. It needs `LEGACY_DIR`; the maker script is `verification/phase-10/legacy-maker.phase9.ts.txt`.
- `tests/verifier/phase10-servings.golden.json`: lunch and dinner output from phase-9 code (5ac0dfe).

Tests and screenshots are committed as 89b496c `verify phase-10: FAIL`. No app code was edited.

## Fresh clone and gates
Clone of 4f1fc23, `npm ci`, every key unset, `MOCK_EXTERNAL=1`.

| Item | PASS/FAIL | Evidence |
|---|---|---|
| `npm ci`, typecheck, lint | PASS | `ci=0 tc=0 lint=0`; typecheck and lint pass again with the verifier files added |
| `npm test` at 4f1fc23 | Expected fail (out-of-date tests) | "Tests 5 failed \| 2064 passed (2069)". These are exactly the 5 tests the builder listed. |
| `npm run e2e` at 4f1fc23 | Expected fail (out-of-date test) | "1 failed / 90 passed". `phase6-cooking.spec.ts:74` fails with "Cannot read properties of undefined (reading 'find')". |
| `npm run e2e:journey` | PASS | "1 passed (7.3s)" |
| Clone plus my updated and new tests: `npm test` | FAIL | "Tests 5 failed \| 2098 passed (2103)". All 5 failures are the new phase-10 findings. Every earlier phase passes. |
| Clone plus my updated tests: `npm run e2e` | PASS | "93 passed (1.3m)" |
| Verifier §5 journey, updated for the new steps 4/5/7/8/10 | PASS | "1 passed (7.2s)". Screenshots are in `verification/phase-10/journey/`. |

## Out-of-date verifier tests (updated, changing only what Phase 10 changes)
| Test | Failure at 4f1fc23 | Change | Legitimate? | After |
|---|---|---|---|---|
| phase5-fix1 "8 'beef meatballs' cards … no AI call" | `{ai:1}` vs `{ai:0}` | Added 3 cards tagged breakfast | Yes. The plan says the 7-dinner case now also needs breakfasts covered. Dinner assertions unchanged. | PASS |
| phase5-fix1 "≥7 library dinners … vegan/GF/pork-free/nut" | `expected 2 to be +0` | Added 3 breakfast cards safe for all 3 people | Yes | PASS |
| phase5-planner "8 safe library dinners … 0 AI calls" | `expected 1 to be +0` | `addBreakfasts()` (3 cards) | Yes | PASS |
| phase5-planner "library path … urgent foods by Wednesday" | `expected 1 to be +0` at line 419, the call count | `addBreakfasts()` | Yes | PASS |
| phase5-planner "nothing already in the pantry …" | `expected 1 to be +0` at line 500, the call count | `addBreakfasts()`, using foods the test already stocks | Yes | PASS; the shopping list is still `[]` |
| phase6-cooking.spec "cook with preview…" | `meals[1]` is now Thursday lunch | Changed to `meals[2]` | Yes; a day is now [breakfast, lunch, dinner] | PASS |
| final-acceptance.journey.ts (the builder didn't list it) | "Expected length 14 / Received 21" | Rewrote steps 4/5/7/8/10 to the new §5 | Yes; §5 changed | PASS |

All 5 unit failures were the AI call count only; the other assertions in those tests were unchanged. Three breakfast cards were added rather than 2: with an empty My breakfasts, the plan's fill rule says to top up to 3 options from the library and ask the AI for any still missing. With only 2 library cards the AI was asked for one option, which is what the plan says.

## Done when (Phase 10)
| Item | PASS/FAIL | Evidence |
|---|---|---|
| 21 slots, a breakfast every day, none leftovers or offering to be | PASS | The slot order is breakfast, lunch, dinner on all 7 days. `kind:"leftover"` on any breakfast is rejected with /Only a lunch/. Stored rows have kind=idea and leftoverOf=null. Every dinner has 4 servings for 2 eaters, so no breakfast is counted. The browser shows 0 /leftover/ buttons on a breakfast, and PATCH returns 400. |
| Empty library: 1 call (2 with a retry) | PASS | `ai()=1`. The AI was asked for 3 "Any morning" options with 2 alternates each. A rejected option was retried in one batched call (≤2 calls in all). An invalid answer gets 2 calls, then a clear error. An exact repeat makes 0 calls of every kind. |
| 2 in My breakfasts alternate; the AI isn't asked for breakfasts | PASS | No breakfast slot appears in any prompt. Exactly the 2 titles appear, never repeated on consecutive mornings. With library dinners, 0 calls. |
| None chosen, empty library: 3 options rotate | PASS | 3 distinct titles, each on 2 or more mornings, no consecutive repeat |
| Randomized plans never repeat on consecutive mornings | **FAIL** | Seed 34 gives `R Fruit > R PB toast > R Fruit > R PB toast > R PB toast[locked] > …`. Deterministic version: lock day 2, 4 or 6, then re-plan (fix item 1). |
| Searched and typed breakfasts join My breakfasts and can set one morning; typed = 1 call, repeat = 0, cancel saves nothing | PASS | Unit test, the browser spec, and §5 step 4 |
| A rule-breaking typed or searched breakfast is never placed for that eater, and the app says why | PASS | The warnings name the person and the rule. Choosing it for a morning that person eats is refused with /Bo.*Sesame/. A rule added after planning keeps it off. Screenshot: `verifier-p10-choose-refused.png`. |
| Library and preps cover every slot → AI not called | **FAIL** | 1 My breakfast plus a made baked-oatmeal batch plus 7 dinners gives `ai()=1` (fix item 2). Library-only coverage passes with 0 calls. |
| Baked oatmeal batch | PASS | Scaled ×2: it fills several mornings before use-by. Planning leaves the pantry unchanged, and none of its inputs are on the shopping list. Each cook takes 2 portions (within 1 g of rounding), and raw ingredients are untouched. Undo restores each snapshot exactly. A planned but unmade batch puts oats on the list once, for the batch amount. |
| Adversarial breakfasts (peanut, sesame, dairy, vegetarian) | PASS | Mock AI options with pesto, fish sauce, Worcestershire, ghee, tahini, satay, halva and bacon bits were checked after generating, after 2 swaps on each of the 7 mornings, and after a re-plan, in both the shown meals and the stored alternates. A prep renamed "Morning squares" that contains tahini is never placed for the sesame eater. |
| Swap, lock and re-plan; first two swaps make 0 calls | PASS (but see fix item 1 for re-plan rotation) | 0 calls. Only that morning changed. A locked meal can't be swapped and survives a re-plan. |
| Cooking a breakfast, Who ate, the diary | PASS | Pantry 1000 → 800 g. Both people appear in Who ate. The diary entry has slot "breakfast". Skipping deducts nothing. Undo is exact. |
| Lunches and dinner servings same as before | PASS | 112 lunch and dinner rows across 8 states and 2 weeks are IDENTICAL to the phase-9 output (golden test). |
| 14-slot week opens; migration loses nothing | PASS | A database written by phase-9 code (cooked, locked, skipped, own-idea lunch, guests) was opened by phase 10. Migration 0013 applied, and every row and every old column is equal. 14 meals, `noBreakfasts=true`. Re-plan gives 21 meals with 7 ready breakfasts. The locked, cooked and skipped meals and the pantry are unchanged. |
| 375×812, and §5 | PASS | No horizontal scroll and no tap targets under 44 px on 8 new screens (`verification/phase-10/verifier-p10-*.png`), plus the journey screenshots. |

## Builder's note on PUT /api/settings
| Item | PASS/FAIL | Evidence |
|---|---|---|
| My breakfasts persists week to week | PASS | The list survives generate, re-plan, the next week and a settings save. Over HTTP, `PUT /api/settings` with the field missing, `[]`, `[999999]` and the list reversed each returns 200 and leaves `/api/breakfasts` unchanged. Two planned weeks have the same `myBreakfasts`. `updateSettings` only writes the fields it is given (`.set(patch)`). |

## Global invariants
| # | PASS/FAIL | Evidence |
|---|---|---|
| 1 Gates pass | FAIL (only because of fix items 1–2) | typecheck, lint and e2e pass |
| 2 No rule-breaking meal in the UI | PASS | See the rows above |
| 3 No secrets in the client | PASS | Built with canary values for every key, then grepped `.next/static` for the key names and values: 0 files |
| 4 Schema validation and retry | PASS | Invalid plan answer: 2 calls, then an error. Step-like typed entries are dropped. |
| 5 Phone size | PASS | Screenshots above |
| 6 No instructions stored | PASS | Stored cards, plan rows and preps contain no step text |
| 7 Call budgets | FAIL (fix item 2) | Everything else is within budget, and exact repeats make 0 calls |
| Auth | PASS | `/api/breakfasts` (GET and PUT), `/parse`, `/save` and PATCH on a meal all return 401 without a session. `/` redirects. The phase-6 every-route check passes. |

## Fix list for the builder
1. **Re-plan repeats the locked breakfast on the morning before it.**
   - Reproduce: 1 person; My breakfasts = cards A and B; `generatePlan`; lock the breakfast on day 2, 4 or 6 (each holds A); `replanWeek`.
   - Result: `B > A > A* > B > A > B > A` (day 2), `… A > A* > B > A` (day 4), `… B > A > A*` (day 6). Days 0, 1, 3 and 5 are fine.
   - Likely place to look: `rotate()` in `src/lib/plan/breakfast.ts`, where it checks the next morning when that morning is locked (`fixedNext`). Check that `all.indexOf(row)` finds the row being filled and that the locked row's key matches the option's key.
   - Pass: `npx vitest run tests/verifier/phase10-breakfast.test.ts -t "lock day"` passes for all 7 days, and `-t "40 random"` passes.
2. **The AI is called although the user's options and a prep cover every morning.** The plan says: "With 2 or more of those that are safe, rotate only them", and "When the library and preps cover every slot … the AI is not called."
   - Reproduce: 1 person; 7 or more library dinners; My breakfasts = "Fruit bowl"; a Baked oatmeal batch made today in the fridge (use-by Friday); `generatePlan(WEEK, undefined, { today: WEEK })`.
   - Result: `ai()=1`. The prompt asks for `["Any morning breakfast","Any morning breakfast"]`, and Thursday and Saturday get AI breakfasts.
   - Cause: `planBreakfasts` counts an option as "safe" only if it suits every open morning, and that test includes the prep's date window. Hard-rule safety should decide the count; the date window should only limit which mornings the prep can fill. Fruit bowl should fill the mornings after use-by, where a repeat is allowed because only one option is available.
   - Pass: `-t "one My breakfast plus a made baked-oatmeal"` passes (0 AI calls, all 21 slots ready, more than 1 prep morning), and the rest of `phase10-breakfast.test.ts` still passes.
