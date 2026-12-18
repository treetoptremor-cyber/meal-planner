VERDICT: FAIL

# Phase 12b verification: Every screen and state

Verified commit `2342f87` on branch `phase-12-dejeuner`. Fresh clone: `git clone --branch phase-12-dejeuner /Volumes/Dev/meal-planner <scratch>/clone12b`, `npm ci`, and every key unset (`AI_API_KEY`, `FDC_API_KEY`, `YOUTUBE_API_KEY`, `BLOB_READ_WRITE_TOKEN`, `DATABASE_URL`, `APP_PASSWORD`, `SESSION_SECRET`), with `MOCK_EXTERNAL=1`. The clone ran on `E2E_PORT=3113` and the worktree on `E2E_PORT=3112`.

How the screenshots were judged: each of the builder's 201 screenshots was put beside its proof (`tests/verifier/phase12b-compare.mjs`) and checked by eye, all 201, state by state. Differences in sample data (recipe names, amounts, dates) were ignored. Missing or different controls, layout, structure, notices and wrong states were counted. Appendix A lists what was found for each proof.

## Results

| Item | PASS/FAIL | Evidence |
|---|---|---|
| Fresh clone: `npm ci`, `typecheck`, `lint` | PASS | `NPMCI_EXIT=0`, `TYPECHECK_EXIT=0`, `LINT_EXIT=0` |
| Fresh clone: `npm test` (unit) | PASS | `Test Files  57 passed \| 1 skipped (58)`, `Tests  2443 passed \| 1 skipped (2444)` |
| Fresh clone: `npm run e2e` | PASS | `156 passed (7.5m)`, `E2E_EXIT=0` |
| Fresh clone: `npm run e2e:journey` | PASS | `✓ 1 tests/journey/final.journey.ts:98:1 › the whole week, from an empty app (11.8s)`, `1 passed`, `JOURNEY_EXIT=0` |
| §5 (verifier journeys, fresh clone) | FAIL | `final-v1-journey.config.ts`: `✘ … §5 final acceptance journey, all 13 steps … (7.0m)`, `Error: locator.click: Test timeout of 420000ms exceeded`, `waiting for getByRole('listitem', { name: 'Saturday dinner' }).getByRole('button', { name: 'Alex' })`. `final-journey.config.ts`: `1 failed, 4 passed`, same line. `phase12a-empty.config.ts`: `1 passed`. See "§5" and fix 13 |
| BUILD_NOTES "Verifier tests: all pass" | FAIL | False: the two verifier §5 journeys above fail, and BUILD_NOTES doesn't list them as out of date |
| Every selector entry the app has has a screenshot named after its proof | FAIL | 8 reachable entries have no screenshot (fix 1). 16 groups of screenshots are byte-identical copies of each other (`md5 -r verification/phase-12b/*.png`), and about 40 show a different state from their proof (fix 2) |
| Builder's "can't reach" list | FAIL | Reachable: `prepSummary` (the builder's own `notLoaded.png` shows "This week's preps"), `breakfastAllergy`, `substitute` (the "Used something else?" select is in `cooking.png`), `fermentReady` (Pantry works out "ready" from the browser's day, `Pantry.tsx:106` `localToday()`, so `page.clock` reaches it), `paused` (slow the read requests with route interception), `opening` (`Library.tsx:208`, slim cards plus a delayed card request), `camera` (Chromium's fake camera, `--use-fake-device-for-media-stream`), `Check-these` (`Library.tsx:77`, a card on the Check these list). Out of scope and accepted: photo logging, 12c–12e proofs, `specs` (the guide page) |
| Deviation: Cook, Who ate, Who's eating, rating, Add an extra and Choose a breakfast inline, not sheets | FAIL | The plan allows a difference from a proof only where the guide disagrees with it, or the plan disagrees with the guide. Neither applies. "Tests look inside the list item" isn't a reason the plan allows. For verifier tests it says the builder lists them in BUILD_NOTES and the verifier updates them |
| Deviation: `/` keeps every day's meal cards, not the compact week | FAIL | As above. Proofs `week.png` and `Week-expanded.png` show seven collapsed day rows, and the app shows 21 full cards |
| Deviation: no Recipe notes sheet and no Add food sheet | FAIL | Proofs `Food-notes.png` and `addFood.png` are selector entries for things the app has (nutrition notes, Add food). Showing them inline is a difference the plan doesn't allow |
| Other differences from the proofs that BUILD_NOTES doesn't explain | FAIL | Sheets nobody mentioned (Made it / Started it, the extra's detail, What did you use?, Add another prep, Something new, Give it its own meal, Meal options, Check these). Record views and their bottom bars missing throughout. Failure notices in ochre. Raw "Nutrient 1008" labels. See fixes 3–6 and 10–12 and Appendix A |
| Forms follow "Validation": decimal comma, refusals under the field and announced, focus on the first invalid field | FAIL | `tests/verifier/phase12b-states.spec.ts` "daily targets…": after `Calories (kcal)` = `1,2.5` and Save, the field has no `aria-invalid` ("Expected: "true" Received: """). The message goes to the saving strip (`Profile.tsx:34` `store.setFailure({ message: patch.error })`). The same happens in the prep template editor (`Editor.tsx:211,237`), batch size (`Prep.tsx:94,210`), breakfast review (`Breakfasts.tsx:101`), barcode amount (`Scanner.tsx:101`) and setup step 4 (`Wizard.tsx:131`). The pantry forms pass (builder's spec, and the verifier's "Add food by hand") |
| A failed save keeps what was typed | PASS (pantry) | Verifier "Add food by hand: a failed save keeps what was typed…" ✓: after a 500, Name `Verifier comma beans` and Amount `1,5` stay |
| A visible label above every field (guide "Touch and keyboard") | FAIL | Verifier "the card editor and the rule editor…": the card editor fields `Ingredient 1 name/amount/unit/grams` and `Ingredient 2 …` have only an `aria-label`. On Profile, `Name of Verifier Twelveb` and `Kind of rule` have none either. Code: `CardEditor.tsx:215–244`, `prep/Editor.tsx:360–401`, `Breakfasts.tsx:115–159`, `PersonBasics.tsx:32`, `Rules.tsx:128` |
| Saving strip: time so far after 8 s, a second tap does nothing | PASS | Builder's `tests/e2e/phase12b.spec.ts` "a slow save shows how long it has been…" ✓ in the fresh-clone e2e run (`sent === 1`, "Still working (N s)") |
| Saving strip: Try again repeats the same request | PASS | Verifier ✓: two POST bodies, `bodies[1] === bodies[0]`, and the item was added exactly once (`qty` `[1.5]`) |
| Saving strip: Dismiss keeps the last saved values | PASS | Verifier "a failed save, then Dismiss…" ✓: In stays pressed, and the server still says `status: "in"` |
| A first read that fails offers Load again | FAIL | `notLoaded.png`: "My breakfasts didn't load." has no Load again button. `Breakfasts.tsx:403` and `PrepPicker.tsx:210` show text only. Proof `notLoaded.png` has a Load again button |
| Login: a wrong password puts focus in Password | PASS | Builder spec ✓, and the verifier's login loop ✓ |
| Login: "Too many tries" | PASS | Verifier "repeated wrong passwords in the form show Too many tries, with focus in Password" ✓ (through the form, 11 tries) |
| Login: "Login not set up" vs "Login unavailable" | PASS | Builder spec ✓ (a second server with no `APP_PASSWORD` shows "Login isn't set up yet" and no form; an aborted request shows "can't check your password right now"). `loginSetup.png` and `loginOffline.png` match their proofs |
| A save waiting on login finishes in the same tab | PASS | Builder spec ✓ (`/login?next=/save`, then `toHaveURL(/\/save$/)`) |
| No new external calls (§2a unchanged) | PASS | `git diff --stat 95b665f..HEAD -- src/lib src/app/api`: `src/lib/number-input.ts \| 37 +` only. No adapter, cache or route changed. `phase0-cache-budgets.test.ts` and the other budget tests pass in the 2443 unit tests |
| Invariant 2: hard rules | PASS | No planner or rule code changed since 12a passed (diff above). The adversarial verifier tests (phases 5, 9, 10, 11) pass in the unit and e2e runs |
| Invariant 3: no secret in the client build | PASS | Fresh clone after the e2e build: `grep -rlE 'AI_API_KEY\|FDC_API_KEY\|YOUTUBE_API_KEY\|SESSION_SECRET\|APP_PASSWORD\|BLOB_READ_WRITE_TOKEN\|DATABASE_URL\|e2e-test-password\|e2e-test-session-secret' .next/static` → `matches: 0` |
| Auth: every page and API route without a session | PASS | `phase0-auth.spec.ts` ✓ "every API route and method is blocked without a session" and "pages are redirected to login…". `phase8-security.test.ts` lists `src/app/api/**/route.ts` itself (unit ✓). 12b added no route |
| Invariant 5: 375×812, no sideways scroll, 44 px targets | PASS | `phase12a-look.spec.ts` sweep ✓ in e2e, and `phase11-screens.spec.ts` ✓ ("overflow 0px, small targets 0") |
| Invariant 6: no full instructions stored | PASS | No schema or storage change since 12a |
| Regressions (earlier phases) | PASS | The full fresh-clone suite above |

