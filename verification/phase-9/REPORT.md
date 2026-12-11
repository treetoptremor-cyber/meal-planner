VERDICT: FAIL

# Phase 9 (batch prep) verification

*Saved by the main session from the verifier's returned text, because the verifier's Write tool refused to create a report file.*

Commits checked: f7da3e8 and 0594e49. The verifier added `tests/verifier/phase9-prep.test.ts` (20 tests), `tests/verifier/phase9-prep.spec.ts`, and step 11 in `tests/verifier/final-acceptance.journey.ts` (screenshot folder can be set with `JOURNEY_SHOTS`), committed as 8a7555b. No app code was edited.

## Fresh clone and gates
A clone of 0594e49 in a temp folder, `npm ci`, every key unset, `MOCK_EXTERNAL=1`.

| Command | Result |
|---|---|
| `npm ci` | exit 0 |
| `npm run typecheck` | exit 0 ("Types generated successfully") |
| `npm run lint` | exit 0 |
| `npm test` | exit 0, "Tests 1881 passed (1881)" |
| `npm run e2e` | exit 0, "82 passed" |

With the new verifier tests added, in the repo:
- `npm test`: "Test Files 1 failed | 36 passed (37) / Tests 3 failed | 1898 passed (1901)". All 3 failures are fix 1.
- `npm run e2e`: "83 passed (51.5s)".
- `npm run e2e:journey`: "1 passed".
- Verifier journey config with step 11: "1 passed".

## Done when
| Item | PASS/FAIL | Evidence |
|---|---|---|
| Rice to farro, chickpeas to black beans | PASS | Builder unit and e2e tests pass. Journey step 11 switches White rice to farro; the pantry then shows "Cooked farro 15.2 oz, Use by Jun 12, 2027" (`journey-verifier/11a-swap-grain.png`, `11d-pantry.png`). Switching rice to farro and back gives identical inputs, yield, time and keeping days. |
| Typed-in input (freekeh) can be saved, planned and made | PASS | The builder's freekeh unit test and e2e test pass in the fresh clone. |
| Planned batch lists exactly the missing inputs; removing it takes them off | PASS | Builder unit test passes. Verifier test: 100 g of farro in the pantry against 180 g needed lists 0.45 cup (about 80 g); at 2 batches it lists about 260 g. |
| Making leaves exact amounts; undo restores exactly | PASS | 2 lb of quinoa at 2.5 batches is reduced by exactly 425 g and stays in lb; after undo the pantry snapshot is identical to before. |
| Enough cooked rice: not listed. Too little: only the dry shortfall | **FAIL** | When "Made it" is given the weight the batch actually came to, the table's ratio is still used. 185 g dry rice that came to 480 g cooked, against a meal needing 185 g dry, gives `expected { 'white rice': [ 25, 'g' ] } to not have property "white rice"`. Fix 1. |
| Sesame rule: no planned meal, alternate or swap uses a tahini dressing, renamed included | PASS | Hostile-AI test passes (details under "Build bullets"). Swaps return a safe idea or the clear error "No safe new idea came back. Try again." |
| 0 OpenAI calls; repeats make 0 new external calls | PASS | 8 kinds planned, scaled and made with 0 AI calls. On the repeat, the five adapter counters add up to 0. |
| Every screen at 375×812; §5 still passes | PASS | `verifier-p9-01..09-*.png`: no horizontal overflow and no tap target under 44 px. The §5 journey passes with step 11. |
| Chosen preps used before use-by within 1 AI call (2 with retry); an unsafe prep is named and unused | PASS | Plan generation makes 2 or fewer AI calls. The tahini dressing has `meals: []` and a problem naming Sam; quinoa is used. The week view says "No meal can safely use it: it isn't safe for Sesa." (`verifier-p9-09-week.png`). |
| Beans or rice between stovetop and pressure cooker update water and time | PASS | In the browser, black beans switched to pressure cooker change water and time, and both return exactly when switched back (`verifier-p9-03-beans-pressure.png`). |
| Protein, roasted mix, pickle and ferment planned and made; ferment waits until ready | PASS | Builder tests pass. The use-by and budget tests also make each kind. |

