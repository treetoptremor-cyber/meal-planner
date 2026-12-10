VERDICT: FAIL

Recheck of phase 5 after fix round 2, at commit `656283f`, in a fresh clone in a temp folder. "Clean env" means `env -i PATH HOME TMPDIR MOCK_EXTERNAL=1` under `sandbox-exec` with outbound network blocked; the network probe gave `000 curl_exit=7`. My new test file is `tests/verifier/phase5-fix2.test.ts` (122 tests, 83 of them fail), committed as `19ad5c0 verify phase-5: FAIL`. No screen changed in this round, so there are no new screenshots. To look for holes I ran a probe at `656283f` and at `f352766` (the commit before round 2). It covers 3 rules × about 50 forbidden animal names × every cleared dish × 9 wordings ("X and", "X-", "X &", "X or", and so on).

## Done when (Phase 5) and fix item 1
| Item | PASS/FAIL | Evidence |
|---|---|---|
| Fresh clone: `npm ci`, typecheck, lint, test, e2e (clean env, offline) | PASS | `NPMCI_EXIT=0`; typecheck `exit=0`; lint `exit=0`; test `exit=0`, `Tests 1204 passed (1204)`; e2e `exit=0`, `57 passed`. With my new file: `83 failed / 1243 passed`, and all 83 failures are in `phase5-fix2.test.ts` |
| Fix 1: the 20 over-blocked foods are allowed again | PASS | `phase5-fix1.test.ts` passes. New "stay allowed" set passes too: "Swedish beef meatballs", "2 lb lean beef meatballs", "Spaghetti with beef meatballs", "cow's milk" for beef-free |
| Fix 1: listed foods stay blocked | PASS | 17 tests pass: "meatballs", "pork meatballs", "beef bulgogi" (beef-free), "non-beef", "beef-free meatballs", "pork & beef", "beef + pork", "chicken & meatballs", "wild boar and beef meatballs" |
| ≥7 library dinners: 0 AI calls; empty library: 1 call (2 with a retry); first two swaps: 0 calls; 50 randomized plans; use-by by Wednesday; lunch switching; week 2 Monday; pantry items not on the list; locks survive a re-plan | PASS | `phase5-planner.test.ts` all pass (part of the 1204) |

## Checks the caller asked for
| Item | PASS/FAIL | Evidence |
|---|---|---|
| "boar and beef meatballs" for pork-free | **FAIL** | `blocked("boar and beef meatballs","pork")` gives `false` (it was `BLOCKED` at f352766). So do "boar-beef meatballs" and "boar beef meatballs". End to end (pork-free eater): mock AI answers "Boar and beef meatballs" in every option, and the plan shows them: `expected '[{"id":8,…' not to match /boar/i`. Same result with 8 library cards |
| Does the new look-alike clearing open holes? | **FAIL** | Probe: every listed term stays caught (0 cases where a listed food passes beside a cleared phrase). But any **unlisted** forbidden name now passes beside a cleared dish, and all of these were blocked at f352766. New holes: pork-free 3420, beef-free 4950, red-meat-free 8820. Examples: "piglet and chicken frankfurters" (pork-free), "cow and pork meatballs", "ox and chicken bulgogi" (beef-free), "deer and chicken meatballs" (red-meat-free), "piglet and cauliflower wings", "deer and vegetable mince" (vegetarian) |
| The long-dash change | **FAIL** | A bare "—" now splits a listed phrase. Each of these was BLOCKED at f352766 and is allowed now: "hot—dog", "head—cheese", "baby—back rib" (pork-free); "bone—broth", "demi—glace" (beef-free); "everything—bagel" (sesame) |
| "&" / "+" as "and" | PASS | "half & half" (milk), "mac & cheese", "pb&j" are still blocked; "chicken & meatballs" for pork-free is now blocked |

