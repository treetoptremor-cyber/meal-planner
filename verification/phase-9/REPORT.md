VERDICT: FAIL

# Phase 9 (batch prep) verification, round 4 (after fix commit 89044d2)

*Saved by the main session from the verifier's returned text, because the verifier's Write tool refused to create a report file.*

The round-3 report is in git history (95360f4). Both round-3 fix items are fixed, and all gates, the journey, §5 steps 1–11, auth and the secrets grep pass. Probing the new `readyToEat` classification (`src/lib/prep/recipe.ts`) found wrong calls in both directions. Each one gives a wrong cooked-to-dry ratio, so pantry cover, shopping and nutrition figures are wrong too. This is the same "cooked weight is not dry weight" defect as round-3 item 2, reached through other wording. New verifier files, committed as 3058f46: `tests/verifier/phase9-fix3.test.ts` (56 tests: 47 pass, 9 fail, and all 9 failures are the findings below) and `tests/verifier/phase9-fix3.spec.ts` (passes). No app code was edited.

## Fresh clone and gates
Clone of 89044d2, then `npm ci`. Every key unset, with `MOCK_EXTERNAL=1`.

| Item | PASS/FAIL | Evidence |
|---|---|---|
| `npm ci` | PASS | `ci=0` |
| `npm run typecheck` | PASS | `tc=0`, "✓ Types generated successfully" |
| `npm run lint` | PASS | `lint=0` |
| `npm test` | PASS | "Test Files 39 passed (39) / Tests 1948 passed (1948)". Includes round-3 `phase9-fix2.test.ts`; all 12 now pass. |
| `npm run e2e` | PASS | "88 passed (56.3s)" |
| `npm run e2e:journey` | PASS | "1 passed (7.1s)" |
| §5 final acceptance, steps 1–11 (`npx playwright test --config tests/verifier/final-journey.config.ts`) | PASS | "1 passed (7.7s)" |
| Full suite with the new verifier tests (main repo, same commit) | FAIL | "Test Files 1 failed \| 39 passed (40) / Tests 9 failed \| 1995 passed (2004)". All 9 failures are in `phase9-fix3.test.ts`. |

## Round-3 fix items, rechecked
| Item | PASS/FAIL | Evidence |
|---|---|---|
| 1. Dressings and sauces count what was taken (pantry weight and nutrition) | PASS | `phase9-fix2.test.ts -t "limit 2"` passes. Yogurt herb dressing made with 100 g of the 245 g yogurt stores `madeFrom.inputs` plain yogurt = 100 and a weight ≤ 145 g. Browser: weight field "138", with the note "The amount you take is the amount counted as used: 100 g of plain yogurt (the recipe takes 245 g)…" (`verification/phase-9/verifier-p9-fix3-short-dressing.png`). |
| 2. Canned, refried and prepared forms are not counted as dry weight | PASS for the reported cases | `phase9-fix2.test.ts -t "canned\|refried"`: all 3 pass (ratio > 2). Browser: one can of black beans gives the note "canned black beans is already cooked, so its weight is counted as the dry or raw black beans it stands for…" and weight field 425 (`verification/phase-9/verifier-p9-fix3-canned-note.png`). Other wordings fail; see the next table. |

## Probing `readyToEat`
`npx vitest run tests/verifier/phase9-fix3.test.ts`

| Item | PASS/FAIL | Evidence |
|---|---|---|
| Ready-to-eat forms recognized: canned, unit `can`, jarred, tinned, refried, precooked, "pre-cooked", "pre cooked", steamed, ready-to-eat, frozen chickpeas, microwave rice pouch, ready rice, frozen brown rice, frozen cooked quinoa, leftover rice, "rice, cooked", fried rice, rotisserie chicken, hard-boiled eggs | PASS | 21 of 23 cases pass |
| Canned food named by its container | **FAIL** | `"can of black beans"` (unit item) and `"chickpeas (15 oz can)"` (unit g): "expected false to be true". In a batch, 100 g dry plus one 425 g "can of black beans", weighed 655 g: main take `{"name":"can of black beans","own":false,"ready":false,"gramsEach":425}`, giving "expected 1.2476190476190476 to be greater than 2". |
| Rice pouch whose name ends in "pouch" | **FAIL** | "microwave rice pouch" (250 g) taken for White rice and weighed 250 g gives main take `"items":[]`. `canReplace` misses it (its last word is "pouch"), so the recipe's 185 g of dry rice counts as used: "expected 1.3513513513513513 to be greater than 2.5". Controls: "microwave rice" passes (ratio > 2.5), and so does "precooked lentils" (ratio > 2). |
| Dry or raw food not misread: jasmine, wild rice blend, basmati (bag), uncooked, "(uncooked)", parboiled, boil-in-bag, "5 lb bag", pearled farro, frozen raw chicken thighs, frozen chicken breast, chicken (package), pre-soaked dried black beans, dried beans (bag), cannellini (bag), "Cannery Row dried pinto beans" | PASS | 16 of 19 cases pass. In batches, frozen raw chicken thighs give a ratio between 0.6 and 0.9, and pre-soaked dried black beans between 2 and 2.6. |
| "par-boiled rice" (hyphenated) | **FAIL** | "expected true to be false". `COOKED` (`src/lib/plan/foods.ts`) matches `\bboiled\b` after the hyphen. In a batch, 185 g weighed 555 g gives main take `"ready":true,"gramsEach":0.333…`: "expected 9 to be less than 3.5". The panel also wrongly says it "is already cooked". |
| Dried beans or lentils kept in a jar | **FAIL** | `"dried black beans"` and `"dry lentils"` with unit `jar`: "expected true to be false". `formOf` treats unit `jar` as canned, even when the name says dried. In a batch, 450 g weighed 1035 g gives main take `"ready":true,"gramsEach":195.87`: "expected 5.284102564102564 to be less than 2.6". |

