VERDICT: FAIL

# Phase 12e independent verification, round 1

Checked `7c2c868` in a fresh local clone at `/private/tmp/verifier12e.U9ALa1/repo`. The branch tip at clone time was a documentation checkpoint, so I detached the scratch clone at the requested builder commit. I added verifier fixtures there and copied only the verifier tests and evidence to the worktree. The checks used mock adapters, in-memory databases, production builds, Chromium and port 3113. Codex performed the independent check while Claude was unavailable.

## Required fixes

All six failures reproduce with `npm test -- tests/verifier/phase12e-prep.test.ts`. Locations describe the code at the tested commit.

1. **Keep the ratios in the explanation consistent with the actual deductions.** For 200 g dry, a manual 120 g cooked lot covers 50 g at 2.4, then a measured 150 g lot covers 60 g at 2.5. The correct 90 g shortfall appears, but the first step uses 2.5 and explains only 48 g of cover. Use each supplying lot’s ratio in the disclosure. See `src/lib/plan/shopping.ts:304–305`.
2. **Do not apply a later meal’s batch ratio to an earlier meal.** Dec 17 needs 480 g cooked with no usable batch. Dec 18 needs 500 g cooked and has exactly 500 g ready that day at 2.5. The code converts Dec 17 at 2.5 too and asks for 195 g (192 g rounded). It needs 200 g at 2.4. Associate the ratio with the actual remaining need before combining totals. See `src/lib/plan/shopping.ts:265–283`.
3. **Keep cooked canned ingredients out of dry batch coverage.** Plan the Chickpeas starter and observe one cup on the list. Add one 400 g can of canned chickpeas. Only salt remains. The dry chickpeas must stay on the list. The manual-stock filter sends canned food to raw stock when the only need is dry. See `src/lib/plan/shopping.ts:219–226`.
4. **Do not infer a food ratio from an expired lot.** Two cups of cooked freekeh weighing 480 g stay in cups with Edit in an empty pantry. An expired lot turns that row into 175 g dry by applying a guessed 2.8 ratio. An unusable lot gives no conversion for this meal. See `src/lib/plan/shopping.ts:262–270` and `src/lib/plan/cover.ts:52–60`.
5. **Include unweighed eligible cooked stock in the uncertainty check.** With one bag of cooked farro of unknown weight and a 480 g cooked need, the app claims zero prepared cover and an exact 200 g dry shortfall. Retain the original need and offer Edit while the shortfall is unknown. See `src/lib/plan/shopping.ts:169–170,274–277`.
6. **Save the same cup conversion the user sees after changing the cooked switch.** Start with two cups of farro weighing 360 g. Take one cup and select Already cooked. The conversion says 190 g, but the expected and saved output is 180 g. The native-unit shortcut skips the switched conversion and the server still uses 180 g per cup. Check both the resulting grams and dry equivalent. See `src/components/prep/Measures.tsx:15–24` and `src/lib/prep/store.ts:485–490`.

## Done when

| Check | Result and evidence |
| --- | --- |
| 480 g farro, 2.4, 160 g on hand, 40 g to buy | PASS for the worked example. A persisted dinner produced the expected row. Checking twice added one purchase and undo restored the calculation. The browser also checked the arithmetic and retry state. |
| Measured 500 g from 200 g dry | PASS for the simple case. The real batch recorded 2.5. Against 600 g demand it covered 500 g, leaving 40 g to buy. **FAIL** for mixed and date-dependent coverage, fixes 1–3. |
| Dec 17 ferment | PASS. The persisted 820 g batch was ready Jan 7, 2027 and due Mar 8. Of four 50 g requests on Jan 6, Jan 7, Mar 8 and Mar 9, only the two boundary dates drew stock. A cabbage request drew none. The browser checked Started, freezer disabled and the missing cup warning. See [dates](screens/ferment-dates.png). |
| Grams, ounces, cups and missing weights | **FAIL**, fix 6. The two normal mixed-unit saves passed. One and a quarter cups used 225 g and 16 oz made 453.592 g. Four ounces used about 113.4 g and two cups made 380 g. A measured 225 g per cup overrode the cooked estimate, keeping 180 g for raw. An unsupported cup choice kept the 820 g draft. See [take and yield](screens/cups-and-ounces.png) and [warning](screens/missing-weight.png). |
| Failed Add to pantry, then Try again | PASS. The browser dropped the actual POST response after the server committed. It retained the draft and recovered a single pantry entry. An independent concurrent replay with the same UUID also committed once, rejected another UUID and undid cleanly. See [retained draft](screens/lost-response.png). |
| Unknown quantities and ratios | **FAIL**, fixes 4–5. Simple unknown meal weights and absent conversions without unrelated stock kept the original amount and unit. |
| Phase 9 checks and §5 | PASS at this stage. All Phase 9 tests passed. `npm run e2e:journey` passed 1/1 in 22.5 s. Playwright with `tests/verifier/final-journey.config.ts` passed 5/5 in 19.3 s and `tests/verifier/final-v1-journey.config.ts` passed 1/1 in 20.0 s, covering all 13 prior steps. |

## Fresh-clone checks and §3

| Check | Evidence |
| --- | --- |
| Installation, types, lint | PASS. `npm ci --offline --no-audit --no-fund` installed 475 packages. `npm run typecheck` and `npm run lint` passed with the added verifier files. |
| Full unit and integration suite | **FAIL**. `npm test -- --maxWorkers=4` gave 2,491 passed, six failed and one conditional skip in 49.69 s and again in 58.11 s. Every failure was in the new verifier file. All earlier tests, including the Phase 9 regressions, passed. |
| Browser suite | PASS. `E2E_PORT=3113 npm run e2e` passed 171/171 in 8.2 min. |
| Hard rules | PASS. Existing real-store tests covered renamed preparations and hidden allergens, rejected swaps, leftovers and changed household rules. |
| Client secrets | PASS. Zero matches across 57 files in `.next/static` for AI, nutrition, YouTube, database, blob and session key names, the test session secret or the mock password. |
| AI schema and retry | PASS. The adapter and library planning tests covered schema rejection, one retry and a clear error after repeated failure. |
| Phone | PASS. `VERIFY_SHOTS=1 E2E_PORT=3113 npx playwright test -c tests/verifier/phase12e-phone.config.ts` passed 1/1 in 5.0 s with no horizontal overflow or targets below 44 px at 375×812. A real planned salad used cooked farro. The [40 g row stayed visible](verifier-loading.png), [explained its calculation](verifier-actual-farro.png), then disappeared after a 40 g top-up. [Checking](verifier-checking.png) showed no inputs. Cancel kept pantry records unchanged. Zero and 527 cups were rejected. [Saving](verifier-adding.png) displayed one progress message and stored 2.5 cups as 475 g. |
| No full recipe instructions | PASS. Existing storage, import, recipe and instruction-rejection tests passed. The change adds request identity and arithmetic, with no new method or instruction storage. |
| Call budgets | PASS. Mock counters showed zero AI calls on planning batches. All adapters remained at zero through the real save, replay, undo, plan reads, checkoff and repeated checkoff after fixture setup. |

The three requested decisions are recorded in USER_TODO.md. Full step 14 is a separate sign-off after 12e passes.
