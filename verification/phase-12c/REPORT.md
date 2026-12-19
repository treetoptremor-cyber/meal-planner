VERDICT: FAIL

# Phase 12c independent verification, round 1

I tested the portion build at `91583a4` in a fresh branch clone at `/private/tmp/verify-12c.kohTlv`. Its HEAD was `74e8e31`, whose only further change was the resume note. This report covers that build alone. Later work on the branch requires a new verification round. I used an independent Codex pass because the requested Claude verifier was unavailable. All checks used mock services with no external credentials. Browser tests used port 3113 and in-memory data.

## Fixes required

1. **Keep the actual cooked quantities for different dinner and lunch sizes.** In `src/lib/plan/cook.ts:154`, storage of the cooking scale is skipped whenever the weighted total happens to equal the headcount. `src/lib/plan/board.ts:206–216` then reapplies the dinner scale to every serving after cooking. For two 300 g dinners and two 200 g lunches against a 250 g base, the total should stay at 1,000 g. The 320 g radishes and 680 g second ingredient became 384 g and 816 g on cooking and stayed wrong through a correction. Keep the actual 320 g and 680 g through cooking, nutrition edits and reload. See the offsetting portions case in `tests/verifier/phase12c-portions.test.ts`.
2. **Use the original serving for a diary correction.** Cook a 250 g, 390 kcal library recipe. Later double its ingredient weights on the library card and correct the eaten amount to 200 g. The diary now records 156 kcal. It should record 312 kcal and undo to 390 kcal. In `src/lib/plan/portion-edit.ts:21–30,52–57` the base comes from the edited card while the nutrients come from the original log. Keep the original basis and quantities in the sheet, meal and diary while still enforcing the safety gate. The independent library edit case reproduces this.
3. **Require the same preparation for cups.** `src/lib/plan/portion-basis.ts:28–49` accepts a single raw ingredient's household measure even when the finished dish explicitly has another preparation. “Mashed potatoes” made from raw potato accepts a cached raw cup as a matched 130 g cup. Without a suitable finished-dish weight, keep the draft and require grams or ounces. A raw prep-table value alone also cannot establish the weight of a mashed cup. See the independent mashed potato case.
4. **Apply the existing validation rules to the portion and yield fields.** `src/components/plan/PortionForm.tsx:12,27–31,50–54` uses a dot-only parser and does not focus the first invalid field. The guide's Validation chapter and Phase 12b apply to this new form. Accept a single decimal comma for each amount, preserve the typed string, identify the specific error and focus the first invalid field. See `tests/verifier/phase12c-sheet.spec.ts`.

## Phase 12c checklist

| Done when | Result | Evidence |
| --- | --- | --- |
| 300 g against a 250 g base | PASS | 1.2 exactly, 192 g of radishes for two, 468 kcal each. Repeated edits including 250.00025 g preserve precision. See fix 1 for a separate linked cooking defect. |
| Eaten meal and undo | FAIL | Ordinary case passes at 390 → 312 → 390 kcal and 25 → 20 → 25 mg calcium, with double totals for a second eater taking two servings. Purchases, stock and cook events stayed fixed. Fix 2 covers an edited recipe. |
| Ounces and unit switches | PASS | The server retained 297.6699928125 g for 10.5 oz, displayed as 297.67 g. The original phone test round-tripped 300.123 g. |
| Cups in priority order and no weight | FAIL | Measured 125 g beat a sliced 110 g cup, which beat a 100 g volume estimate. A meal without a suitable weight refused cups. Fix 3 covers the contradictory preparation. |
| Limits, failed save and retry | FAIL | The five required invalid entries, 1 g and 5,000 g boundaries, out-of-range equivalents, missing yield, disabled save, intercepted HTTP 503 and identical retry body passed. Fix 4 covers the missing shared validation behavior. |
| Remove, swap and checked shopping | PASS | A 160 g purchase stayed checked. The remaining 32 g was shown as a 35 g purchase. Remove restored the original ingredients, swap bought 250 g of the replacement, and a dinner swap cleared both its own and its linked lunch's portions. |
| Safety and call budgets | PASS | A new allergy hid both the dinner and its lunch and blocked both edits. Mock counters stayed at zero for portion operations, including repeated inputs. |
| §5 | PASS for 12c | Both independent journeys passed. The 300 g lunch, ingredient change and shopping change for step 14 passed in the portion phone test. The remaining step 14 checks wait for 12d, 12e and final acceptance. |

## Scope and interpretations

I accept the per-serving recipe yield control on the scheduled meal. The existing recipe model has no measured cups field, and the ratio is the same as for a whole recipe. Summing complete ingredient weights when yield is absent, asking for missing weights, labeling volume estimates, and keeping the existing 5 g shopping increments are reasonable. The guide's sample cup weights are illustrative. The extra yield control, household data and actual meal art explain differences from the phone proofs. The contradictory food preparation in fix 3 is outside that allowance.

I applied all migrations through 0016 to an in-memory PGlite database, seeded 21 planned, locked, skipped and cooked rows, and applied 0017. All existing columns compared equal and every new portion was null. The existing schema, retry and no-instructions checks ran with the unit suite. The change adds no AI request, recipe instructions or external provider. A search of `.next/static` for the environment key names and the test password and session-secret values found no matches.

## Run evidence and §3

| Check | Result |
| --- | --- |
| `npm ci --no-audit --no-fund`, `npm run typecheck`, `npm run lint` | PASS. All exited 0. The added verifier files also passed `npx tsc --noEmit` and scoped ESLint with zero warnings. |
| `npm test` | PASS on the submitted suite, 2,449 tests in 58 files over 44.01 s. The conditional Phase 10 migration case skipped because its Phase 9 fixture was absent. This includes adapter validation, one retry and a clear error, forbidden recipe instructions, hard rules and call budgets. |
| `E2E_PORT=3113 npm run e2e` | PASS on the submitted suite, 167/167 in 8.1 minutes including the builder's phone portion case and previous verifier tests. |
| `E2E_PORT=3113 npm run e2e:journey` | PASS, 1/1 in 21.9 s. |
| `tests/verifier/final-journey.config.ts` | PASS, 5/5 in 18.7 s on port 3113. |
| `tests/verifier/final-v1-journey.config.ts` | PASS, 1/1 in 19.7 s on port 3113. All 13 implemented steps ran, including the farro and chickpea lunch. |
| `npx vitest run tests/verifier/phase12c-portions.test.ts` | FAIL, 5 passed and 3 failed. See items 1–3 above. |
| `VERIFY_12C_SHOTS=1 E2E_PORT=3113 npx playwright test tests/verifier/phase12c-sheet.spec.ts` | FAIL on focus and decimal commas. Four 300.1234 g → 10.587 oz → 300.1234 g cycles passed. At 375×812 there was no horizontal overflow and all visible sheet controls were at least 44 px. |

The independent browser check found that `1,2.5` left the field unfocused and showed a positivity message. The valid numbers `300,5`, `250,5` and `2,5` produced three errors and zero requests. See [mixed separators](verifier-mixed-separators.png) and [decimal commas](verifier-decimal-comma.png). A fixture substituted the estimate in the plan response to confirm the [Estimated notice](verifier-estimated.png) appears before saving. The server-side eligibility and priority tests used the actual resolver. The submitted [failed save](portionError.png), [saving](portionSaving.png), [planned meal](portionSaved.png) and [week](portionWeek.png) evidence supplements these captures.

No application or builder test file was edited. The submitted suite passed before the independent checks were added. The combined suite requires the four fixes above.
