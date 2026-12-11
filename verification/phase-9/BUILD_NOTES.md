# Phase 9: batch prep

## Results

| Check | Result |
| --- | --- |
| `npm run typecheck` | pass |
| `npm run lint` | pass |
| `npm test` | pass, 1863 tests (32 new in `tests/unit/prep.test.ts`) |
| `npm run e2e` | pass, 79 tests (3 new in `tests/e2e/prep.spec.ts`) |
| `npm run e2e:journey` | pass, now with §5 step 11 |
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

Chickpeas and black beans have the same keeping times, so that switch changes water, yield and
time only. White rice to farro changes the fridge days from 3 to 4.

## What was built

- **One table**, `src/lib/prep/table.ts`: every grain, legume, stock and dressing base, the
  kind defaults, the starters. A new row needs no other change.
- **Screen** `/prep` (nav link "Prep"): templates (copy, edit, delete, from scratch), batch
  size, the offer from this week's meals, planned batches, "Made it", undo.
- **API** under `/api/prep`, each route behind the session check.
- **Rules**: `src/lib/prep/book.ts` records what prepped food holds. `isSafe` now *requires*
  that record, so no caller can leave it out.
- **Shopping and cooking**: `src/lib/plan/cover.ts` converts between cooked and dry; broth and
  stock match.
- **Migration** `drizzle/0011_batch_prep.sql`. `smoke:live` now checks for it.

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
6. A batch stays on the list of the week it was planned in. An older one says which.
7. **Undo is refused** once any of the result has been used or changed, because putting the
   inputs back would count them twice. Undoing the meal that used it makes it possible again.
8. "Made it" records as contents what the recipe lists *and* what was taken from the pantry,
   even if an amount was edited to zero.
9. Starter templates are copied into the database on the first visit, so a deleted one stays
   deleted (`prep_seed`).
10. Beyond §2's fields: `plan_meals.prep_contents` (what was in a cooked meal, for its
    leftovers), `prep_recipes.guess` and `starter`, `prep_batches.week_start`, `made_from` and
    `names`, and in diary entries the foods a meal counted as when eaten.
11. The planner prompt now says what prepped pantry food contains (prompt version 2), so
    planner answers saved before this are not reused.

## Keeping times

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
- The quick log in the diary does not know about prepped food.
- The kidney bean warning is on the Prep screen only.
- The "Made" list shows the last 15 batches.

## Added to USER_TODO.md

Run the migration; check the ratios, yields and times; check keeping times on the official
pages; boil kidney beans; check nutrition matches once the FDC key is in.