## Dressing-and-sauce path and hard rules
| Item | PASS/FAIL | Evidence |
|---|---|---|
| Exact deductions | PASS | Yogurt herb dressing with 100 g yogurt: yogurt removed, parsley 85, lemon juice 85, garlic 95 (`toBeCloseTo(…, 5)`) |
| Undo restores exactly | PASS | A sorted pantry snapshot after `undoBatch` `toEqual` the snapshot before the batch |
| Taking more than the recipe counts | PASS | 45 g parsley taken: `inputs.parsley` = 45, and the pantry parsley is 55 |
| Nutrition follows what was taken | PASS | 100 g of a 138 g dressing (100 g yogurt) counts within 0.95–1.15× of (100/138)×97 kcal, scaled from per serving to the whole dish |
| Hard rule follows what was taken | PASS | Tahini (30 g) taken into a yogurt dressing: `contents` includes "tahini"; for a sesame eater the meal has title null and is not in the week |
| Renamed partial-tahini dressing | PASS | Lemon tahini made with 20 g tahini, renamed "house dressing": the meal "Slaw" is blocked and not in the week |
| Batch prep makes 0 AI calls | PASS | `callCounters.ai.count()` is 0 after the dressing make |

## Global invariants
| # | PASS/FAIL | Evidence |
|---|---|---|
| 1 Gates offline, no keys | PASS | Fresh-clone table above |
| 2 No unsafe meal reaches the UI | PASS | Hostile-AI suites (pesto, fish sauce, Worcestershire, ghee, tahini) pass; the tahini dressing tests above pass |
| 3 No secrets in the browser | PASS | `npm run build` (build=0) with sentinel values in all six key variables; `grep -rl` over `.next/static` found 0 files for each sentinel and key name |
| 4 AI validation and error state | PASS | Covered by the passing suites |
| 5 375×812, no horizontal scroll, tap targets ≥ 44 px | PASS | `phase9-fix3.spec.ts` "1 passed"; the earlier phase 9 specs pass in e2e |
| 6 No instructions stored | PASS | Earlier tests pass in the clone |
| 7 Call budgets; repeats make 0 calls | PASS | Budget suites pass; batch prep makes 0 AI calls |
| Auth | PASS | `next start` on the built clone, no cookie: 41 API routes × 5 methods plus pages, "api requests=220 unexpected=0". All pages return "307 → /login". `phase0-auth.spec.ts` passes (6 tests). |
| Regressions | PASS | Every earlier test passes; the only failures are the 9 new probes |

## Fix list for the builder
1. **Canned food named by its container counts as dry weight.**
   - **What's wrong:** `CANNED` in `src/lib/plan/foods.ts` matches only "canned", "tinned" and "jarred". "can of black beans" and "chickpeas (15 oz can)" are classed as dry, so `readyToEat` returns false.
   - **Reproduce:** `npx vitest run tests/verifier/phase9-fix3.test.ts -t "can of black beans|15 oz can"` (2 failures, and the ratio 1.2476… test).
   - **Passing looks like:** a name containing "can" or "tin" as a container (for example "can of …" or "… (15 oz can)") is classed as canned, and all three tests pass.
2. **Dried beans or lentils with unit `jar` are treated as ready to eat.**
   - **What's wrong:** `formOf` returns "canned" for unit `jar` before it looks at the name, so "dried black beans" (1 jar, 450 g) counts as 196 g dry.
   - **Reproduce:** `npx vitest run tests/verifier/phase9-fix3.test.ts -t "jar"`.
   - **Passing looks like:** a name that says dried, dry or uncooked stays dry whatever its unit, and all three tests pass.
3. **"par-boiled rice" is treated as cooked.**
   - **What's wrong:** `COOKED` matches `\bboiled\b` in "par-boiled". Parboiled (converted) rice is sold dry.
   - **Reproduce:** `npx vitest run tests/verifier/phase9-fix3.test.ts -t "par-boiled"`.
   - **Passing looks like:** "par-boiled", "par boiled" and "parboiled" are all dry, the panel no longer says "already cooked", and both tests pass.
4. **A rice pouch whose name ends in "pouch" is not counted at all, so the recipe's dry amount is used.**
   - **What's wrong:** `canReplace` compares last words, so "microwave rice pouch" is no stand-in for white rice. The take is ignored and `mainUsed` falls back to the recipe's 185 g of dry rice, giving a ratio of 1.35 for 250 g of cooked rice.
   - **Reproduce:** `npx vitest run tests/verifier/phase9-fix3.test.ts -t "rice pouch"`.
   - **Passing looks like:** a name holding the main food's own word ("rice") plus only packaging or ready-to-eat wording (pouch, microwave, cup, bowl) counts as a ready-to-eat stand-in at the table's ratio, giving a ratio above 2.5. The test passes, and the "microwave rice" control and the earlier `canReplace` negatives (rice vinegar, rice noodles) still hold.