## Build bullets and the "Added from the user's answers" block
| Item | PASS/FAIL | Evidence |
|---|---|---|
| Starter templates; copy, edit, delete; from scratch; guesses marked | PASS | `verifier-p9-05-made-it.png` lists every starter. Tests build sauce and dressing templates from scratch. |
| Batch size scaling, and the amount this week's meals need | PASS | Quinoa at ×2.5 and farro at ×2 pass; the builder's "offers the amount" test passes. |
| Made it: preview, fridge or freezer, use-by, what it was made from, undo | PASS except fix 1 | `11d-pantry.png` shows "Made from farro, water, salt". The weight entered on Made it is ignored for the ratio. |
| Planner and shopping use prepped food at the right ratio; cooking deducts it | **FAIL** | With a weighed yield of 480 g, the cooking preview takes `{ "cooked white rice": 480, "white rice": 25 }`. It should take only the 480 g batch. With the table's own yield, dry + cooked/3 equals the need, and cook then undo restores the pantry exactly. |
| Hard rules follow the contents | PASS | Hostile AI where every option and alternate hides an allergen (renamed tahini dressing, Worcestershire "secret sauce", rice with ghee, stock with fish sauce, pesto, ghee, fish sauce, Worcestershire): none reaches the week, swaps, re-plan or stored alternates, while a safe control meal does get planned. A dinner Sam doesn't eat but whose leftover lunch he does is hidden. A planned meal is hidden once its template is edited to add tahini. A "chicken broth" meal is hidden as soon as a stock with shrimp shells is planned, stays hidden once made, and cooking it is refused. Rice cooked in a fish-sauce stock is still caught after the stock is deleted from the pantry. A planned batch whose template was deleted is still caught. The Prep screen warns ("Breaks Sesa's Sesame rule (tahini)"). |
| Nutrition: grains and legumes count as dry | **FAIL** | 480 g cooked from 185 g dry counts as 160 g dry: `expected 584 to be close to 675` (fixture: 365 kcal per 100 g dry). Fix 1. |
| No instructions stored | PASS | Step text is refused in the note and in input names; the unchanged template, as a control, is accepted. |
| Keeping times and kidney bean warning | PASS | Use-by dates from the make day: rice +3, frozen brown rice +90, chicken stock +3, chicken thighs +3, eggs +7, tahini dressing +4, sauerkraut +21+60. Pickles, sauerkraut, eggs and vinaigrette refuse the freezer. More than 14 fridge days for cooked food, or 30 for pickles, is refused. Switching to kidney beans shows the warning. |
| Plan around my preps; cooking methods; new kinds; safety notes | PASS | Builder `prep-plan` tests (16) pass. Sauerkraut at ×0.25, ×0.75, ×3.3 and ×7 keeps salt at 2% or more with no warning; 3 lb of cabbage with the salt unchanged shows the 2% warning. |

## Global invariants
| # | PASS/FAIL | Evidence |
|---|---|---|
| 1 Gates pass offline with no keys | PASS | Fresh-clone table above. |
| 2 No unsafe meal reaches the UI | PASS | 7 adversarial unit tests plus the browser week view. |
| 3 No secret in the browser | PASS | Built with dummy values in every key variable. `grep -rlE 'VERIFSENTINEL\|e2e-test' .next/static` found 0 files, and a grep for the key names found nothing. |
| 4 AI responses validated; clear error state | PASS | Hostile responses are rejected; a swap with no safe idea shows a clear error and doesn't crash. |
| 5 375×812 layout | PASS | Checked inside the tests; screenshots listed above. |
| 6 No instructions stored | PASS | See the Build bullets table. |
| 7 Call budgets; repeats make 0 calls | PASS | Prep 0 AI calls, repeats 0 calls, plan generation 2 or fewer, each swap 1 or fewer. |

