VERDICT: FAIL

Recheck of phase 5 after fix round 1, at commit `f352766`, in a fresh clone in a temp folder. "Clean env" means `env -i PATH HOME TMPDIR MOCK_EXTERNAL=1` under `sandbox-exec` with outbound network blocked (the probe gives `000 curl_exit=7`). My new tests are `tests/verifier/phase5-fix1.test.ts` (88 tests) and `tests/verifier/phase5-fix1.spec.ts` (1 test). They and 2 screenshots are committed as `f5fc333 verify phase-5: FAIL`. To find over-blocking, I ran a probe of about 600 ordinary foods against every built-in rule at `ca2c391` (before the fix) and at `f352766`, then compared the two.

## Done when (Phase 5) and fix item 1
| Item | PASS/FAIL | Evidence |
|---|---|---|
| Fresh clone: `npm ci`, typecheck, lint, test, e2e (clean env, offline) | PASS | `NPMCI_EXIT=0`; typecheck `exit=0`; lint `exit=0`; `test exit=0`, `Tests 1019 passed (1019)`; `e2e exit=0`, `56 passed`. With my new files: `57 passed` e2e; `21 failed / 1086 passed` (all 21 failures are in `phase5-fix1.test.ts`, see over-blocking) |
| Fix 1: plain foods now blocked | PASS | `phase5-planner.test.ts (70 tests)` all pass, including the 34 plain foods and the goat card for a vegetarian |
| ≥7 library dinners: no AI call | PASS | Old test still passes. New test: a household with vegan, gluten-free, pork-free, peanut, tree nut and sesame rules plus 8 ordinary safe cards gives `ai=0` and ≥7 different dinners |
| Empty library: 1 call (2 with a retry); first two swaps: 0 calls | PASS | `phase5-planner` "Done when: empty library" tests all pass |
| 50 randomized plans plus sneaked compound foods: 0 violations | PASS | `✓ never shows a meal that breaks a rule … 8367ms` with the long lists |
| Use-by by Wednesday, lunch switching, week 2 Monday, pantry not on the list, locks survive a re-plan | PASS | The `phase5-planner` tests for each still pass |

## Checks the caller asked for
| Item | PASS/FAIL | Evidence |
|---|---|---|
| Over-blocking: ordinary safe foods stay allowed | **FAIL** | 59 safe foods that were already allowed are still allowed (goat cheese, chicken eggs, pigeon peas, rice vermicelli, chicken meatballs for pork-free, and others). But the fix **newly blocks** 20 plainly safe foods (allowed at `ca2c391`): see fix 1. End to end: a pork-free person plus 8 "Beef meatballs" cards gives `expected { ai: 1, dinnersFromCards: false } to deeply equal { ai: +0, dinnersFromCards: true }` |
| User-removed foods stay removed | PASS | A first-version food the user removed (`bacon`) stays off after the upgrade, while goat, merguez and lardon arrive. After the upgrade, removing `goat` saves `listVersion 2`. Goat then stays off through 3 reads, an added food, a new rule and an AI suggestion round. The planner then plans the goat cards. Removing `hummus` lets `houmous` through, and Restore brings both back |
| Phase 1 rule screens with the long lists | PASS | Every pick fits under `termsPerRule` (2000) with room for 80 AI terms; sesame still lists tahini. 3 people with 6 rules: `ai=1`, 80 AI terms merged in full (vegan = built-in list + 80). A 4th person with cached rules: `ai=0`. Deleting a person drops their rules. UI: the vegan list (863 foods) opens in under 5 s; no sideways scroll; tap targets ≥44 px; removing goat survives a reload. Screenshots: `verification/phase-5/verifier-fix1-profile-vegan-{rule,list}.png`. Phase 1 builder and verifier specs pass |

