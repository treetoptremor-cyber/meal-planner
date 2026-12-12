VERDICT: PASS

# Phase 10 (breakfast) verification, round 2 (recheck of fix commit be52979)

*Saved by the main session from the verifier's returned text, because the verifier's Write tool refused to create a report file. The round-1 FAIL report is in git history (89b496c, 9a0c2a6).*

Round 1 (commit 4f1fc23) failed on 2 items. This round: fresh clone of be52979, `npm ci`, every API key unset, `MOCK_EXTERNAL=1`. Tests are committed as c42f5a8 `verify phase-10: PASS`. No app code was edited.

## The disputed assertion (phase10-breakfast.test.ts, "one My breakfast plus a made baked-oatmeal batch")
Decided independently: **the assertion over-reached; the app is right.**
- Probe (same setup as the test) printed the batch and the week: `useBy":"2027-05-07"` (Friday), `"portions":6`, and mornings `05-03 Baked oatmeal prep > 05-04 Fruit bowl > 05-05 Baked oatmeal prep > 05-06 Fruit bowl > 05-07 Baked oatmeal prep > 05-08 Fruit bowl > 05-09 Fruit bowl`.
- §4 Phase 10 forbids a consecutive repeat only "while 2 or more safe options exist". On Saturday and Sunday the oatmeal is past use-by, so Fruit bowl is the only option. Avoiding the repeat would need a third option, which means an AI call, and the same item requires 0 calls. The round-1 fix text said the same.
- The test was changed to stay strict where the plan requires it. A repeat is allowed only where morning i or i-1 has a single option. Within the window from made-on to use-by (2 options), the sequence must have no consecutive repeat. The prep must never sit on a morning after its use-by. 0 AI calls, all 21 ready, and more than 1 prep morning are unchanged.
- The use-by date counts as inclusive. That is the app's convention since phase 9 (`shopping.ts:153` `item.useBy >= date`; `breakfast.ts` `prep.until >= row.date`), and phase 9 passed on it.

## New round-2 tests (tests/verifier/phase10-breakfast.test.ts, now 36 tests)
| Test | Why | Result |
|---|---|---|
| Oatmeal unsafe for a dairy eater: the AI tops up, and oatmeal is never placed for them | The fix changed how safe options are counted (`everyone`). This checks that hard rules still decide it. | PASS: `ai()=1`, breakfast slots asked, no prep and no dairy on Bo's mornings, no consecutive repeat |
| Oatmeal plus 1 My breakfast; lock each morning from Monday to use-by in turn, then re-plan | Combines fix 1 (locks) with fix 2 (prep window) | PASS: 0 AI calls each time, the locked morning keeps its title, no repeat inside the window, no prep after use-by |
| 12 My breakfasts and a locked morning: plan and re-plan | The fix's exhaustive search (200k-node cap) must stay fast and correct when cut off | PASS: 1497 ms for the whole test, 0 AI calls, no consecutive repeat |

## Fresh clone and gates
| Item | PASS/FAIL | Evidence |
|---|---|---|
| `npm ci` | PASS | `ci=0` (clone of be52979, with the updated verifier test copied in) |
| `npm run typecheck` | PASS | `tc=0`. The final test file also passes `tsc --noEmit`: `tc=0`. |
| `npm run lint` | PASS | `lint=0`. The final test file also passes eslint `--max-warnings=0`: `lint=0`. |
| `npm test` | PASS | "Test Files 44 passed \| 1 skipped (45)", "Tests 2104 passed \| 1 skipped (2105)". The skip is the legacy test, which needs LEGACY_DIR (run below). |
| Final `phase10-breakfast.test.ts` in the clone | PASS | "Tests 36 passed (36)" |
| `npm run e2e` | PASS | "93 passed (1.3m)" |
| `npm run e2e:journey` | PASS | "1 passed (6.4s)" |
| Verifier §5 journey (`tests/verifier/final-journey.config.ts`) | PASS | "§5 final acceptance journey (mocked, phone size)", "1 passed (8.1s)" |