## Auth
Without a session, 255 requests: every page and every `route.ts`, each with GET, POST, PATCH, PUT and DELETE. Only `/login` and `POST /api/auth/login` (400) are reachable. Every `/api/prep/**` route and `/api/plan/preps` returns 401 for every method, and `/prep` redirects (307) to `/login`.

## Upgrading a database from before migration 0011
| Check | PASS/FAIL | Evidence |
|---|---|---|
| A local database made by the old code, then opened by 0594e49 | PASS | With the pre-phase-9 code (f0ddfc4, migrations up to 0010): a local PGlite database with 2 people, a sesame rule, a pantry, a planned week and a cooked dinner. Opened with the new code: "migrations applied: [{"n":13}]"; "NEW plan loads; mon dinner status cooked"; undoing the old cook brought white rice from 680 g back to 1000 g, and cooking again worked; "templates: 24 White rice/stovetop…"; making rice gave cooked white rice 555 g with white rice at 495 g, and undo brought white rice back to 680 g. |
| 0011 to 0012 | PASS | The builder's `prep-upgrade.test.ts` passes. |

## Food-safety sources
Pages the verifier fetched, each matching what the app uses:
- **FDA, Safe Food Handling:** poultry 165°F, ground meat 160°F, whole cuts 145°F with a 3-minute rest, fish 145°F, egg dishes 160°F, leftovers 165°F.
- **FDA, Egg Safety:** use hard-cooked eggs within 1 week.
- **FDA, Natural Toxins in Food:** soak at least 5 hours, then boil in fresh water at least 30 minutes. The page talks about beans with PHA, not kidney beans by name.
- **CDC, Botulism Prevention:** throw out homemade garlic or herb oils after 4 days.
- **NCHFP, Sauerkraut:** 3 tbsp salt per 5 lb of cabbage; 70 to 75°F for 3 to 4 weeks; "several months" in the fridge (the app uses 60 days).
- **Colorado State Extension:** salt at 2 to 2.5% of the cabbage's weight.

**Not confirmed:**
- USDA FSIS "Leftovers and Food Safety" and FoodSafety.gov "Cold Food Storage Chart" both returned HTTP 403, and no workaround was tried. These are the sources for the grain, legume, roasted-vegetable, protein and stock keeping times and the 90-day freezer figure.
- The University of Wisconsin pickle PDF (2 weeks) downloaded but couldn't be read.

**No source at all, as the build notes say:** water and vinegar ratios, yields, weights per cup, cooking times, and the keeping times for the tahini and yogurt dressings.

## Fix list for the builder
1. **The weight entered on "Made it" doesn't set the cooked-to-dry ratio, so that batch's shopping list, cooking deductions and nutrition are wrong.**
   - **What's wrong:** `makeBatch` in `src/lib/prep/store.ts` stores `madeFrom.ratio = ratioOf(recipe)`, which is the table's yield divided by the dry weight. It does this even when `made.yieldGrams` gives the real weight.
   - **Reproduce:** `npx vitest run tests/verifier/phase9-prep.test.ts -t "weighed"`. White rice: 185 g dry made into 480 g, and a meal needing 185 g dry in total.
     - The shopping list gets `white rice: [25, "g"]`.
     - The cooking preview takes `{ "cooked white rice": 480, "white rice": 25 }`.
     - 480 g of cooked white rice counts 584 kcal instead of 675.
   - **Passing looks like:**
     - With a weighed yield, the ratio is that weight divided by the dry or raw weight actually used, and that includes an edited take for the main input.
     - The 3 "weighed" tests pass, and the existing suite still passes.
     - The builder's "too little cooked" test has to make "too little" by using some of the batch up, not by entering a smaller weight.
