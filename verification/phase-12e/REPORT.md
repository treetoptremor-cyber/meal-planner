VERDICT: PASS

# Phase 12e independent verification, round 2

I checked builder commit `3c1f0ae`, including fixes `a2f99f7` and `f2bf7a8`, in a fresh local clone at `/private/tmp/verifier12e-r2.kcGVuQ/repo`. The cloned tip was `622aafa`. Its application and builder tests were identical to `3c1f0ae`. The intervening commits added only the first verdict, phone checks, evidence and a progress note. This independent Codex run used mocked services, a local in-memory database and Chromium on port 3113. No earlier assertions were edited. [The first report](Round-1.md) records the six original failures.

## All six corrections rechecked

| First-round issue | Result from the unchanged regression tests |
| --- | --- |
| 1. Mixed ratios | PASS. The 120 g manual lot covers 50 g dry at 2.4. The 150 g measured lot covers another 60 g at 2.5. Both steps now match the remaining 90 g of a 200 g dry need. |
| 2. Future batch affecting earlier demand | PASS. A measured batch ready Dec 18 covers that day's 500 g dinner only. Dec 17 still needs 200 g dry for 480 g cooked. A partial second day calculated its own 350 ÷ 2.5 independently. |
| 3. Canned items as dry batch inputs | PASS. The one-cup dry Chickpeas starter requirement stayed on the real shopping list after adding a 400 g can. The separate cooked meal could still draw from that can. |
| 4. Expired lot supplying a guessed ratio | PASS. Two cups of cooked freekeh stayed in cups with Edit, both alone and alongside an expired measured batch. A future lot was ignored too. |
| 5. Unknown amount of prepared food | PASS. An eligible unweighed bag of cooked farro now keeps the original cooked demand and Edit. Expired unweighed stock did not change the calculation. |
| 6. Switching a pantry cup from dry to cooked | PASS. One cup of farro switched to cooked [showed 190 g](screens/native-cup-switched.png), made 190 g and left 170 g from the starting 360 g. The recorded dry equivalent was 190 ÷ 2.4. |

The implementation now records each dry deduction's actual ratio, retains the source of each partial need and tracks unweighed eligible stock. The browser shows separate conversion steps for different ratios. Native cup submissions convert the displayed grams back to the pantry unit. I also added `tests/verifier/phase12e-matrix.test.ts` in `04a8e8c`. Its 96 combinations of two dates, manual and measured lot sizes, stock order and dry stock all matched an independent calculation, including disappearance at full coverage.

## Done when

| Requirement | Evidence |
| --- | --- |
| Worked farro examples | PASS. A persisted 480 g dinner at 2.4 with 160 g dry produced a 40 g shopping row. Checkoff twice added only one purchase and undo restored the row. A saved 500 g batch from 200 g dry had ratio 2.5. Against 600 g cooked demand, its 100 g remainder needed 40 g dry. The phone test also [opened a real calculated 40 g row](verifier-actual-farro.png), [kept it during refresh](verifier-loading.png) and saw it disappear after a 40 g top-up. |
| Ferment dates and eligibility | PASS. Dec 17 plus 21 days gave Jan 7, 2027. Fridge use-by was Mar 8. Only Jan 7 and Mar 8 drew 50 g each from the saved 820 g batch. Jan 6, Mar 9 and a raw cabbage request drew none. The phone showed Started, [dates and safety note](screens/ferment-dates.png) and disabled freezer. |
| Independent units and drafts | PASS. 1.25 cups dry took 225 g, and 16 oz made 453.592 g. Four ounces took about 113.4 g, and two cups made 380 g. A measured 225 g per cup overrode the cooked estimate only. The unsupported cup choice [kept the draft](screens/missing-weight.png). The form rejected a zero yield and a 527-cup farro yield above 100,000 g. The 100,000 g upper bound passed. |
| Checking, saving and replay | PASS. [Checking](verifier-checking.png) offered no inputs. Failed checks required Load again. Cancel left stock unchanged. [Saving](verifier-adding.png) showed one progress note. After the committed POST response was [deliberately lost](screens/lost-response.png), Try again recovered one output and one set of deductions. Two concurrent saves with the same UUID also committed once and undid exactly. |
| Unknowns and loading failures | PASS. Missing weights and absent or unusable ratios retain the original unit and offer Edit. A failed refresh [kept the last row](screens/shopping-retry.png) with Load again. |
| Earlier Phase 9 and §5 checks | PASS for this phase. The complete earlier prep suites passed. `npm run e2e:journey` passed 1/1 in 22.4 s. Playwright with `tests/verifier/final-journey.config.ts` passed 5/5 in 19.3 s, and `tests/verifier/final-v1-journey.config.ts` passed 1/1 in 19.9 s for all 13 previous steps. Step 14 is reserved for the separate final acceptance run after this verdict. |

## Fresh-clone checks and §3

| Check | Result |
| --- | --- |
| Install and static checks | PASS. `npm ci --offline --no-audit --no-fund` installed 475 packages. `npm run typecheck`, `npm run lint` and `git diff --check` passed. |
| Units and integrations | PASS. The unchanged ten independent regressions and twelve builder cases passed together in 1.44 s. `npm test -- --maxWorkers=4` passed 2,501 before the additional matrix and 2,502 with it (45.89 s). The one conditional skip requires an external Phase 9 database for the Phase 10 upgrade test. |
| Browser and sizing | PASS. `E2E_PORT=3113 npm run e2e` passed all 172 in 7.8 min. `VERIFY_SHOTS=1 E2E_PORT=3113 npx playwright test -c tests/verifier/phase12e-phone.config.ts` passed in 4.9 s. The four regenerated screenshots were unchanged. No horizontal scrolling or targets below 44 px were found in the checked 375×812 states. |
| Hard rules | PASS. The existing hidden allergen, renamed prep, changed household, swap, breakfast and linked-lunch checks passed. |
| Client secrets | PASS. Zero matches among 57 files in `.next/static` for the tested API, database, blob, password and session key names, the mock password or the test session secret. |
| AI response validation | PASS. Adapter and library planning tests covered schema rejection, one retry and a clear error on a second invalid answer. |
| No full recipe instructions | PASS. The import and storage rejection suites passed. The fixes change arithmetic and display only. |
| External calls | PASS. Mock counters showed no AI calls for batch planning and zero calls across all adapters for making, replaying, undoing, reading plans and repeated checkoff after setup. |

The icon, photo logging and device checks remain recorded in USER_TODO.md. No further phase 12e fixes are required.