## §5

Fresh clone, every key unset. `tests/journey/final.journey.ts` (the builder's): PASS, as above. Verifier journeys:
- `final-v1-journey.config.ts` (steps 1–13): **FAIL**. Step 5 times out: Alex's chip is now behind the new "Who's eating" link in the open meal, and BUILD_NOTES doesn't list this test as out of date.
- `final-journey.config.ts` (steps 1–11): **FAIL**, `1 failed | 4 passed`, at the same step and line.
- `phase12a-empty.config.ts`: PASS (`1 passed (10.7s)`).

As a diagnostic only (scratch clone, not committed), I added one line before the Alex tap in both journeys: `await saturday.getByRole("button", { name: "Who's eating" }).click();`. Then `final-v1` gave `✓ … all 13 steps … (11.0s)`, `1 passed`, and `final-journey` gave `5 passed (15.0s)`. So the app's §5 behaviour works. The failure is the unlisted break of a verifier test, which the plan doesn't allow ("existing tests pass apart from text changes listed").

Step 14 needs 12c–12e and isn't expected yet.

## Fix list

1. **Screenshots missing for entries the app can reach.** Missing: `prepSummary.png`, `breakfastAllergy.png`, `substitute.png`, `fermentReady.png`, `paused.png`, `opening.png`, `camera.png` and `Check-these.png`. To reproduce, run `ls verification/phase-12b/{prepSummary,breakfastAllergy,substitute,fermentReady,paused,opening,camera,Check-these}.png`, which reports "No such file". How to reach each one:
   - prepSummary: plan a batch, then show This week's preps on This Week. It already appears in `notLoaded.png`.
   - breakfastAllergy: give a person a peanut allergy and put a peanut breakfast in My breakfasts.
   - substitute: in Cook, choose an item in "Used something else?" so its amount field shows.
   - fermentReady: Started it, then `page.clock.setFixedTime` past the ready day before opening Pantry.
   - paused: delay the read requests with `page.route` and tap Stop reading.
   - opening: delay the full-card request for a slim card.
   - camera: launch Chromium with `--use-fake-device-for-media-stream --use-fake-ui-for-media-stream` and grant `camera`.
   - Check-these: a card whose keywords and the AI's answer disagree.

   Passing looks like this: each file exists at 390×844 and shows the state in its proof.
2. **Screenshots that copy another screenshot or show the wrong state.** To reproduce, run `md5 -r verification/phase-12b/*.png`. These groups are byte-identical:
   - `aisles0 = aisles1 = aisles2 = restock`
   - `addPrepSheet = plan = prepChoice`
   - `beforeBreakfast = weekNotes`
   - `dates = madeFrom`
   - `checkCard = libraryPage`
   - `aiMeal = ideaMeal`
   - `Review-updated = review`
   - `batchSaved = madeBatch`
   - `foodResult = foodSearch`
   - `notesEmpty = notesNext`
   - `perServing = recipe`
   - `exampleFoods = foods`
   - `notes = totals`
   - `android = saveKey`
   - `mealOpen = useLeftovers`
   - `emptyWeek = followingWeek`

   Also in the wrong state (Appendix A): `checkCard`, `extraCard`, `ideaMeal`, `importError` (shows "Sending the file: 0 of 6 lines", not the upload-interrupted error), `madeBatch`, `madeFrom`, `noMatch`, `notesEmpty`, `notesLoading` (shows "didn't load"), `nothing` (shows the "Nothing saved yet" copy), `ownMeal`, `planWaiting`, `prepChoice`, `addPrepSheet`, `profileSaved` (no "Saved."), `removeBatch` (no confirm), `restock`, `aisles0/1/2` (no Produce, Meat & seafood, Dairy & eggs, Frozen, Snacks & sweets or Drinks), `scanner` (camera-failed message), `template`, `templateEdit`, `totals`, `uploading` (finished results), `useLeftovers`, `weekNotes`, `yield`, `foodResult`, `foodSearch`, `followingWeek`, `mealNutrition` (no "Not counted"/"Too low for"), `shop` (no checked row) and `noCards` ("No cards match." not shown).

   Passing looks like this: no two screenshots are identical unless their proofs are, and each shows its proof's state.
3. **Sheets shown inline (builder's deviation, ruled not allowed).** Cook (Take from the pantry), Who ate, Who's eating, How was it?, Add an extra and Choose a breakfast should open as `Sheet`s from the meal row, as in proofs `cooking`, `whoAte`, `diners`, `rating*`, `Extras` and `chooseBreakfast`. The same goes for the sheets BUILD_NOTES doesn't mention:
   - Made it / Started it (`made`, `alreadyCooked`, `batch*`, `started*`, `startWorking`)
   - the extra's detail (`extraOpened`, `extraEaten`, `extraMade`, `extraRemove`, `extraTake`)
   - What did you use? (`batchSub`)
   - Add another prep, by kind (`addPrepSheet`, currently a `<select>`)
   - Something new (`ideaMeal`)
   - Give it its own meal (`ownMeal`)
   - Meal options (`Meal-options`)
   - Check these (`Check-these`)
   - Recipe notes (`Food-notes`)
   - Add food (`addFood`)

   To reproduce, open a meal on `/today` and tap Cooked. A panel opens inside the list item, with no `[role=dialog]`. Passing looks like this: each opens a `Sheet` that follows 12a's sheet rules. Where a verifier test looks inside the list item, list that test in BUILD_NOTES and the verifier updates it (plan, end of Phase 12).
4. **This Week and Review meals don't follow their proofs (builder's deviation, ruled not allowed).** `/` shows 21 full cards plus a Meals/Shopping list switch. Proofs `week` and `Week-expanded` show seven collapsed day rows (day, dinner, a note), with one day expanding to list its meals, the Today/This Week tabs and the painting. The review step (`review`, `Review-updated`) shows one day with ‹ › arrows, a "Check these" row, "+ Add an extra · For the week" and a Back | Save my week bar. The app shows every day in one long list. To reproduce, open `/`, or `/plan` after making a plan. Passing looks like this: both match their proofs, and the verifier tests that read every card are listed in BUILD_NOTES for the verifier to update.
5. **Record views and bottom bars missing.** The proofs open each sub-flow as its own view: an eyebrow, a title and a painting at the top, then a page-specific bar at the bottom. The app keeps them as sections of one long page. Pages affected:
   - Profile: index rows People, Add a person, Kitchen and units, Packed lunches, Save button, and person views `person`, `sam`, `hard`, `blocked`, `tastes`, `kitchen`, `packed`
   - Prep: index plus `template`, `planned`, `fermentPlan`, `madeBatch`, `newTemplate`, `templateEdit`, `yield`
   - Save button: index plus `ios`, `bookmark`, `desktop`, `android`, `script`, `copied`, `copyError`, `saveKey`, `keyConfirm`, `keyDone`, `keyFailed`
   - Library: `libraryPage` (painted list with statuses, bar Import a file | Add recipes by link), `libEmpty`, `filters` (All/Mains/Extras chips), `recipe`/`perServing` ("As the recipe lists them / For one serving" chips), `originalLines`, `editor`, `editIngredients`, `deleteCard`, `blankCard`, `unread`
   - Pantry: `pantry` (Staples · Use by · Edit item; Ready to use / Batch preps / On the shelf; bar + Add food | Shopping List), `editItem`, `editStaple`, `deleteItem`, `dates`, `madeFrom`, `emptyPantry`
   - Shopping List: bar This Week | View pantry, "N of M left to pick up", `emptyShop`, `batchShop` (on the Shopping List, not Plan my week)
   - Notes: painted Eaten list, Totals/Last 7 days/Micronutrients rows, full date with 44 px arrows (the app shows "Today" between tiny ‹ ›), bar Scan a barcode | Quick log, and views `breakdown`, `estimate`, `totals` (bars against targets), `barcodeAmount`, `barcodeGrams`, `barcodeMissing`, `scanner`, `scanned`, `quick`
   - Foods: `foods` list with Look up rows, `foodResult`, `match`, `nutrients`, `noMatch`, `emptyFoods` (Pantry button)
   - This Week: `beforeBreakfast`, `breakfastNone`, `breakfasts` (painted, with rotation days), `breakfastType`, `breakfastLibrary`, `breakfastReview`, `weekNotes`, `replan` (confirm view listing Locked/Unlocked days), `emptyWeek`/`followingWeek` (Fill your pantry, Shopping for batch prep rows)
   - Plan my week: `plan` ("Choose your batch preps", with In the pantry / Already planned check rows, + Add a batch prep, Prep details, bar Plan my meals | Cancel), `newFood`, `planWaiting`, `planning`
   - Save result and error pages: the "Déjeuner" wordmark under the painting, and no masthead on the error page

   To reproduce, run `HANDOFF=…/Final/Screens node tests/verifier/phase12b-compare.mjs` and look at any pair above. Passing looks like this: each matches its proof's structure, or the difference is a guide or plan conflict explained in BUILD_NOTES.
6. **Failures shown in ochre or as plain text.**
   - `copyError` ("Couldn't copy it for you…" is ochre plain text)
   - `noCamera` and `scanner` ("Couldn't start the camera…" is ochre plain text)
   - `keyFailed` (plain red text)
   - `barcodeMissing` (red text at the bottom, not the notice at the top)

   The guide says failures use madder with explicit words, in a notice. To reproduce: Save button setup → Copy, with the clipboard refused, or Notes → Scan a barcode with no camera. Passing looks like this: a `Notice tone="bad"` (madder edge) placed where the proof has it.
7. **Field checks that report in the saving strip, not under the field.** The affected forms:
   - daily targets on Profile and setup step 4 (`fields.tsx:52` → `Profile.tsx:34`, `Wizard.tsx:131`)
   - the prep template editor (`Editor.tsx:211,237`)
   - batch size (`Prep.tsx:94,210`)
   - breakfast review (`Breakfasts.tsx:101`)
   - barcode amount (`Scanner.tsx:101`, also one generic message for every kind of mistake)

   To reproduce, run `E2E_PORT=3112 npx playwright test tests/verifier/phase12b-states.spec.ts -g "daily targets"`. It fails with `"1,2.5" is marked invalid … Received: ""`. Passing looks like this: that test passes. The message is specific, under the field, `role="alert"` and tied by `aria-describedby`. The field has `aria-invalid`, focus goes to the first invalid field, and the same holds for each form listed.
8. **Fields with no visible label.**
   - Card editor ingredient rows (`CardEditor.tsx:215–244`)
   - Prep template inputs (`prep/Editor.tsx:360–401`)
   - Breakfast review rows (`Breakfasts.tsx:115–159`)
   - Person name fields (`PersonBasics.tsx:32`)
   - The rule-kind select ("Kind of rule")
   - "Add a food to …" (`Rules.tsx:128`)
   - The extras search field (proof `extras`: "Add to" and "Search" labels; the app has neither label nor the Add to choice)

   To reproduce, run `npx playwright test tests/verifier/phase12b-states.spec.ts -g "visible label"`, which lists `Ingredient 1 name`… and `Name of …`, `Kind of rule`. Passing looks like this: that test passes (a visible `<label>` or `aria-labelledby` text), and the proofs' labels (Name / Amount / Unit / Grams, Kind of rule, Add a food, Add to, Search) show.
9. **A failed first read with no Load again.** "My breakfasts didn't load." (`Breakfasts.tsx:403`) and "Your preps didn't load." (`PrepPicker.tsx:210`) are text only. To reproduce, intercept `**/api/breakfasts*` with a 500 and open `/`. Passing looks like this: `LoadFailed`'s Load again button shows, and it retries the read (proof `notLoaded`).
10. **Foods "All nutrients per 100 g" shows raw IDs.** It reads "Nutrient 1008 / 1003 / 1004 / 1005 / 1079" (`nutrients.png`, `Foods.tsx:114`). A stray "i" button also sits under the "Foods" title (`foods.png`, `exampleFoods.png`). To reproduce: `/foods` → open a match → All nutrients. Passing looks like this: named rows (Calories, Protein, Fat, Carbs, Fiber, …) as in proof `nutrients`, and the information button placed as in the proof.
11. **The meal row's open state is missing proof items.** The tool row has no "Look up nutrition" link and no "Add an extra" (`mealOpen`, `aiMeal`). The per-serving "i" isn't the circled information button. A meal needing a pick shows AI notices and extra tools, where the proof shows only the reason and Find a meal (`needsPick`). To reproduce, open a meal on `/today`. Passing looks like this: matches proofs `mealOpen`, `mealNutrition` and `needsPick`.
12. **Table scene thumbnails are faded** (`Table-scenes.png`), against the vivid paintings in the proof. To reproduce: menu → Table scene. Passing looks like this: the thumbnails show at full colour, as in the proof.

13. **Verifier §5 journeys break, and the break isn't listed.** `tests/verifier/final-v1-acceptance.journey.ts:343` and `tests/verifier/final-acceptance.journey.ts:242` time out waiting for the `Alex` button in "Saturday dinner". The chips moved behind the "Who's eating" link. To reproduce, run `MOCK_EXTERNAL=1 E2E_PORT=3113 npx playwright test --config tests/verifier/final-v1-journey.config.ts` in a fresh clone. Passing looks like this: either the chips show in the open meal again, or BUILD_NOTES lists both tests (file:line, and the one-line change: open "Who's eating" first) under out-of-date verifier tests, so the verifier can update them. Also correct the claim "Verifier tests: all pass".

## Appendix A: per-proof notes (proof vs app, from the side-by-side images)

Proofs that match apart from data: `login`, `loginSave`, `loginWrong`, `loginWait`, `loginOffline`, `loginSetup`, `missing`, `menu`, `Library`, `usdaNote`, `usdaLabel`, `locked`, `skippedMeal`, `setup3`, `setup4`, `saveAsk`, `savedRecipe`, `undone`, `already`, `cancelSave` and `noLines` (the last four lack the wordmark under the painting), `saving`, `saveFailed`, `startedError`, `micro`, `seven`, `today`, `importFile`, `noFood`, `reviewFood`, `foodHand`, `foodPhoto`, `leftovers`, `ateMeal`, `rating0–2` (inline), `weekExtras`, `previousWeek`.

Everything else is listed under fixes 2–12. The working notes for each pair are kept with the verifier's scratch output. Regenerate the pairs with `tests/verifier/phase12b-compare.mjs`.

## Tests added

- `tests/verifier/phase12b-states.spec.ts`: validation on daily targets, Add food by hand failed save with Try again, Dismiss, Too many tries through the form, and visible labels. Three pass and two fail, as reported above.
- `tests/verifier/phase12b-compare.mjs`: side-by-side proof/app pairs (not a test).