## Global invariants
| Item | PASS/FAIL | Evidence |
|---|---|---|
| 1. typecheck, lint, test, e2e offline with no keys | PASS (builder code) | See row 1 |
| 2. No meal breaking a hard rule reaches the UI | PASS | All hard-rule tests in `phase5-planner` pass (13 spellings of the 5 compound foods, 34 plain foods, who a meal must be safe for, the read-time gate) |
| 3. No secret in the browser | PASS | Build with canary `VERIFCANARY_p5f1` in all 9 env vars gives `build=0`. Grep of `.next/static`: `VERIFCANARY:0`, every key name `:0`, `api.openai.com:0`, `api.nal.usda.gov:0` |
| 4. AI answers validated, one retry, clear error | PASS | `phase5-planner` retry tests pass |
| 5. 375×812: no sideways scroll, tap targets ≥44 px | PASS | `phase5-week.spec.ts` and `phase5-fix1.spec.ts` pass |
| 6. Full instructions never stored | PASS | `phase5-planner` invariant 6 test passes |
| 7. Call budgets; an identical repeat makes 0 calls | PASS | Repeat test `{ai:0, nutrition:0}`; rule expansion 1 call, then 0 |
| Auth | PASS | `phase5-week.spec.ts` "no session…" passes: 7 plan routes × 5 methods are blocked |
| smoke:live | PASS | `Skipped: database, ai, nutrition, storage, youtube, fetcher` / `Ran: 0, failed: 0` |
| Regressions (phases 0–4) | PASS | All earlier tests are among the 1086 passes and 57 e2e passes |

## Builder's judgement calls
- **Saved rules are upgraded when read, not by a migration, and the version is saved on the next edit.** Sound. Every write goes through `changeRules`, which upgrades first. The tests above confirm it.
- **"A food the user once typed in and removed, now built in, comes back once."** Accepted. Saved first-version rules have no record of what was removed, so this can't be avoided for data that already exists. It only touches foods that were not on any built-in list at the time.
- **Deliberate over-blocks ("ladies finger" okra, jackfruit "carnitas").** Accepted as documented. Fix 1 below covers only cases the builder's own look-alike lists already handle for sibling foods, or where the name itself says what the food is.

## Fix list
1. **The longer lists newly block plainly safe foods.**
   - **Reproduce:** `npx vitest run tests/verifier/phase5-fix1.test.ts -t "NEW over-block|beef meatballs"` gives 21 failures.
   - **The foods** (each was allowed at `ca2c391`):
     - pork-free: `beef meatballs` (chicken, turkey and lamb meatballs are allowed), `beef frankfurters`, `chicken frankfurters`, `turkey deli meat`, `turkey cold cuts`
     - beef-free: `pork bulgogi`, `chicken bulgogi`, `chicken birria`, `pork barbacoa`, `pork frankfurters`
     - red-meat-free: `chicken merguez`, `chicken frankfurters`
     - wheat and gluten-free: `vermicelli rice noodles` ("rice vermicelli" is allowed)
     - gluten-free: `corn tortilla wrap`, `cornmeal porridge` ("corn porridge" is allowed)
     - vegetarian: `cauliflower wings`, `vegetable mince` (soy and lentil mince are allowed), `moringa drumsticks`
     - milk: `crema de coco` ("leche de coco" is allowed)
   - **Fix:** add look-alike entries in `src/lib/household/safe-foods.ts`. Where a dish word (meatball, frankfurter, deli meat, cold cut, bulgogi, birria, barbacoa, merguez) is named with a meat the rule allows, clear it, as the existing `turkey meatball` entry does. Also add `vermicelli rice noodle`, `corn tortilla wrap`, `cornmeal porridge`, `cauliflower wing`, `vegetable mince`, `moringa drumstick` and `crema de coco`.
   - **Keep blocked:** plain `meatballs`, `frankfurters` and `bulgogi` stay blocked for the matching rule, and so do `pork meatballs` for pork-free and `beef bulgogi` for beef-free.
   - **Passing looks like:** every test in `phase5-fix1.test.ts` and `phase5-planner.test.ts` passes, and the full `npm test` exits 0.
