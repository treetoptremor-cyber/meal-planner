VERDICT: FAIL

Phase 5 was checked against commit `ca2c391` in a fresh clone in a temp folder. "Clean env" means `env -i PATH HOME TMPDIR MOCK_EXTERNAL=1`, run under `sandbox-exec` with outbound network blocked (the probe gives `000 curl_exit=7`). My tests are `tests/verifier/phase5-planner.test.ts` (70 tests) and `tests/verifier/phase5-week.spec.ts` (2 tests). They and 4 screenshots are committed as `52cff0a verify phase-5: FAIL`.

## Done when (Phase 5)
| Item | PASS/FAIL | Evidence |
|---|---|---|
| Fresh clone: `npm ci`, typecheck, lint, test, e2e (clean env, offline) | PASS | `NPMCI_EXIT=0`. Before my tests were added: typecheck/lint/test/e2e all `exit=0`, `Tests 742 passed (742)`, `54 passed`. With my files added: typecheck, lint and e2e still `exit=0` (`56 passed`). `test` gives `34 failed / 777 passed` (all 34 are the plain-food list, see the last row) |
| ≥7 library dinners: no AI call | PASS | `phase5-planner` "8 safe library dinners with rules in the household": `ai=0`, all 14 meals from the library, 7 different dinners |
| Empty library: 1 call (2 with a retry) | PASS | 1 call. An invalid first answer gives `ai=2`, then the plan saves. Hostile answers for every slot in both rounds: `ai=2`, all 14 slots "needs_pick", the JSON has no pesto, fish sauce, Worcestershire, ghee or tahini, and the shopping list is empty |
| First two swaps of an AI slot: 0 calls | PASS | 2 swaps on **every** AI slot (8 slots, after a pesto option forced the retry): `{ai:0, nutrition:0}`, 3 different titles per slot |
| 50 randomized plans (peanut, shellfish, vegetarian, plus milk and sesame), with sneaked compound foods | PASS | My own seeds and forbidden-word regexes. 30 sneak spellings (`PESTO`, `pe​sto`, `Fish-Sauce`, `fishsauce`, `Worcester sauce`, `ghée`, `tahíni`…) placed in the name, title, summary, cuisine or search query, plus hostile library cards. Then swaps, eater and guest changes, lunch switching, locks, re-plans and week 2. Test passes with >1000 meals shown and >500 sneaks |
| 3 earliest use-by foods used by Wednesday | PASS | Library path (urgent cards added last), `ai=0`: zucchini, mushrooms and cod all used by Wednesday. AI path with a peanut rule: also passes |
| Switching a lunch moves the dinner's servings and the list | PASS | 3 people, lunch set to 2 people + 1 guest: Thursday dinner 6. Own idea: dinner 3 and the list drops by 300 g. Back to leftovers: dinner 6 and the list is restored |
| Week 2 Monday = week 1 Sunday leftovers; week 1 Monday is its own idea | PASS | `kind:"leftover"`, same title, Sunday servings 6. With 2 people at Monday lunch, Sunday cooks 5 |
| Nothing already in the pantry is on the list | PASS | Pantry entered in other units, cases and plurals (`RICE` 10 lb, `potato`, spinach in kg, staple oil "in"): `shopping` is `[]` |
| Locked meals survive a re-plan | PASS | A locked dinner, a locked own-idea lunch and a locked leftover lunch (which locks its dinner) all keep their meals. Every unlocked idea changed. `ai≤2` |

