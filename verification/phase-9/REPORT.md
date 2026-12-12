VERDICT: PASS

# Phase 9 (batch prep) verification, round 5 (after fix commit 08a51a3, the "Already cooked" switch)

*Saved by the main session from the verifier's returned text, because the verifier's Write tool refused to create a report file.*

Round 4 is in git history (3058f46 / 9259baf). All four round-4 fix items are fixed. The switch works as the plan's new bullet and Done-when item say. All gates, the journey, §5 steps 1–11, the invariants, auth and the secrets grep pass. No app code was edited.

New verifier files, committed as c1de388: `tests/verifier/phase9-fix4.test.ts` (25 tests) and `tests/verifier/phase9-fix4.spec.ts` (1 browser test). The probe names differ from the builder's. "Sunday's black beans", "Grandma's white rice" and "white rice (made Sunday)" are cooked food that the code guesses is dry. "black beans, tin", "white rice tin" and "rice, not cooked" are dry food that the code guesses is cooked.

Commit 08a51a3 also edited `V1_BUILD_PLAN.md`, adding the switch bullet and its Done-when item. This round checks against the plan as amended.

## Fresh clone and gates
Clone of 08a51a3, `npm ci`, every key unset, `MOCK_EXTERNAL=1`.

| Item | PASS/FAIL | Evidence |
|---|---|---|
| `npm ci` | PASS | `ci=0` |
| `npm run typecheck` | PASS | `tc=0` |
| `npm run lint` | PASS | `lint=0` (and again with the new verifier files) |
| `npm test` | PASS | "Test Files 41 passed (41) / Tests 2017 passed (2017)". Includes round 4's `phase9-fix3.test.ts`, which now passes all 56 tests. |
| `npm run e2e` | PASS | "90 passed (57.3s)" |
| `npm run e2e:journey` | PASS | "1 passed (7.1s)" |
| §5 final acceptance, steps 1–11 (`npx playwright test --config tests/verifier/final-journey.config.ts`) | PASS | "1 passed (7.7s)" |
| Full suite with the new verifier files, in the clone | PASS | `npm test`: "Test Files 42 passed (42) / Tests 2042 passed (2042)". `npm run e2e`: "91 passed (56.5s)". `typecheck` tc=0. |

## Round-4 fix items, rechecked
| Item | PASS/FAIL | Evidence |
|---|---|---|
| 1. "can of black beans" and "chickpeas (15 oz can)" count as canned | PASS | `phase9-fix3.test.ts` passes (all 56). The ratio test for the 425 g can is now > 2. |
| 2. Dried beans or lentils with unit `jar` stay dry | PASS | Same run. The jar of dried black beans gives a ratio between 2 and 2.6. |
| 3. "par-boiled rice" is dry | PASS | Same run. The ratio is between 2.5 and 3.5. |
| 4. "microwave rice pouch" is a stand-in for rice | PASS | Same run. The ratio is > 2.5, and the `canReplace` negatives (rice vinegar, rice noodles) still hold. |

## The "Already cooked" switch
`npx vitest run tests/verifier/phase9-fix4.test.ts --silent=false`: "Tests 25 passed". `npx playwright test tests/verifier/phase9-fix4.spec.ts`: "1 passed".

| Item | PASS/FAIL | Evidence |
|---|---|---|
| The probe names fool the guess in both directions | PASS | Preview entries: "Sunday's black beans" `ready:false`, "Grandma's white rice" `ready:false`, "black beans, tin" `ready:true`, "white rice tin" `ready:true`. |
| Flipping changes the ratio (weighed 1200 g) | PASS | Ratio as guessed vs flipped: Sunday's black beans 2.61 → 5.99; Grandma's white rice 2.16 → 6.49; black beans, tin 5.99 → 2.61; white rice tin 19.46 → 6.49. Each equals `W / (qty or qty/table)` to 5 decimal places. Setting the switch to match the guess gives the same result as leaving it out. |
| Flipping changes the stored inputs | PASS | `madeFrom.inputs` main grams: Sunday's black beans flipped to cooked = 200.22 (460 / 2.297). Black beans, tin flipped to dry = 460. |
| Flipping changes the weight the field starts from | PASS | As guessed vs flipped: Sunday's 1057 → 460; Grandma's 1665 → 555; tin beans 460 → 1057; tin rice 185 → 555. The browser's `usualYield` and `takenOfMain` give the same values as the server. In the browser, rice goes 555 → 185 when flipped, and 1665 when flipped back to dry. |
| Pantry cover and shopping follow the switch | PASS | Batch weighed 1000 g, week needing 400 g dry. Sunday's beans cover 460.0 g dry (buy 0) as guessed, and 200.2 g dry (buy 200) flipped to cooked. Tin beans mirror this. |
| Cooking deductions follow the switch; undo of cooking is exact | PASS | For a 100 g dry need, the take from the batch is 217.4 g as guessed and 499.4 g flipped (= need × the stored ratio). After `cookMeal` and `undoCook`, the pantry snapshot is equal to the one before. |
| Nutrition follows the switch | PASS | kcal per serving for 500 g of "cooked black beans": 104.65 as guessed vs 45.55 flipped; this equals the inverse ratio of the stored ratios (2.17 vs 4.99), and holds with a hand-typed can of black beans in the pantry. |
| Undo of making is exact, either way | PASS | For all 4 probes: made flipped, then undone, snapshot equal to before. Made again the other way (freezer), then undone, equal again. In the browser, making Grandma-style rice flipped to cooked stored grams 555, ratio 3, and white rice 185 g; "Undo making White rice" restores the pantry exactly. |
| Nothing overrides the choice later | PASS | After making with the switch, `getPlanState`, `getPrepState`, `cookPreview`, `generatePlan` (re-plan) and `getPlanState` again leave `madeFrom` `toEqual` what was stored, and grams still 1000. |
| API: `takes[].cooked` is validated | PASS | `makeBody` accepts true, false or no value. It rejects "true", "yes", 1, 0, null, {}, [] and "cooked", and an unknown key `dry`. `cookBody` (meal Cooked) rejects `cooked`. Over HTTP, cooked="yes", 1, null and {} each return `400 {"error":"Invalid input: expected boolean, received …"}`. |
| API: a flag on a non-main item is refused | PASS | Over HTTP, a flag on salt returns `400 {"error":"Only food taken as the main ingredient can be marked cooked or dry."}`. In the unit test, every non-main line of a Black beans batch, flagged true or false, rejects with /main ingredient/; the pantry is unchanged and the batch is still `planned`. A flag on a dressing input (no main ingredient) is also refused. |
| The switch cannot affect hard rules | PASS | "sesame black beans" taken as a stand-in with the switch true, false and left out: in each case `madeFrom.contents` includes it, and for a sesame eater a dinner using "cooked black beans" has title null and is not in the week. |
| Batch prep with the switch makes 0 AI calls | PASS | `callCounters.ai.count()` is 0 |

