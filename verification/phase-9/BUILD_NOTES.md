# Phase 9: batch prep

Built twice: first the batch prep screen (commit f7da3e8), then the "Added from the user's
answers" block (planning around preps, cooking methods, four more kinds). This file covers both.

## Fix round 4: the "Already cooked" switch replaces name-guessing

The verifier's round 4 found four more wordings the name-and-unit guess got wrong, and the
user asked for the choice to be made by a switch instead of chased by wording (plan: Phase 9,
"Already cooked" switch bullet and its Done when item).

- **The switch.** On Made it, every pantry item taken for a grain, legume or protein batch's
  main ingredient (its own entries and stand-ins from "Used something else?") shows "Already
  cooked" and "Dry / raw" under its amount (`CookedSwitch` in `MakePanel.tsx`; `useTakes` takes an
  optional per-line renderer). The guess (`ready` in `MainTake.items`) only sets the starting
  position. What is chosen is what counts: `used.ts` (`isCooked`, `dryEach`, `takenOfMain`,
  `mainUsed`, `usualYield`) takes the flag from each take, falling back to the guess only when it
  is absent. Nothing re-guesses afterwards: the stored ratio is `weighed / dry weight used`, and
  pantry cover, shopping, cooking deductions and nutrition read that stored ratio and
  `madeFrom.inputs`, which come from the switch. Undo does not use the ratio; it puts back the
  recorded deductions, so it is exact either way (tested after flipping).