## Global invariants
| Item | PASS/FAIL | Evidence |
|---|---|---|
| 1. typecheck, lint, test, e2e offline with no keys | PASS (builder code) | See row 1. The only failures are my new plain-food tests |
| 2. No meal breaking a hard rule reaches the UI: who it is for, and the read-time gate | PASS | Sunday dinner stays safe for everyone (also after Bo is removed from it), and week 2's Monday lunch too. Leftover eaters count for their dinner. A rule added after planning hides the meal and its shopping food. A card edited to add tahini becomes "Needs a pick" (also in the browser: `verifier-week-needs-pick.png`, page and `/api/plan` contain no `tahini`) |
| 2. No meal breaking a hard rule reaches the UI: the 5 named compound foods | PASS | 13 spellings are all blocked |
| 2. No meal breaking a hard rule reaches the UI: plain foods | **FAIL** | A probe of plain foods (not compounds) shows these get through. Vegetarian/red meat: `goat`, `lardons`, `merguez`, `chipolatas`, `soppressata`, `morcilla`, `chitterlings`, `giblets`, `poussin`, `cornish hen`, `elk`, `kangaroo`, `pigeon`, `frog legs`, `hare`, `ox tongue`. Wheat: `roti`, `chapati`, `paratha`, `lavash`. Milk: `skyr`, `quark`, `lassi`. Fish: `sea bream`, `kippers`, `ahi`, `kamaboko`. Sesame: `houmous`, `hummous`. Soy: `liquid aminos`. Shellfish: `langostinos`. End to end: a vegetarian plus 8 library cards made with `goat` gives a plan showing goat (`expected … not to match /goat/i`) |
| 3. No secret in the browser | PASS | `npm run build` with canary `VERIFCANARY_p5` in all 9 env vars gives `build=0`. Grep of `.next/static` finds 0 hits for the canary, every key name, `api.openai.com` and `api.nal.usda.gov` |
| 4. AI answers validated, one retry, clear error | PASS | Invalid then valid answer: `ai=2`, plan saved. Builder test: always invalid gives `ai=2`, nothing saved. The route maps `AiError` to 502 |
| 5. 375×812: no sideways scroll, tap targets ≥44 px | PASS | `phase5-week.spec.ts` checks both on 4 screens: `verification/phase-5/verifier-week-{anything-new,planned,needs-pick,shopping}.png` |
| 6. Full instructions never stored | PASS | AI steps in a summary and as an "ingredient": none in the plan state, `plan_meals`, `api_cache` or `shopping_items` |
| 7. Call budgets; an identical repeat makes 0 calls | PASS | Plan wiped, same week asked again: `{ai:0, nutrition:0}`, same titles. Asking for an already planned week: 0 |
| Auth | PASS | No session: `/` gives 307 to `/login`. 7 plan URLs × 5 methods, with no cookie and with a forged cookie: 401/405 and no plan data |
| Regressions (phases 0–4) | PASS | All earlier builder and verifier tests are among the 777 passes and 56 e2e passes |

## Builder's judgement calls and limits
- **The check runs on every read; alternates stay on the server; partial and blank cards are skipped for anyone with a rule.** Sound, and the tests above confirm it.
- **The retry covers slots with fewer than 3 safe options.** Within the §2a budget (still 1 batched retry), and it keeps the 2 free swaps.
- **A rule that lists no foods (e.g. "keto") can't be checked; the home page warns.** Acceptable. Phase 1 defines a rule by its list of foods, so an empty list forbids nothing the code can test. The warning is shown and names the person and the rule (`verifier-week-planned.png`). Blocking every meal instead would make the plan unusable.
- **Guests have no rules.** Acceptable. §1 and §2 model guests only as a count; the plan gives them no rules.
- **"Matching is by wording; compound or packaged foods can slip through, hence 'Always check labels'."** Acceptable for compounds (§8), and the 5 named ones are caught. It does **not** cover the plain foods listed above: their names say exactly what they are, so the term lists are missing them. That is fix 1.

## Fix list
1. **Built-in rule lists miss plain foods, so a vegetarian can be planned a goat dish.**
   - **Reproduce:** `npx vitest run tests/verifier/phase5-planner.test.ts -t "plain foods|plain-meat"` gives 34+1 failures. For example: a vegetarian plus a library card with ingredient `goat` shows "goat" in `getPlanState().days`.
   - **Fix:** add these to `src/lib/household/starter-terms.ts`, with the matching plural and safe-phrase handling in `safe-foods.ts`:
     - vegetarian/meat: goat (plus `red-meat-free`), lardon and lardo (pork), merguez, chipolata (pork), soppressata, morcilla, chitterling, giblet, poussin, cornish hen, elk, kangaroo, pigeon, frog leg, hare, tongue
     - wheat: roti, chapati, paratha, lavash
     - milk: skyr, quark, lassi
     - fish: bream, kipper, ahi, kamaboko
     - sesame: houmous, hummous
     - soy: liquid aminos
     - shellfish: langostino
   - **Keep allowed:** kidney beans, coconut milk, butternut squash, eggplant, oyster mushrooms (the "stays allowed" tests).
   - **Passing looks like:** every test in `phase5-planner.test.ts` passes, and the full `npm test` exits 0.
