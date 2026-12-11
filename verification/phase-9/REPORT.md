VERDICT: FAIL

# Phase 9 (batch prep) verification, round 2 (after fix commit b04c525)

*Saved by the main session from the verifier's returned text, because the verifier's Write tool refused to create a report file.*

The round-1 report is in git history (831ca26). Round-1 fix 1 is fixed for the case it described. But the judgment call the builder flagged gives wrong shopping, deduction and nutrition figures, and the fix adds one regression. The verifier added `tests/verifier/phase9-fix1.test.ts` (9 tests: 7 probes and 2 controls) and `tests/verifier/phase9-fix1.spec.ts` (Made it at 375×812), committed as 9648d9b. No app code was edited.

## Fresh clone and gates
Clone of b04c525, `npm ci`, every key unset, `MOCK_EXTERNAL=1`.

| Command | Result |
|---|---|
| `npm ci` | exit 0 |
| `npm run typecheck` | exit 0, "Types generated successfully" |
| `npm run lint` | exit 0 |
| `npm test` | exit 0, "Test Files 37 passed (37) / Tests 1910 passed (1910)" |
| `npm run e2e` | exit 0, "84 passed (55.8s)" |
| `npm run e2e:journey` | exit 0, "1 passed (7.1s)" |
| Verifier §5 journey with step 11 (`tests/verifier/final-journey.config.ts`) | "1 passed (6.8s)", screenshots 01 to 11d |
| Repo, with the new verifier tests | "Test Files 1 failed \| 37 passed (38) / Tests 7 failed \| 1912 passed (1919)". All 7 failures are the probes below. |

## Round-1 failed items, rechecked
| Item | PASS/FAIL | Evidence |
|---|---|---|
| Weighed yield sets the ratio (shopping) | PASS | `npx vitest run tests/verifier/phase9-prep.test.ts -t "weighed"` → "Tests 3 passed \| 17 skipped (20)" |
| Cooking takes only the 480 g batch | PASS | Same run |
| Nutrition counts real dry weight (675 kcal) | PASS | Same run |
| Control: enough rice, weighed 505 g → ratio 505/185 | PASS | `phase9-fix1.test.ts` "controls" → "2 passed" |

## The judgment call: short pantry, take left as suggested
`mainUsed` in `src/lib/prep/used.ts` picks the taken amount or the recipe amount, whichever is nearer the usual ratio. This gives wrong figures:
- It deducts the taken amount from the pantry (150 g) and can then store a ratio based on the recipe's 185 g.
- It contradicts the README added in this commit: "If you used more than the pantry had, change the amount to what you used." Under that rule, an unedited take means the pantry's amount was used.
- The choice is silent; the UI never shows which reading it picked.
- The tie point is the geometric mean of the two amounts, so when the pantry is a little short, a normal ±10–15% variation in cooked weight flips the choice.

| Probe (`tests/verifier/phase9-fix1.test.ts`) | PASS/FAIL | Key output |
|---|---|---|
| 150 g rice in the pantry (all of it), take as suggested, weighed 505 g; ratio should be 505/150 = 3.37 | FAIL | `expected 2.72972972972973 to be close to 3.3666666666666667` |
| Shopping: a meal needs 185 g dry, so 35 g dry should be listed | FAIL | `expected {} to have property "white rice"` |
| Nutrition: 505 g of that batch should be about 548 kcal (150 g dry) | FAIL | `expected 675.25 to be close to 547.5` (+23%) |
| Deduction: a meal needing 150 g dry should take the whole 505 g | FAIL | `expected 409.4595 to be close to 505` |
| No weight typed, 100 g taken of 185 g: result should be 300 g, as the MakePanel comment and BUILD_NOTES say | FAIL | `expected 555 to be 300`. 100 g is deducted and 555 g of cooked rice is added. In the browser the field also starts at 555 (`verification/phase-9/verifier-p9-fix1-short-pantry-made-it.png`). The 300 default works only when the take is edited. |
| Main ingredient swapped in through "Used something else?" (300 g basmati, weighed 900 g); ratio should be 3 | FAIL | `expected 4.864864864864865 to be close to 3`. The swapped-in food is ignored and the recipe's 185 g is used. |

## Regressions from the fix
| Item | PASS/FAIL | Evidence |
|---|---|---|
| Hand-typed "cooked white rice" (300 g, about 100 g dry) next to a weighed batch with a ratio of 4; a meal needs 285 g dry, so nothing should be listed | FAIL | `expected { 'white rice': [ 25, 'g' ] } to not have property "white rice"`. `ratioFor` in `src/lib/plan/cover.ts` gives the batch's own ratio to food that isn't prepped; `shoppingList` and `suggestDeductions` then use it for the hand-typed entry. Control with the batch at the table's ratio passes. |
| Earlier phases | PASS | 1910 unit and 84 e2e pass in the fresh clone; §5 journey passes |

## Global invariants
| # | PASS/FAIL | Evidence |
|---|---|---|
| 1 Gates offline, no keys | PASS | Fresh-clone table above |
| 2 No unsafe meal reaches the UI | PASS | Round-1 hostile-AI tests still pass |
| 3 No secrets in the browser | PASS | Build with sentinel values in all six key variables; greps of `.next/static` found 0 files |
| 4 AI validation and error state | PASS | Covered by the passing suites |
| 5 375×812 | PASS | No horizontal overflow, no tap target under 44 px ("2 passed") |
| 6 No instructions stored | PASS | Round-1 tests still pass |
| 7 Call budgets; repeats make 0 calls | PASS | Round-1 budget tests still pass |
| Auth | PASS | 219 requests without a session, none unexpected |

## Fix list for the builder
1. **A short pantry with an unedited take records a dry weight that differs from what was deducted.**
   - **What's wrong:** `mainUsed` (`src/lib/prep/used.ts`) silently chooses the recipe amount over the amount taken, and `usualYield` always resolves to the recipe yield here, because it passes `weighed = main.yieldGrams`.
   - **Reproduce:** `npx vitest run tests/verifier/phase9-fix1.test.ts -t "short pantry"` (all 5 fail).
   - **Passing looks like:** with the take left as suggested, the dry weight used is the amount taken, matching the README and the deduction. The weight field starts from it (100 g gives 300). To cover "the rest was never entered", the panel must ask the user (for example "Was that all of it? / I used ___ g") instead of guessing. The 5 tests pass, and the builder's two "short pantry … when the weight says so" tests are updated to match.
2. **The main ingredient taken through "Used something else?" is ignored for the ratio.**
   - **Reproduce:** `npx vitest run tests/verifier/phase9-fix1.test.ts -t "basmati"` → `expected 4.864864864864865 to be close to 3`.
   - **Passing looks like:** a take that replaces the main ingredient counts toward the dry or raw weight used (or the panel asks which entry was the main ingredient), and the test passes.
3. **A batch's own ratio is applied to cooked food that batch prep didn't make.**
   - **Reproduce:** `npx vitest run tests/verifier/phase9-fix1.test.ts -t "store-bought"` → `{ 'white rice': [ 25, 'g' ] }`.
   - **Passing looks like:** an entry without `madeFrom` converts at the table's ratio in `shoppingList`, `suggestDeductions` and nutrition. The test and its control both pass.