- **API.** `takes[].cooked` is an optional boolean in `makeBody` (`takeEntry` in
  `plan/validation.ts` builds the entry so Cook's body stays strict). Left out, the guess is
  used. A flag on an item that isn't taken as the main ingredient is refused with a clear
  message. `MainTake.items` now also carries `weightEach` (what one unit weighs) and `ratio` so
  the browser can recompute both ways; `gramsEach` stays as the value under the guess.
- **The four wordings** (`formOf` in `plan/foods.ts`, `canReplace` in `prep/recipe.ts`):
  "can of ..." and "(15 oz can)" are canned (a container word in the name); "dried", "dry",
  "uncooked" and "raw" stay dry whatever the unit, so a jar of dried beans is dry (unless the
  name also says cooked); "par-boiled" and "par boiled" are not cooked ("boiled" after "par" no
  longer matches); a name that is the main food plus only packaging or ready-to-eat wording
  ("microwave rice pouch") is a stand-in at the table's ratio. `dryName` also drops container
  wording. `tests/verifier/phase9-fix3.test.ts` is untouched and now passes (56 of 56).
- **Tests.** `tests/unit/prep-cooked-switch.test.ts` (13 tests): an item whose name fools the guess
  toward dry (cooked leftovers named "Mom's black beans") and one that fools it toward cooked
  (dry "microwave-safe lentils"), each flipped both ways, covering the preview, stored ratio and
  inputs, the weight the field starts from, shopping, cooking and its undo, nutrition, undoing the
  batch and making it again the other way, and the API body. E2E
  (`tests/e2e/prep.spec.ts`, "the Already cooked switch decides ...") flips both in the browser at
  375 px; screenshots `prep-18-switch-guessed-dry.png`, `prep-19-switch-flipped-cooked.png`,
  `prep-20-switch-flipped-dry.png` in this folder.
- **Deviation.** The suggested amount to take is still worked out from names (that is where the
  guess starts); the switch changes how the amount taken is counted, not what is suggested.
  Pantry items not taken on Made it (stock you typed yourself) are still converted by the
  guess in the shopping list; the plan puts the switch on Made it only.
- **Mocked / USER_TODO.** Nothing new is mocked and nothing was added to `USER_TODO.md`.

## Fix round 3: other inputs count as taken; ready-to-eat food is not dry weight

Both items of the round-3 report, plus the neighbouring paths. `tests/verifier/` is unchanged;
its `phase9-fix2.test.ts` (12) now all pass.

1. **Other inputs of a batch count as the amount taken** (`partsOf`, `inputsUsed` in
   `src/lib/prep/store.ts`; `partUsed`, `usualYield` in `used.ts`). For every kind (dressing,
   sauce, stock, roasted mix, pickle, ferment, and the non-main inputs of a grain, bean or
   protein), an input the pantry holds a tracked entry of is recorded in `madeFrom.inputs` at the
   grams taken, so the nutrition rule (inputs over the weight made) and the weight field follow
   what went in. The weight field starts from the recipe's yield less the yield share of what
   went in short (`MadePreview.parts`, each with the share of the yield it accounts for, found
   from the table's own yield rule, so water counts and a roasted mix shrinks per vegetable).
   The recipe's amount is kept when nothing is taken, the weight of what is taken isn't known,
   the difference is only unit rounding, the input has no tracked entry (staple, none), is water,
   or its name is given twice. **Made it** says what is counted ("100 g of plain yogurt (the
   recipe takes 245 g)"). Verified: 100 g of yogurt gives 138 g by default, and 100 g of that
   counts about 72 g of yogurt.
2. **Ready-to-eat food is not dry weight** (`readyToEat` in `recipe.ts`; `mainTake`). A food
   taken for the main ingredient that is canned, jarred (by name or unit), cooked, a precooked or
   microwave pouch, frozen (grains and beans only; frozen meat is raw), cured meat (bacon, ham,
   sausage, deli, smoked...), or a prepared dish (refried, baked, fried) is still counted, but as
   its weight over the batch's usual cooked-to-dry ratio (a prepped one at its own ratio), not as
   dry weight. So 100 g dry + one 425 g can weighed at 655 g gives ratio 2.3, not 1.2, and
   refried beans weighed 450 g gives 2.3. The panel says so. A main ingredient that is itself
   named that way ("bacon", "canned chickpeas") is not treated as the opposite. Previously only
   prepped cooked food was left out, so a cooked prepped entry taken as stand-in is now counted
   (converted) too.
3. The note "less white rice than this batch takes" still shows when 185 g is taken after the
   pantry was short; the verifier's `phase9-prep.spec.ts` and my e2e expect that text, so the
   report's minor remark is left as it was.

**Not changed:** `canReplace` still says true for "refried beans", "baked beans", "bacon" and
the like as the same sort of food (the note shows them); they are converted rather than refused.
Shopping and nutrition for food ready to eat that the pantry holds are as before.

**Tests:** `tests/unit/prep.test.ts` gained "ready-to-eat food taken for the main ingredient" (5)
and "the other inputs count as the amount taken" (4); `tests/e2e/prep.spec.ts` gained the canned
beans and short dressing note (`prep-17-short-dressing.png`).

**Checks:** `typecheck`, `lint` pass; `npm test` 1948 pass; `npm run e2e` 88 pass;
`npm run e2e:journey` and the verifier's journey config pass. Nothing new is mocked and nothing
was added to `USER_TODO.md`.

## Fix round 2: the amount taken is the amount used

All three items of the round-2 report. `tests/verifier/` is unchanged and its 9 new tests pass.

1. **Short pantry, take left as suggested.** `mainUsed` (`src/lib/prep/used.ts`) no longer chooses
   between amounts. The dry or raw weight used is the amount taken (the recipe's amount only
   when nothing of the main ingredient is taken, or a taken entry has no known weight; a
   difference under 0.5 g from the recipe's amount is treated as unit rounding). So the ratio,
   the deduction and the weight field's start (100 g taken: 300) all agree. No question is
   asked. The **Made it** panel says where the pantry is short: "Your pantry has less white rice
   than this batch takes (185 g). The amount you take is the amount counted as used: 100 g of
   white rice. If you used more, change the amount to what you used." It also says when nothing is
   taken so the recipe's amount is counted, or when a weight is unknown (`CountedAsUsed` in
   `MakePanel.tsx`; `useTakes` takes an optional `note`). The old "nearer the usual ratio"
   choice and its README contradiction are gone.
2. **"Used something else?"** An entry taken in place of the main ingredient counts toward the
   weight used, summed with the main's own entries. It counts if it is not cooked or prepped,
   not another input of the recipe, and `canReplace` (`recipe.ts`) says it is the same sort of
   food: another table food of the kind (farro for rice), a name ending alike ("basmati rice",
   "cranberry beans"), or meat or fish for a protein. Green beans, coffee beans, cauliflower rice
   and the like are excluded. The panel shows what was counted ("Counted as used for white rice:
   300 g of basmati rice"). This is a rule in code, not a question, since the verifier's test
   passes no flag. A wrong inference is visible but can't be unticked.
3. **A batch's ratio on cooked food it didn't make.**
   - Shopping, cooking and batch sizing: `ratioFor` (`cover.ts`) now gives the table's figure (the
     kind's default for a food the table lacks), never a batch's own. A batch is still converted
     at its own ratio wherever the entry is that batch (`item.madeFrom.ratio`). Because the old
     shared ratio cancelled for cooked needs against a batch, `allocate` (`shopping.ts`) and
     `neededFor` (`prep/store.ts`) now meet a cooked need gram for gram and only a dry need
     through a batch's ratio.
   - Nutrition: the book is built from hand-typed cooked or canned entries too (`load.ts`). If the
     one that would be used first (soonest use-by, as cooking takes it) is not from batch prep,
     the plain names ("cooked white rice") count at the table's ratio (`countAtTableRatio` in
     `book.ts`). The batch's own names still use its own ratio.

**Limit:** once a batch is used up and nothing cooked is in the pantry, a meal asking for "cooked
white rice" is still counted at that last batch's ratio (the record is kept so already-cooked
meals keep their figures). Dressings and sauces count from the recipe's inputs, not from the
amounts taken. Neither was in the report.

**Tests:** my `tests/unit/prep.test.ts` changed for item 1 (the two "short pantry... when the
weight says so" tests and "keeps the usual ratio" now follow the amount taken) and gained tests
for items 1 to 3; `tests/e2e/prep.spec.ts` gained the short-pantry note (`prep-16-short-pantry.png`).

**Checks:** `typecheck`, `lint` pass; `npm test` 1926 pass; `npm run e2e` 86 pass (including the
verifier's); `npm run e2e:journey` pass; the verifier's §5 journey config pass. Nothing new is
mocked and nothing was added to `USER_TODO.md`.

## Fix round 1: the weight entered on "Made it" sets the ratio

**Cause:** `makeBatch` stored the table's cooked-to-dry ratio even when the real weight was given.

**Fix** (`src/lib/prep/used.ts`, `store.ts`):

- A batch's ratio is the weight it came to over the main ingredient actually used, including an
  edited take (in the entry's own unit, converted to grams).
- The main ingredient in `madeFrom.inputs` is saved at that weight too, so a protein's
  nutrition (counted from its inputs) follows it.
- **Made it** now starts the weight field from the amount taken (100 g of rice shows 300, not
  555) until a weight is typed. Without this, lowering the take and leaving the weight alone
  would record a wrong ratio.
- The "this week's meals use about..." offer compares each cooked entry at its own ratio, so it
  agrees with the shopping list.
- With several batches of one food, nutrition uses the one to be used soonest, as cooking does.
  Before, it depended on database row order.

**Choices made in round 1 (items 1 and 3 are replaced by round 2 above):**

1. **Short pantry, take left as suggested.** Either that was all there was, or the rest was
   never entered. The app takes whichever puts the batch nearer the usual ratio (100 g in the
   pantry, 290 g made: 100 g; 20 g in the pantry, 540 g made: the recipe's 185 g). Confirmed
   unchanged, it is the recipe's amount, as before.
2. If nothing is taken of the main ingredient, or its pantry entry has no weight, the recipe's
   amount is used.
3. Only pantry entries of the main ingredient count. Rice swapped for another food through
   "Used something else?" isn't added to it.
4. Batches made before this fix keep the ratio they were saved with. Nothing is deployed, so no
   migration.

**My test that changed:** "too little cooked" now uses some of the batch up instead of entering
a smaller weight, as the report asked; "enough" uses the same setup.

**Checks after the fix:** `typecheck` pass, `lint` pass, `npm test` pass (1910, including the
verifier's 20), `npm run e2e` pass (84, 1 new), `npm run e2e:journey` pass, the verifier's
journey with step 11 pass, `npm run build` pass with no secret names in `.next/static`.
`tests/verifier/` is unchanged. New screenshot: `prep-15-weighed.png`. Nothing new is mocked
and nothing was added to `USER_TODO.md`.

## Results (before the fix)

| Check | Result |
| --- | --- |
| `npm run typecheck` | pass |
| `npm run lint` | pass |
| `npm test` | pass, 1881 tests (new this round: 16 in `prep-plan.test.ts`, 1 in `prep-upgrade.test.ts`) |
| `npm run e2e` | pass, 82 tests (3 new this round in `tests/e2e/prep.spec.ts`) |
| `npm run e2e:journey` | pass, with §5 step 11 |
| Client bundle (`.next/static`) | no secret names or test secrets |

`tests/verifier/` is unchanged. Screenshots at 375 px are in this folder (`prep-*`, `journey-*`).

## Done when

| Item | Where it is tested |
| --- | --- |
| Rice to farro, chickpeas to black beans | unit "rice to farro and chickpeas..."; e2e "switching the main ingredient" |
| A typed-in input can be saved, planned, made | unit and e2e with freekeh |
| A planned batch lists exactly what is missing; removing takes it off | unit "planning a batch" |
| Making leaves exact amounts; undo restores exactly | unit "making a batch" |
| Enough cooked rice: not listed; too little: dry shortfall only | unit "the planner and shopping list use prepped food" |
| Sesame rule against a tahini dressing, including renamed | unit "hard rules follow the contents" (with a control showing it would otherwise be planned) |
| 0 AI calls; repeats make 0 external calls | unit "call budgets" |
| 375x812, and §5 still passes | e2e and journey layout checks |
| Chosen preps all used in time, 1 AI call (2 with a retry); an unsafe one is named and unused | `prep-plan` "uses every safe prep in time...", "asks once more...", "places cards that use a prep...", "never picks a card..."; e2e "a week is planned around the preps" |
| Beans or rice between stovetop, pressure cooker, rice cooker update water and time | `prep-plan` "switching rice and beans between methods"; e2e "cooking methods..." |
| A protein, roasted mix, quick pickle and ferment are planned and made; ferment waits | `prep-plan` "can each be planned and made...", "ready midweek"; e2e "cooking methods..." |

Chickpeas and black beans have the same keeping times, so that switch changes water, yield and
time only. White rice to farro changes the fridge days from 3 to 4.

## Added from the user's answers

- **Planning around preps** (`src/lib/plan/preps.ts`, `fill.ts`, `pick.ts`). "Anything new?"
  now has "This week's preps": tick or untick, set the day to make each, add another. Library
  picks, the AI question (prompt version 3), the one retry, swaps and "Re-plan unlocked" favor
  them. The week view lists each prep with its meals, leftover amount, or why no meal uses it,
  and each meal card says which prep it uses.
- **Cooking methods** per template, limited to those that suit the food, defaulting to the
  household's equipment. No slow cooker.
- **New kinds** and nine more starters: cooked proteins, roasted vegetables, quick pickles,
  ferments. Safety notes, a ferment salt warning, "Ready on" dates.
- **Migration** `drizzle/0012_prep_methods.sql` (`prep_recipes.method` and `ready_days`,
  `prep_batches.prep_date`, `plans.left_out_preps`). It ends with hand-written `UPDATE`s that
  fill these for rows saved under 0011; `prep-upgrade.test.ts` runs that upgrade.
- New route `/api/plan/preps` (GET the choices, PATCH leave one out or back in).

### Choices and deviations in this part

1. The prep step is a section of "Anything new?", not a separate screen, so "Make the plan"
   still works in one tap.
2. This week's preps start ticked. Frozen ones start unticked (they keep, and would otherwise
   shape every week), and so do batches left over from earlier weeks. An unticked prep is not
   favored, but the shopping list still counts it.
3. When the library can fill the week and no card uses a prep, the planner hands the AI the
   fewest slots it can (up to 2 preps each). This adds an AI call such a week would not
   otherwise make, within the budget. A card is replaced only if the idea uses more preps; if
   the AI fails, the cards stay.
4. "Use up" means favoring, not exact portioning. Meals are not scaled to finish a batch; what
   would be left is shown. Preps that fit only the last day or two can outnumber the meals
   there, and the view then says one is unused. A single swapped or refilled meal takes a card
   first and never starts an AI call just for a prep.
5. A prep counts from its prep day (plus days to ferment) to its use-by date, assuming the
   fridge. A made one counts from the day it was made. Meals on days already past are not
   chosen to use one. Hard-rule checks are not date-limited, so they stay as strict as before.
6. Boiled eggs, pickles and ferments never stand in for the plain food: a meal asking for
   "eggs" or "cucumbers" is not covered by them. It has to name them.
7. The salt warning is at 2%, stricter than the 1.5% floor some sources give. It warns and
   does not block, like the kidney bean warning.
8. A starter's method follows the equipment list only while you haven't changed the starter.
9. One assertion in my own `tests/unit/prep.test.ts` changed, because roasted mixes have no
   single main ingredient.

As an extra check (not kept in the repo) 600 random weeks of preps, prep days, rules and
library cards were planned, re-planned and swapped. It found two placement bugs, both fixed:
an unusable prep blocked AI slots for the others, and a card could hold the only day another
prep fit.

### Sources for the new figures

| Used | Source | How read |
| --- | --- | --- |
| Sauerkraut: 3 tbsp salt per 5 lb cabbage; 3 to 4 weeks at 70 to 75°F (21 days used); fridge "several months" (60 days used) | [NCHFP, Sauerkraut](https://nchfp.uga.edu/how/ferment/recipes/sauerkraut/) | page |
| Salt 2 to 2.5% of cabbage weight (2.25% used) | [Colorado State Extension](https://extension.colostate.edu/resource/understanding-and-making-sauerkraut/), [Clemson HGIC](https://hgic.clemson.edu/making-sauerkraut/) | page |
| Same salt ratio; fermented pickles 4 to 6 months refrigerated | [Oregon State PNW 355](https://extension.oregonstate.edu/catalog/pub/pnw355) | page |
| Poultry 165°F, egg dishes 160°F, reheat leftovers to 165°F, other meats and fish | [FDA, Safe Food Handling](https://www.fda.gov/food/buy-store-serve-safe-food/safe-food-handling) | page |
| Hard-cooked eggs within 1 week; cook until firm | [FDA, Egg Safety](https://www.fda.gov/food/buy-store-serve-safe-food/what-you-need-know-about-egg-safety) | page |
| Cooked poultry 3 to 4 days, 2 to 6 months; don't freeze hard-cooked eggs | [FoodSafety.gov chart](https://www.foodsafety.gov/food-safety-charts/cold-food-storage-charts) | search summary only (refused fetching) |
| Refrigerator pickles up to 2 weeks | [University of Wisconsin Extension B2267](https://door.extension.wisc.edu/files/2010/10/B2267-Homemade-Pickles-Relishes.pdf) | search summary only (PDF unreadable) |

**The builder's own, with no source:** every water and vinegar ratio, yield, weight per cup or
item, and cooking time for every method; 3 days in the fridge and 90 in the freezer for chicken,
tofu and roasted vegetables (the shorter end of the leftovers figure); applying the sauerkraut
salt ratio, days and fridge time to the other fermented vegetables.

## What was built first

- **One table**, `src/lib/prep/table.ts`: every food a template can be built on, the kind
  defaults, the starters. A new row needs no other change.
- **Screen** `/prep` (nav link "Prep"): templates (copy, edit, delete, from scratch), batch
  size, the offer from this week's meals, planned batches, "Made it", undo.
- **API** under `/api/prep`, each route behind the session check.
- **Rules**: `src/lib/prep/book.ts` records what prepped food holds. `isSafe` now *requires*
  that record, so no caller can leave it out.
- **Shopping and cooking**: `src/lib/plan/cover.ts` converts between cooked and dry; broth and
  stock match.
- **Migration** `drizzle/0011_batch_prep.sql`. `smoke:live` now checks for the newest one
  (0012).

## Choices and deviations

1. **Rules fail closed.** If prepped food breaks someone's rule, a meal that would use it is
   hidden for them. The app does not instead leave the prepped food alone and buy fresh. So
   rice cooked in chicken stock hides "rice" meals for a vegetarian while it is stocked.
2. **Names are remembered.** Templates you wrote or changed, planned batches and made batches
   (with every name the pantry entry has had) keep counting for rules by name, even once used
   up. A dressing or sauce named like a bought one (say "tomato sauce") keeps being checked
   against your version. Plain food names ("rice", "chicken stock") do not.
3. A template's **note** is checked against rules too, as library card notes already are.
4. **Cooked or dry?** An ingredient is taken as dry unless its name, or the search text kept
   for nutrition, says cooked or canned. Without that, "chickpeas, canned" in an AI meal would
   be counted as 2.2 times too much. Conversion applies only when cooked food is involved, so
   cans against cans compare as before.
5. A week with no meals can now have a shopping list, holding only what its batches lack.
6. A batch stays on the list of the week it was planned in, and an older one says which.
   Ticking it for a later week's plan moves it to that week.
7. **Undo is refused** once any of the result has been used or changed, because putting the
   inputs back would count them twice. Undoing the meal that used it makes it possible again.
8. "Made it" records as contents what the recipe lists *and* what was taken from the pantry,
   even if an amount was edited to zero.
9. Starter templates are copied into the database on the first visit, so a deleted one stays
   deleted (`prep_seed`).
10. Beyond §2's fields: `plan_meals.prep_contents` (what was in a cooked meal, for its
    leftovers), `prep_recipes.guess` and `starter`, `prep_batches.week_start`, `made_from` and
    `names`, and in diary entries the foods a meal counted as when eaten.
11. The planner prompt says what prepped pantry food contains and which preps to use
    (prompt version 3), so planner answers saved before this are not reused.

## Keeping times (first round)

| Used | Source |
| --- | --- |
| Cooked grains and legumes 3 to 4 days (rice 3), freezer 90 days | [USDA FSIS, Leftovers and Food Safety](https://www.fsis.usda.gov/food-safety/safe-food-handling-and-preparation/food-safety-basics/leftovers-and-food-safety): 3 to 4 days, 3 to 4 months |
| Stock 3 days, freezer 90 days (fish 60) | [FoodSafety.gov, Cold Food Storage Chart](https://www.foodsafety.gov/food-safety-charts/cold-food-storage-charts): soups and stews 3 to 4 days, 2 to 3 months |
| Dressings with oil, garlic or herbs 4 days or less, not frozen | [CDC, Botulism Prevention](https://www.cdc.gov/botulism/prevention/index.html): discard homemade garlic or herb oils after 4 days |
| Kidney bean warning | [FDA, Natural Toxins in Food](https://www.fda.gov/food/chemical-contaminants-pesticides/natural-toxins-food): soak at least 5 hours, boil in fresh water at least 30 minutes |

**How these were checked:** only the FDA page could be read directly. The FSIS and
FoodSafety.gov pages refused automated fetching (HTTP 403), and their figures, like CDC's, come
from search-result summaries of those pages. No official figure was found for tahini or yogurt
dressings as such; 4 and 3 days are the builder's judgment. This is in `USER_TODO.md`.

Water, yields, weights per cup, per-item weights and cooking times are the builder's own rough
figures with **no source**. The README, the table's header and `USER_TODO.md` say so.

## Mocked, deferred, limits

- OpenAI and FoodData Central are placeholders, as before. The mock FDC has no dry black beans
  or chickpeas, so with it their cooked forms show canned or missing values. Real matches for
  the table's search texts ("farro raw" and so on) are untested.
- The mock AI puts each prep it is told it must use into an idea. A real model may not; the
  one retry asks again, and the week view names any still unused. Not tried with a real key.
- The quick log in the diary does not know about prepped food.
- The kidney bean warning is on the Prep screen only.
- The "Made" list shows the last 15 batches.

## Added to USER_TODO.md

Run both migrations; check the equipment list, ratios, yields and times; check keeping times on
the official pages; read a tested guide before fermenting; boil kidney beans; check nutrition
matches and prep use once the keys are in.