## Round-1 fix items
| Item | PASS/FAIL | Evidence |
|---|---|---|
| Fix 1: re-plan works around a locked breakfast | PASS | `lock day` 0 to 6 and "40 random" pass in the clone run ("36 passed") |
| Fix 2: My breakfasts plus a prep covering the week makes 0 AI calls | PASS | The corrected test: `ai()=0`, all 21 slots ready, 3 prep mornings, all on or before use-by |

## Done when (Phase 10)
| Item | PASS/FAIL | Evidence |
|---|---|---|
| 21 slots, a breakfast every day, none leftovers or offering to be | PASS | "a new week has 21 slots…"; spec shows 0 leftover buttons on a breakfast |
| Empty library: 1 call (2 with a retry) | PASS | "empty library: 1 call fills all 21 slots, asking for 3 breakfast options…" plus retry tests |
| 2 in My breakfasts alternate; the AI isn't asked for breakfasts | PASS | Unit tests |
| None chosen, empty library: 3 options rotate | PASS | 3 distinct titles, each on 2 or more mornings, no consecutive repeat |
| Randomized plans never repeat while 2+ safe options exist | PASS | "40 random plans…", lock day 0 to 6, the round-2 lock and use-by test, the 12-option test |
| Searched and typed breakfasts join My breakfasts and set one morning; typed = 1 call, repeat = 0, cancel saves nothing | PASS | Unit tests; `phase10-breakfast.spec.ts` "2 passed" |
| A rule-breaking typed or searched breakfast is never placed, and the app says why | PASS | Unit tests; `verification/phase-10/verifier-p10-choose-refused.png` |
| Library and preps cover every slot → the AI is not called | PASS | Library-only case and My breakfast plus prep case: `ai()=0` |
| Baked oatmeal batch: ingredients leave once, portions per cook, undo exact | PASS | "fills several mornings, its inputs leave the pantry and the list once…" |
| Adversarial breakfasts (peanut, sesame, dairy, vegetarian; pesto, fish sauce, Worcestershire, ghee, tahini; renamed prep) | PASS | Adversarial unit tests (generate, 2 swaps on each of 7 mornings, re-plan, stored alternates), plus the round-2 dairy test |
| Swap, lock and re-plan; first two swaps make 0 calls | PASS | Unit tests |
| Cooking a breakfast, Who ate, the diary | PASS | Unit test (pantry 1000 → 800 g, diary slot "breakfast", undo exact) |
| Lunches and dinner servings same as before | PASS | Golden test `phase10-servings.golden.json` (112 rows) within `npm test` |
| A 14-slot week opens; migration loses nothing | PASS | Legacy DB re-made with phase-9 code (5ac0dfe) via `legacy-maker.phase9.ts.txt` ("Tests 1 passed (1)"), then `LEGACY_DIR=… npx vitest run tests/verifier/phase10-legacy.test.ts` → "Tests 1 passed (1)" |
| Every screen at 375×812, and §5 | PASS | Spec checks `scrollWidth - innerWidth` and tap targets under 44 px on 8 screens, re-captured this round: `verification/phase-10/verifier-p10-*.png`. The §5 journeys pass. |

## Global invariants
| # | PASS/FAIL | Evidence |
|---|---|---|
| 1 Gates pass with no keys | PASS | Gates table |
| 2 No rule-breaking meal in the UI | PASS | Adversarial unit tests, the round-2 dairy test, phase 5 and 9 randomized suites in `npm test` |
| 3 No secrets in the client | PASS | `npm run build` with canary values for all 6 secrets → `build=0`; grep of `.next/static` for the 6 canary values and the 6 key names → `0` files. A loose `canary` grep matched only React's `19.3.0-canary-…` version string. |
| 4 Schema validation and retry | PASS | Invalid plan answer: 2 calls, then an error (unit test) |
| 5 Phone size | PASS | Screenshots above |
| 6 No instructions stored | PASS | Unit tests on stored cards, plans and preps |
| 7 Call budgets, repeats = 0 | PASS | Counter assertions above. An exact repeat makes 0 calls of every kind. |
| Auth | PASS | `phase10-breakfast.spec.ts:40` "new breakfast routes refuse requests without a session", plus `phase0-auth.spec.ts`: "9 passed" |
