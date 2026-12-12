VERDICT: FAIL

# Phase 9 (batch prep) verification, round 3 (after fix commit 54371d1)

*Saved by the main session from the verifier's returned text, because the verifier's Write tool refused to create a report file.*

The round-2 report is in git history (65fa6a4). All three round-2 fix items are fixed. The builder's first stated limit is acceptable. The second gives wrong pantry weights and nutrition figures, and probing `canReplace` and the main-ingredient count found canned or refried beans counted as dry weight. New verifier files, committed as 7d343ad: `tests/verifier/phase9-fix2.test.ts` (12 tests: 7 pass, 5 fail, all 5 failures being the findings below) and `tests/verifier/phase9-fix2.spec.ts` (Made it notes at 375×812, passes). No app code was edited.

## Fresh clone and gates
Clone of 54371d1, `npm ci`, every key unset, `MOCK_EXTERNAL=1`.

| Item | PASS/FAIL | Evidence |
|---|---|---|
| `npm ci` | PASS | `ci=0` |
| `npm run typecheck` | PASS | `tc=0`, "✓ Types generated successfully" |
| `npm run lint` | PASS | `lint=0` (`eslint . --max-warnings=0`) |
| `npm test` | PASS | "Test Files 38 passed (38) / Tests 1926 passed (1926)" (includes round-2 `phase9-fix1.test.ts`, all 9 now passing) |
| `npm run e2e` | PASS | "86 passed (55.2s)" |
| `npm run e2e:journey` | PASS | "1 passed (7.1s)" |
| Verifier §5 final acceptance journey, steps 1–11 (`npx playwright test --config tests/verifier/final-journey.config.ts`) | PASS | "1 passed (6.7s)"; screenshots `verification/phase-9/journey-verifier/01-onboarded.png` to `11d-pantry.png` |
| Full suite with the new verifier tests | FAIL | "Test Files 1 failed \| 38 passed (39) / Tests 5 failed \| 1934 passed (1939)". All 5 failures are in `phase9-fix2.test.ts` (below). |

## Round-2 fix items, rechecked
| Item | PASS/FAIL | Evidence |
|---|---|---|
| 1. Short pantry, take left as suggested: the dry weight used is the amount taken | PASS | `phase9-fix1.test.ts` "short pantry" (5 tests) pass. Browser: "VERIFIER short-pantry default weight: 300". The note reads: "Your pantry has less white rice than this batch takes (185 g). The amount you take is the amount counted as used: 100 g of white rice." (`verification/phase-9/verifier-p9-fix2-short-note.png`) |
| 2. Main ingredient taken through "Used something else?" counts toward the ratio | PASS | `phase9-fix1.test.ts` "basmati" passes (ratio 3). Browser, 100 g white rice + 85 g basmati: "…counted as used: 185 g of basmati rice and white rice", weight field 555 (`verification/phase-9/verifier-p9-fix2-stand-in-note.png`) |
| 3. Cooked food not made by batch prep converts at the table's ratio | PASS | `phase9-fix1.test.ts` "store-bought" and its control pass |

## The builder's stated limits
| Item | PASS/FAIL | Evidence |
|---|---|---|
| Limit 1: batch used up, no cooked rice in the pantry, a meal asks for "cooked white rice" | PASS (acceptable) | `phase9-fix2.test.ts` "limit 1": shopping for it `{"white rice":[100,"g"]}` and "dry equivalent counted (g): 37.5" per serving. Shopping uses the table (100 g dry) and over-buys by at most the gap between the table and the household's own ratio, which is the safe direction. Nutrition uses the household's last measured ratio, a legitimate estimate (§8). No figure here is wrong in a way the user would act on. |
| Limit 2: dressings and sauces count the recipe's amounts, not what was taken | **FAIL** | Yogurt herb dressing (245 g yogurt) made with the 100 g the pantry had. Preview takes `["plain yogurt",100]`. With no weight typed: "dressing entry grams (no weight typed): 283" → `expected 283 to be less than or equal to 139`. About 145 g of dressing that was never made goes into the pantry, so shopping and cooking count dressing that isn't there. With the weight typed as made (138 g): "madeFrom inputs: [["plain yogurt",245],…]" and a 50 g serving counts 88.8 kcal, about 89 g of yogurt in 50 g of dressing → `expected 88.80434782608695 to be less than 77.31884057971016`. That is 2.45× the yogurt actually used. A user hits this by making a smaller batch through the takes, or by being short of the main input and then entering the real weight, as the panel asks. |