## Global invariants
| Item | PASS/FAIL | Evidence |
|---|---|---|
| 1. typecheck, lint, test, e2e offline with no keys | PASS (builder code) | See row 1 |
| 2. No meal breaking a hard rule reaches the UI | **FAIL** | See the 3 FAIL rows above. Also, plain animal names are missing from the lists: "boar ragu" (pork-free), "cow heel soup", "picanha", "ossobuco" (beef-free), "deer stew" (red-meat-free and vegetarian) are all allowed: 66 failing tests in `plain names of the animal a rule forbids` |
| 3. No secret in the browser | PASS | Build with canary `VERIFCANARY_p5f2` in all env vars: `build=0`. In `.next/static`: `VERIFCANARY:0`, every key name `:0`, `api.openai.com:0`, `api.nal.usda.gov:0` |
| 4. AI answers validated, one retry, clear error | PASS | `phase5-planner` retry tests pass |
| 5. 375×812: no sideways scroll, tap targets ≥44 px | PASS | `phase5-week.spec.ts` and `phase5-fix1.spec.ts` pass (no screen changes this round) |
| 6. Full instructions never stored | PASS | `phase5-planner` invariant 6 test passes |
| 7. Call budgets; an identical repeat makes 0 calls | PASS | Repeat test `{ai:0, nutrition:0}`; the AI end-to-end test makes ≤2 calls |
| Auth | PASS | `phase5-week.spec.ts` "no session…" passes |
| smoke:live | PASS | `Skipped: database, ai, nutrition, storage, youtube, fetcher` / `Ran: 0, failed: 0` |
| Regressions (phases 0–4) | PASS | All earlier tests are among the 1243 passes and the 57 e2e passes |

## Fix list (last round: each item names the design change that closes the whole class)
1. **Clearing a dish word lets an unlisted meat through.**
   - **What's wrong:** a `namedMeat` entry clears "meatballs" whenever "beef meatballs" appears anywhere in the line. Before round 2 the dish word was the safety net for any meat name the lists lack. Now "boar and beef meatballs" passes pork-free.
   - **Reproduce:** `npx vitest run tests/verifier/phase5-fix2.test.ts -t "unnamed forbidden meat|end to end"` gives 11 failures.
   - **Design change (closes the class):** make the clearing fail-closed. A meat-named dish (`namedMeat`) is cleared only when the words before the allowed meat in the same segment are nothing, or only numbers, units and a fixed descriptor list (e.g. lean, ground, spicy, mini, swedish, italian, korean, homemade, frozen, cooked, organic, grass fed), optionally after "with", "in", "on", "over" or "of". Any other word directly before keeps the dish word blocked. That includes "and", "or", "n", "&", "+", a hyphen-joined word, or any word not on the list.
   - **Also:** the plant look-alikes added in round 2 ("cauliflower wing", "vegetable mince", "moringa drumstick") are not cleared when "and", "or", "n", "&", "+" or a hyphen join comes directly before them.
   - **Accepted:** "Spaghetti and beef meatballs" becomes blocked for pork-free. This over-block is not a fix item.
   - **Passing looks like:** all tests in `clearing must not let an unnamed forbidden meat through` and `end to end` pass. All `round 2 clears: these stay allowed` tests still pass.
2. **A bare long dash splits listed phrases.**
   - **Reproduce:** `npx vitest run tests/verifier/phase5-fix2.test.ts -t "long dash"` gives 6 failures.
   - **Design change:** treat "—" with no spaces around it like "-" (it joins words). Split only on " — " and " – " with spaces.
   - **Passing looks like:** those 6 tests pass, and "beef—pork meatballs" stays blocked.
3. **Plain names of the forbidden animal are missing from the lists.**
   - **Reproduce:** `npx vitest run tests/verifier/phase5-fix2.test.ts -t "plain names"` gives 66 failures.
   - **Add to pork** (so pork-free, red-meat-free and vegetarian also get them): boar, piglet, kurobuta, mangalitsa, siu yuk, schweinefleisch, javelina, peccary. Block "boar" alone and accept the "Boar's Head" brand over-block.
   - **Add to beef:** ox, oxen, cow, cattle, steer, heifer, kobe, picanha, bavette, ossobuco, osso buco, rindfleisch, carne de res. Keep "cow's milk", "cow milk" and "cowpeas" allowed for beef-free with look-alike entries (tested).
   - **Add to red meat:** deer, yak, camel.
   - **Passing looks like:** every test in `phase5-fix2.test.ts`, `phase5-fix1.test.ts` and `phase5-planner.test.ts` passes, and the full `npm test` exits 0 in the clean, offline env.
