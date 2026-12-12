# Phase 10: breakfast

## What was built
- **21 slots.** Every day has breakfast, lunch, dinner (`Slot` gained `breakfast`; `slotOrder`
  keeps the order). A breakfast is always `idea`, can't be switched to leftovers
  (`updateMeal` still refuses: "Only a lunch ..."), and dinner servings never count it.
- **Planning** (`src/lib/plan/breakfast.ts`, wired into `fill.ts`): user options (My breakfasts
  plus this week's breakfast preps) first. With 2 or more options safe for every open morning
  only those rotate. With fewer, it tops up to 3 from library cards tagged breakfast, and asks
  the AI for any still missing inside the same plan call (and the same one batched retry) as
  "pseudo slots" ("Any morning", each with 2 alternates). The rotation is date-ordered greedy:
  never the previous (or a fixed next) morning's breakfast while 2 safe options exist; locked
  breakfasts stay and the rotation works around them. A card tagged only breakfast never fills
  lunch or dinner. Breakfast rows are kept out of the protein/cuisine rule.
- **Swap / lock / re-plan / skip / cook / Who ate / diary** work on breakfast like other meals.
  A swap uses another option or a breakfast card, then the row's alternates, then the AI, so the
  first two swaps after an AI fill make no call.
- **My breakfasts** (`settings.myBreakfasts`, `src/lib/breakfast/*`, `/api/breakfasts`,
  `/api/breakfasts/parse`, `/api/breakfasts/save`, `components/plan/Breakfasts.tsx`): list kept
  week to week, editable from the week view and from the Plan my week step; search any library
  card or type breakfasts in. Typed text is read in **one** AI call (`breakfast-parse`, cached by
  the words, so a repeat is 0 calls), the user reviews/edits names, ingredients, amounts and
  grams, and only "Save breakfasts" creates manual library cards (tags and meal type breakfast,
  at least 1 ingredient, FoodData Central only for ingredients not matched before). Cancelling
  saves nothing. The same picker ("Choose a breakfast" on a morning) sets a single morning
  (`PATCH /api/plan/meals/:id { cardId }`).
- **Hard rules.** Options are checked per row for the people eating (prep contents included).
  A card that breaks someone's rule is never placed on their mornings; the My breakfasts list,
  plan warnings, the typed-breakfast review and the "Choose a breakfast" error all say who and
  why.
- **Batch-prep breakfasts.** Starter templates Baked oatmeal (6 portions) and Egg muffins (4);
  any template can be marked "Eat it for breakfast" with a number of servings. A batch fills
  that many mornings (more when scaled) on days before use-by; capacity is per portion
  (`WeekPrep.portionGrams`). Raw inputs are deducted once at Made it and shopped once; cooking
  a breakfast takes only that morning's portions of the prepped item, and undo puts them back.
  Breakfast preps are excluded from lunch/dinner goals.
- **Migration** `drizzle/0013_breakfast.sql`: `prep_recipes.breakfast`, `prep_recipes.portions`,
  `settings.my_breakfasts`; all additive with defaults. A 14-slot week still opens (shows a note)
  and Re-plan unlocked adds its breakfasts without touching locked, cooked, eaten or skipped
  meals. `PUT /api/settings` accepts and ignores `myBreakfasts` so clients that send settings back
  whole keep working.
- Prompt version of the plan prompt is now 4.

## Deviations
- Breakfast preps use the prep's pantry name as the dish's ingredient, so the existing cover,
  shopping, deduction and hard-rule machinery applies unchanged (source shows "From your prep").
- Deleting a library card also removes it from My breakfasts.
- Keeping times for the new templates (fridge 4 days, freezer 60 days) follow the USDA FSIS
  leftovers guidance (cooked leftovers 3 to 4 days in the fridge; reheat to 165°F) and the
  FoodSafety.gov cold storage chart, and the egg-dish note follows the USDA egg guidance (cook
  until 160°F / 71°C). **Unverified:** both official sites returned 403 to automated reading
  again (the same as phase 9), so these come from my knowledge of the published figures. Added to
  `USER_TODO.md` to check.

## Mocked
- OpenAI (plan options, `breakfast-parse`) and FoodData Central are mocks; real timings are not
  measured (USER_TODO: time a real 21-slot plan against 300 s).

## Tests
- New `tests/unit/breakfast.test.ts` (24 tests): 21 slots, no leftover breakfast, empty library
  1 call (2 with retry), My breakfasts alternate with no AI breakfast slots, 3 AI options rotate,
  library+preps cover with 0 calls, rotation never repeats (randomized), typed 1 call / repeat 0 /
  cancel saves nothing, rule-breaking typed or searched cards never placed with a reason, mock AI
  sneaking compound ingredients (peanut, sesame, dairy, vegetarian) through generate, 2 swaps and
  re-plan, a renamed prep, baked oatmeal batch (portions, once-only deduction, undo exact),
  cooking/diary, legacy 14-slot week.
- Changed my own earlier tests: `plan.test.ts`, `prep-plan.test.ts` (breakfast cards so the
  library "covers the week"; 14 became 21), `household.test.ts` (settings now include
  `myBreakfasts`), `prep.test.ts` (the starter loop skips the two kind "other" starters),
  `e2e/week.spec.ts`, `e2e/week-cooking.spec.ts` (dinner is `meals[2]`), journey (§5 steps 4, 5,
  7, 8, 10 with breakfasts).
- Screenshots at 375x812 in this folder (`week-2b-breakfast-review.png`, `week-2c-my-breakfasts.png`,
  `week-4b-breakfast.png`, `week-4c-choose-breakfast.png`, others).

## Verifier tests made out of date (not edited)
These fail only because a library of 7+ dinners no longer covers the 21 slots (Phase 10:
breakfasts need covering too, so the AI is asked for options), or because a test indexes the
day's meals by position:
- `tests/verifier/phase5-fix1.test.ts`: "end to end: a pork-free person and 8 'beef meatballs'
  cards ... no AI call"; "Done when (>=7 library dinners, 0 AI calls) still holds ..."
- `tests/verifier/phase5-planner.test.ts`: "8 safe library dinners with rules ... 0 AI calls";
  "library path: cards holding the 3 urgent foods ..."; "nothing already in the pantry ... is on
  the list"
- `tests/verifier/phase6-cooking.spec.ts` (Playwright): uses `days[3].meals[1]` as the dinner;
  it is now the lunch.
All need breakfast cards (or `meals[2]`) added.

## USER_TODO additions
Migration `0013`, time a real 21-slot plan, typed-breakfast placeholder note, new starter
figures and food-safety links, re-plan older weeks.

## Fix round 1 (after verifier REPORT, commit 4f1fc23)
Both changes are in `src/lib/plan/breakfast.ts`.

1. **Re-plan repeated a locked breakfast on the morning before it.** `rotate()` chose each
   morning greedily, so with 2 options and a locked morning later in the week it ran out of
   choices at the morning just before the lock. It now searches the placements of the open
   mornings (at most 7, a few options each, capped at 200k steps) and keeps the one with the
   fewest consecutive repeats, counting locked and cooked neighbors on both sides. The first
   path tried is the old preferred pick (prep first, mine, least used), so weeks with no
   conflict come out as before. Lock day 0 to 6 and "40 random" now pass.
2. **AI asked although My breakfasts plus a prep covered the week.** The count of "safe"
   options used the prep's date window, so a prep that ends Friday didn't count. Safety (hard
   rules, prep contents) now decides the count; the date window only limits which mornings the
   prep fills. One My breakfast plus a made baked-oatmeal batch gives 0 AI calls and 21 ready
   slots with oatmeal on several mornings.

**One verifier assertion I believe is wrong, left in place:** `phase10-breakfast.test.ts`
"one My breakfast plus a made baked-oatmeal batch ..." line 394 expects no consecutive repeats.
The result is `Baked oatmeal > Fruit bowl > Baked oatmeal > Fruit bowl > Baked oatmeal > Fruit
bowl > Fruit bowl`. The batch's use-by is Friday, so Saturday and Sunday can only be Fruit bowl;
the repeat can't be avoided without a third option, and that needs an AI call, which the same
test forbids (0 calls). The report's own fix text says "a repeat is allowed because only one
option is available" on the mornings after use-by. Everything else in that test passes (0 calls,
all ready, more than 1 prep morning). This is the only failing test in `npm test`.