## Made it screen at 375×812
| Item | PASS/FAIL | Evidence |
|---|---|---|
| No horizontal scroll; tap targets at least 44 px | PASS | `phoneLayout` checks on 4 states: overflow ≤ 0, and no visible a/button/input/select/role element under 44 px. Screenshots: `verification/phase-9/verifier-p9-fix4-switch-rice-guessed-dry.png`, `verifier-p9-fix4-switch-rice-flipped-cooked.png`, `verifier-p9-fix4-switch-beans-guessed-cooked.png`, `verifier-p9-fix4-switch-beans-flipped-dry.png` |
| The switch is labelled and operable | PASS | `role=group` named "Is white rice (made Sunday) already cooked?", with two buttons, "Already cooked" and "Dry / raw", that carry `aria-pressed`. Space and Enter on the focused button toggle it. The choice survives editing the take. Only main-ingredient lines have a switch: the salt line has none. When on cooked, the note reads "white rice (made Sunday) is already cooked, so its weight is counted as the dry or raw white rice it stands for…". When on dry, there is no note. |

## The builder's two stated limits
| Item | PASS/FAIL | Evidence |
|---|---|---|
| The suggested take is computed from names | PASS (the user can correct it) | "white rice (made Sunday)" (1000 g, really cooked, guessed dry): the suggested take is 185 g, the recipe's dry amount. With the switch flipped and the suggestion left as it is, 61.7 g counts as dry and the field starts at 185 g. The take field is editable, and the figures always follow what the user enters. |
| Hand-typed stock is classed by the guess in shopping | PASS (the user can correct it) | Need: 300 g dry white rice. "white rice (made Sunday)" (600 g cooked) gives buy 0, where the correct figure is 100. "rice, not cooked" (400 g dry) gives buy 170, where the correct figure is 0. Renaming the item on the Pantry screen to "cooked white rice" or "dry white rice" gives buy 100 and buy 0. The plan puts the switch on Made it only; the app does not show how a hand-typed item is classed. |

## Global invariants
| # | PASS/FAIL | Evidence |
|---|---|---|
| 1 Gates pass offline with no keys | PASS | Fresh-clone table above |
| 2 No unsafe meal reaches the UI | PASS | Hostile-AI suites (pesto, fish sauce, Worcestershire, ghee, tahini) pass in the full run; the sesame stand-in tests above pass |
| 3 No secrets in the browser | PASS | `npm run build` (build=0) with sentinel values in all six key variables; `grep -rl` over `.next/static` found 0 files for each sentinel and key name (including DATABASE_URL) |
| 4 AI validation and error state | PASS | Covered by the passing suites |
| 5 375×812 layout | PASS | The Made it checks above, plus the 91 e2e tests |
| 6 No instructions stored | PASS | Earlier tests pass. The switch stores only a boolean per take. |
| 7 Call budgets; repeats make 0 calls | PASS | Budget suites pass; batch prep makes 0 AI calls |
| Auth | PASS | `next start` on the built clone, no cookie: 42 API routes × 5 methods, "requests=210 unexpected=0" (205 × 401, 4 × 405, 1 × 400 for login's POST). Every page returns "307 → /login". |
| Regressions | PASS | 2042 unit tests and 91 browser tests pass |

`verification/BLOCKERS.md` (phase 9) can be closed: all four open items now pass.

## Note for the user
Hand-typed pantry items that were never taken through Made it are still classed as dry or cooked by name in the shopping list. This can give a wrong figure, and renaming the item on the Pantry screen fixes it. The plan puts the switch on Made it only.
