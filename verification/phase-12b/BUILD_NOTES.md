# Phase 12b: every screen and state

Built on the 12a look (shell, table scene, shared controls). Behaviour is unchanged apart from the small changes the handoff asks for, listed below. 12c (portion size), 12d (swap list) and 12e (Made-it units, dry weight) are not started; their screens keep today's behaviour in the new look.

## What was built

Every screen was restyled to its proofs in `Proof-index.md` order, using the handoff's wording where the app has the same fact and the app's own message where it has more detail.

- **Access and setup**: Login form (`LoginForm.tsx`): a wrong password returns focus to Password; "Too many tries" keeps the retry window wording; a missing `APP_PASSWORD` says "Login isn't set up yet" and shows no form; a network failure says the app can't check the password (the handoff's "Login unavailable") and also refocuses Password; a recipe waiting to be saved still finishes in the same tab after login. Setup wizard: step header with painting, flat person rows, Back/Next in the action bar, Rules chips and notices.
- **Today and meal actions**: date heading, Today / This Week tabs, previous/next-day arrows; meal rows with painting, slot label, facts; an open meal shows servings or leftovers, ingredients, per-serving nutrition, Not counted, Too low for, the source link, the USDA information button (a sheet), the AI label and the actions. A meal that needs a pick shows only its reason and Find a meal.
- **Extras**, **This Week** (week navigation, notes, warnings, My breakfasts, typed breakfasts review, preps, week extras, Re-plan unlocked at the bottom with a note that locked meals stay), **Plan my week** (Anything new?, preps as check rows, planning strip with elapsed time, failure and retry), **Shopping List** (section headings in their colours by name, rules, quantity right-aligned; a ticked row has a check mark and a struck-through name), **Pantry** (past, today and soon in words; prepared food shows what it was made from and when it is ready), **Prep**, **Library**, **File import**, **Save button setup**, **Saving a recipe**, **Foods** ("This is right" gives "Checked by you", "Nothing fits" gives "No match · left out of macros"), **Notes** (the person switch is separate from the date; Eaten, Totals, Last 7 days and micronutrients follow the chosen person; each entry says whether its numbers are USDA, a product label or an AI estimate, and an AI-only estimate never gets the USDA information button), **Profile**, navigation and shared states.
- **Page errors**: Page not found links back to the week. Something went wrong offers Try again, which now reloads the page (the framework never passed the old `retry` prop, so the button would have done nothing).
- **Number entry** (guide "Validation"): `src/lib/number-input.ts` (`readNumber`, unit-tested in `tests/unit/number-input.test.ts`) trims, accepts a decimal point or one decimal comma, and refuses mixed separators, negatives, words, empty and out-of-range values with a message. It is used for pantry amounts and weights (by hand, edit, review), the amount taken in Cook and Made-it panels, the yield, prep template numbers, batch size, breakfast review, card editor, daily targets and the barcode amount. The message sits under its field, is announced (`role="alert"`, `aria-invalid`), focus moves to the first invalid field, and what was typed stays when a save fails.
- **Saving strip** (12a) shows the elapsed time after 8 s and locks repeat taps; tested again for the pantry in `tests/e2e/phase12b.spec.ts`.

## Deviations from the plan or the proofs

- **Inline panels, not sheets** for Cook, Who ate, Who's eating, rating, Add an extra and Choose a breakfast. The verifier's tests look for these controls inside the meal's list item, so they stay inline there. The proofs use sheets for some of them.
- **This Week keeps every day's meal card** (`/`). The proofs show a compact collapsed week; many existing and verifier tests read all days' cards on that page. Today shows the selected day with the same cards.
- **Who's eating** is now behind a tool row link inside the open meal (the guests counter and the person chips are in it).
- **Recipe notes (Food-notes proof) and Add food as a sheet**: the app shows nutrition and sources inline in the open meal, and Add food is a section of the Pantry page, so those two sheets do not exist. The inline states are in `mealNutrition.png`, `addFood.png`.
- Staple "In/Low/Out", chips and secondary buttons are styled as the proofs' text links; a global rule flattens old bordered cards to hairline rows. Fidelity is closest on the phone width; the tablet layout comes from 12a.
- Proof screens are matched by state, not pixel for pixel. The screens are in this folder at 390 by 844.

## Proofs the app cannot reach, and why

- **Photo logging in Notes** (`notePhoto`, `photoReading`, `photoReview`, `photoFail`): a new design, out of scope for 12b (USER_TODO phase 12).
- **12c, 12d, 12e behaviours**: all Portions and Swap proofs, `Cups`, `ounces`, `yieldCup`, `yieldOz` (the make panel takes grams only until 12e), and the Shopping List dry-weight set (`calc`, `covered`, `batchMath`, `noRatio`, `dryLoading`, `dryFailed`).
- `Extras.png` and `extras.png` differ only by case in the proof index; on this disk they are one file, which holds the Add an extra panel.
- `opening` ("Opening…"): shown only for the slim cards of a library of several hundred, so it is not reached with a small library.
- `fermentReady`: needs a ferment whose ready date has passed; the app has no way to move the date and the shot cannot wait weeks.
- `paused`: the import is read faster than the Stop reading button can be pressed with the mock; `reading` and `importDone` are captured.
- `camera`: headless Chromium has no camera; `noCamera` is captured.
- `breakfastAllergy`: needs a hard rule and a breakfast that breaks it; the Not safe for line is in the code (`Why`, My breakfasts) and covered by the existing breakfast tests, but there is no shot.
- `prepSummary`, `substitute`: the section or select did not appear in the seeded state (preps shown on This Week only while a meal uses them; the substitute select needs other pantry items). Prep's `batchSub` shows the same select.
- `Check-these`, `Meal-options`: the Library's Check this one note is captured as part of the card (`checkCard` when a card is flagged); the plan-review "Check these" and "Meal options" lists are not separate screens in the app.
- `specs`: the design guide page, not an app screen.

## What is mocked

Nothing new. Shots use `MOCK_EXTERNAL=1`. Failure and slow states come from route interception in `tests/shots/phase12b.shots.ts` (a failed save, a slow plan, a dropped connection, an empty list) and from a second server started with no `APP_PASSWORD` for "Login not set up". No new external calls were added.

## Tests

- New: `tests/e2e/phase12b.spec.ts` (wrong password focus, Too many tries from 11 attempts, Login unavailable, Login not set up, decimal comma and refusals under the field, slow save strip and locked second tap, Page not found, Try again reload, person switch independent of the date) and `tests/unit/number-input.test.ts`.
- Shots: `playwright.shots.config.ts` runs `tests/shots/phase12b.shots.ts` against a production build (`SHOTS_DIR=verification/phase-12b E2E_PORT=3112 npx playwright test --config playwright.shots.config.ts --timeout 90000`).
- Changed my own tests for the new structure (no verifier test was edited): `week.spec.ts` and `tests/journey/final.journey.ts` open Who's eating before counting guests or switching a person; `week-cooking.spec.ts` expects "as a number" in the new refusal message; `pantry.spec.ts` expects the Name error under the field (focused) instead of a Dismiss button.
- Verifier tests: all pass. Two needed app changes rather than test changes: the pantry list keeps the item name as the row's first `span`, and the new-person field keeps the name "Add a person".
- Known, unrelated: `tests/verifier/phase8-final.journey.ts` expects 14 meals and is not part of `npm run e2e` or `e2e:journey`.

## USER_TODO

No additions: the phase 12 items already cover the icon, photo logging and trying both layouts.