## Probing "Used something else?" (`canReplace`) and the main-ingredient count
| Item | PASS/FAIL | Evidence |
|---|---|---|
| Hard rule: a chicken-thigh batch made with pork shoulder, pork-free eater | PASS | Contents `["Chicken thighs","chicken thighs","olive oil","salt","pork shoulder"]`, ratio 0.7. The meal "Chicken salad" with cooked chicken thighs shows title null and is not in the week. The rule follows the deduction, not the inference, so `canReplace` cannot break a hard rule. |
| Inference on plausible names | PASS (noted) | basmati, farro and minute rice are true. Rice vinegar, rice noodles, orzo, green beans, edamame, chickpea flour, lentil pasta, chicken stock and fish sauce are false. Also true: puffed rice, fried rice, baked beans, refried beans, bacon, ham, shrimp, "eggs ← chicken breast" and "tofu ← chicken thighs". These are visible in the note. |
| Bacon added to a chicken-thigh batch | PASS (noted) | Bacon counts as raw chicken: ratio 0.695 instead of 0.772. A meal needing 907 g raw takes 630 g of the 700 g batch, leaving about 10% phantom cooked chicken. The note shows it. Moderate, and visible. |
| **Canned or refried beans counted as dry weight** | **FAIL** | `mainTake` (`src/lib/prep/store.ts`) excludes only `formOfItem === "cooked"`. Canned entries ("canned black beans", or unit `can`) have their own key ("black beans"), so they count as dry, and silently (`own: true`, so no note). Two cans (850 g) made into Black beans, weighed 850 → `expected 1 to be greater than 2`. Refried beans through "Used something else?" → `expected 1 to be greater than 2`. A realistic top-up of 100 g dry + one 425 g can, weighed 655 → `expected 1.2476190476190476 to be greater than 2`. A meal needing 300 g dry beans then takes about 374 g of the 655 g, leaving about 281 g of phantom beans in the pantry that later shopping lists count. Nutrition counts cooked weight as nearly the same weight of dry beans (about 3.7× the kcal in real FDC values). This breaks Phase 9's "cooked weight is not dry weight". |
| Budgets: batch prep with a stand-in | PASS | `callCounters.ai.count()` is 0 |

## Global invariants
| # | PASS/FAIL | Evidence |
|---|---|---|
| 1 Gates offline, no keys | PASS | Fresh-clone table above |
| 2 No unsafe meal reaches the UI | PASS | Round-1 hostile-AI tests pass in the clone; the pork stand-in test passes |
| 3 No secrets in the browser | PASS | Build with sentinel values in all six key variables; greps of `.next/static` found 0 files each |
| 4 AI validation and error state | PASS | Covered by the passing suites |
| 5 375×812 | PASS | `phase9-fix2.spec.ts`, `phase9-fix1.spec.ts` and `phase9-prep.spec.ts`: "3 passed" |
| 6 No instructions stored | PASS | Round-1 tests pass |
| 7 Call budgets; repeats make 0 calls | PASS | Round-1 budget tests pass; stand-in make makes 0 AI calls |
| Auth | PASS | 42 routes × 5 methods and every page without a session: "requests=219 unexpected=0" |

Minor and not a fix item: with 100 g white rice plus 85 g basmati taken, the panel still says "Your pantry has less white rice than this batch takes" and "Less in your pantry than needed: white rice", although 185 g is counted.

## Fix list for the builder
1. **Dressings and sauces ignore what was taken, for both pantry weight and nutrition.**
   - **What's wrong:** `makeBatch` stores `yieldGrams = made.yieldGrams ?? recipe.yieldGrams` and `madeFrom.inputs` as the recipe's inputs for dressing and sauce batches (and the other "parts" kinds). The nutrition rule then divides the recipe's input grams by the entered weight.
   - **Reproduce:** `npx vitest run tests/verifier/phase9-fix2.test.ts -t "limit 2"` → `expected 283 to be less than or equal to 139` and `expected 88.80434782608695 to be less than 77.31884057971016`.
   - **Passing looks like:** for inputs taken from the pantry, `madeFrom.inputs` records the grams actually taken (an untracked input or staple keeps the recipe's amount). The weight field starts from the sum of those inputs, with water counted, as the grains now start from the amount taken. Both tests pass, and so does the existing "Making a batch leaves exactly the expected pantry amounts" coverage.
2. **Canned, refried or baked beans (and other ready-to-eat forms) count as dry weight of the main ingredient.**
   - **What's wrong:** in `mainTake` (`src/lib/prep/store.ts`), `counts` excludes only `formOfItem(item) === "cooked"`. Canned entries pass both as "own" and through `canReplace`, which says true for "refried beans", "baked beans" and "fried rice".
   - **Reproduce:** `npx vitest run tests/verifier/phase9-fix2.test.ts -t "canned|refried"` → `expected 1 to be greater than 2` (twice) and `expected 1.2476190476190476 to be greater than 2`.
   - **Passing looks like:** a taken entry whose form is not dry (canned or cooked, by name or unit), or one named as a prepared dish (refried, baked or fried), counts as its weight ÷ the table's ratio, or is left out of the dry weight. Then 100 g dry + one 425 g can weighed at 655 g gives a ratio above 2, and a meal needing 300 g dry takes all of the batch. The three tests pass.
