# Phase 5 build notes: Weekly planner and shopping list

## Built
- Tables `plans`, `plan_meals`, `shopping_items` (migration `0007`). Beyond the plan's fields, `plan_meals` keeps `alternates`, `seen` (already offered), `asks` and `fallback` (a Monday lunch with its own idea only because the week before wasn't planned).
- Hard-rule check: `src/lib/household/match.ts` (whole words and phrases, plurals, spacing and hyphen variants, glued compounds) with exceptions and extra wording in `safe-foods.ts`.
- `src/lib/plan/`: `pick.ts` (scores and orders library dinners), `fill.ts` (library, then alternates, then AI), `ideas.ts` (AI purpose `plan-meals`), `board.ts` (who eats, servings, what may be shown), `shopping.ts`, `store.ts`.
- API: `GET`/`POST /api/plan`, `POST /api/plan/replan`, `PATCH /api/plan/meals/[id]`, `POST .../swap`, `POST .../nutrition`.
- Home page: week switcher, "Plan my week" then "Anything new?", day cards, shopping list by store section.
- Mock planner (`mock-plan.ts`); `smoke:live` checks the new schema.
- Change to earlier code: the live AI call takes a longer per-request timeout (planning: 240 s, no SDK retry).

## Done when
All in `tests/unit/plan.test.ts` (mock AI), and the screen in `tests/e2e/week.spec.ts`.

| Item | Test |
|---|---|
| 7 library dinners: no AI call | "is used for every open slot, without asking the AI" |
| Empty library: 1 call, 2 with a retry | "is filled by exactly one AI call", "retries every rejected slot in one second call" |
| First two swaps: 0 calls | "makes no calls for the first two swaps" |
| 50 randomized plans, no violations | "fifty randomized plans" (hostile answers, then random swaps, eater changes and re-plans) |
| 3 earliest use-by foods by Wednesday | two tests, from AI ideas and from the library |
| Leftover switching moves servings and list | "switching a lunch moves the dinner's servings and the shopping list" |
| Week 2 Monday; first week Monday | "week 2's Monday lunch is week 1's Sunday dinner", first library test |
| Nothing in the pantry on the list | "leaves what is in the pantry off the list" |
| Locked meals survive | "keeps locked meals and replaces the rest" |

## Checks
- `typecheck`, `lint` pass; `test` 742 passed; `e2e` 54 passed (both include the verifier's tests).
- The same in a copy of the working tree (existing `node_modules`), empty environment, outbound network blocked (`sandbox-exec`); `smoke:live` skips all six services.
- Build with canary values in the secrets: none, and none of the key names searched, in `.next/static`.
- Screenshots at 375x812 in this folder; `week.spec.ts` checks sideways scrolling and 44 px targets.

## Choices
- **The safety check also runs on every read.** A meal that was fine when planned is shown as "Needs a pick", without its title or ingredients, once a rule, an eater or its card changes. Alternates never reach the browser.
- **Partial cards** are skipped for anyone with a hard rule; cards with no ingredients are never planned; only cards marked dinner fill dinners.
- **The retry covers every slot with fewer than 3 safe options,** not only ones whose first choice failed, so two free swaps still hold. Still one batched call.
- **Swap:** next-best unused library card, then a stored alternate, then one call. Of its 3 new ideas one is shown and 2 are stored. A swap makes no retry and no FoodData Central calls (the card offers "Look up nutrition").
- **A lunch of its own** takes a library card, repeating one rather than calling the AI for a lunch alone.
- **Re-plan** is a new question (it asks the AI to avoid the replaced titles), so it can cost one call plus a retry. Planning an already planned week returns it unchanged.
- **Days can be traded** after AI filling, to bring use-by foods forward and separate repeats.
- **The week shown** is the Monday week of the phone's date.
- **Next week planned first:** when this week is planned later, next Monday's lunch becomes its Sunday leftovers unless locked or changed.
- **Leftovers turned off** in settings: lunches get their own idea and Sunday cooks nothing extra.
- **Locking a leftover lunch** locks its dinner.
- **Shopping:** compares by count when units match, otherwise in grams. If neither is possible, what is in the pantry counts as enough. A staple marked "in" covers any amount.
- **AI answers with cooking steps** in a title or ingredient are refused whole; steps in a summary are cut before storing.

## Limits
- Matching is by wording. A forbidden food inside a product whose name doesn't say so is missed, hence "Always check labels". The extra wording added for dishes and pastes is my own judgement.
- A custom rule that lists no foods (e.g. "keto") can't be checked; the home page warns.
- Guests have no rules.
- Each week compares against the whole pantry: two planned weeks can both count the same food until cooking deducts it (phase 6).
- Changes take turns within one server instance only; the database's unique keys stop duplicate weeks across instances.
- Live planning time is untested (no key).

## Mocked
OpenAI (18 made-up meals; the screen says so) and FoodData Central. Nothing live was called.

## Added to USER_TODO.md
Re-plan after adding the OpenAI key; run `db:migrate` and `smoke:live` and time a real plan; check labels and guests.

## For later phases
- Phase 6: "Cooked" and "Skipped" have no controls yet. The logic already keeps a cooked dinner's servings and flags leftovers of a skipped one, and planning gives Monday its own idea after a skipped Sunday. Skipping Sunday after next week exists still needs to give that lunch an idea.
- `shopping_items.checked` rows are kept through recalculation; checking off should add to the pantry.
- Switching a lunch back to leftovers of an already cooked dinner doesn't check enough was cooked.

## Fix round 1: plain foods missing from the built-in lists

**Fixed (report item 1).** Every food in the report is blocked. All 17 built-in lists were also gone through for other plain foods, other spellings and other languages (vegetarian 188 to 578 foods, vegan 265 to 863, milk 58 to 205, wheat 82 to 247).

- `starter-terms.ts`: the first lists are unchanged; new foods are a second, numbered layer. A later addition goes in a new layer.
- `safe-foods.ts`: other spellings in `ALSO_KNOWN` (they follow their listed food, so no layer is needed), and look-alikes in `SAFE_PHRASES` and `NOT_COMPOUNDS`.
- `match.ts`: more plural forms ("merguezes", "saucisses"), and letters such as "œ" and "ł".
- **Saved rules** hold their own copy of a list. `upgradeRule` adds the second layer whenever the household is read or a rule is edited (no migration). Foods the user had taken off stay off. Meals already planned are re-checked on the next read, so a goat meal becomes "Needs a pick".
- "Celiac disease", "coeliac disease", "soja", "sea food" and "plant based" were not recognised as rule names and blocked only those words. New and saved rules now get the lists.
- Look-alikes wrongly blocked before and now allowed include duck eggs for vegetarians, lamb's lettuce, chicken of the woods, tuna steak for pescatarians and tiger nuts.
- `termsPerRule` went from 400 to 2000, so the longer lists leave room for the user's own foods. The builder's limit test follows it.

**Checks (empty environment, outbound network blocked):** `typecheck`, `lint` pass; `test` 1019 passed (includes the verifier's 70 phase 5 tests); `e2e` 56 passed; `smoke:live` skips all six. Build with canary secrets: none in `.next/static`. New tests: `tests/unit/saved-rules.test.ts` and the end of `match.test.ts`.

**Limits**
- The lists are still my own judgement, not an official source, and can't be complete.
- Dishes that only sometimes hold a food are mostly not listed (korma, kebab, shawarma, gyros, paella, chowder); their ingredient lines are what gets checked.
- Some safe foods are still blocked, on purpose or as the price of a short word: "ladies finger" for okra (egg, wheat, gluten, vegan), jackfruit "carnitas" or "barbacoa" unless marked vegan.
- The vegan review list is now a long scroll on a phone, and live planning sends the longer lists to the AI (more tokens).
- A food the user once typed in and removed, now built in, comes back once.

## Fix round 2: plain foods the longer lists newly blocked

**Fixed (report item 1).** All 20 foods are allowed again, and plain "meatballs", "frankfurters" and "bulgogi", "pork meatballs" (pork-free) and "beef bulgogi" (beef-free) stay blocked. No term was removed from any list.

- `safe-foods.ts`: a dish word is cleared only when a meat the rule allows is directly before it (`namedMeat`), for pork-free, beef-free and "no red meat". "non-", "not" or "no" before the phrase cancels it ("non-beef meatballs"). The plant foods are single exact phrases.
- Same defect, beyond the report's list: lunch meat, wiener, chipolata, rasher, lardon, al pastor, mince, galbi, pot roast, tongue, flank and rump, named with an allowed meat.

**Tightened, so the new entries open no hole**
- `match.ts` now reads "&" and "+" as "and", and splits at a long dash. Before, "chicken & meatballs" read as "chicken meatballs".
- "wild boar" and "boar meat" now count as pork. Otherwise "wild boar and beef meatballs" would have passed pork-free.

**Checks (empty environment, outbound network blocked):** `typecheck`, `lint` pass; `test` 1204 passed (includes the verifier's phase 5 tests); `e2e` 57 passed; `smoke:live` skips all six. Build with canary secrets: no values or key names in `.next/static`. New tests, both directions, at the end of `match.test.ts`. A one-off comparison with the previous commit put every listed food of each rule beside each newly cleared phrase (98,440 wordings): none got through.

**Limits**
- A pig named only as "boar", or by breed, beside an allowed dish ("boar and beef meatballs") is not caught.
- "beef meatballs" and the like are trusted by name. Shop-bought ones can mix meats, hence "Always check labels".
- Other meat-and-dish pairings stay blocked (for example "beef bangers" for pork-free).

**Mocked:** unchanged. Nothing added to `USER_TODO.md`.

## Fix round 3: exceptions now fail closed

**Fixed (all 3 report items).**

1. **Clearing.** Every safe-food entry (`safe-foods.ts`) now says what may stand around it. By default only amounts and listed descriptions may come before it, back to the start or to "with", "in", "on", "over" or "of". Anything else keeps the word blocked: "and", "or", "n", "&", "+", "/", a hyphen or an unknown word. Dishes named with a meat have the shortest description list. Plant look-alikes of meat words ("cauliflower wings", "vegetable mince", "moringa drumsticks") follow the same full rule, not only the joining words the report named.
2. **Long dash.** Without spaces it joins words ("hot—dog" is blocked), and no safe phrase or free-from label reaches across it.
3. **Animal names.** All the report's pork, beef and red-meat names are blocked, plus mangalica, duroc, iberico, razorback, siew yuk, bullock, hereford and charolais. "Cow's milk", "cow peas", "camel milk" and "yak butter" stay allowed.

**The same hole elsewhere, found by going through every entry and closed**
- Animal eggs: "chicken egg fried rice", "chicken egg noodle soup".
- Words that only look like a plant: "beef tomato stew", "lamb lettuce wraps", "turkey berry sauce", "hog plum glaze", "goat butter masala", "turkey tails", "wood pigeon pea purée", "crab apple salad", "milk cap" on a drink, "lady finger banana pudding".
- Free-from labels: "non-vegetarian chicken", "vegan mayo chicken", "vegan sour cream omelette", "vegan cheese quiche", "regular or vegan butter", "chicken free from antibiotics".
- Removed as unsure: "mushroom steak" ("portobello mushroom steak" stays), "mushroom schnitzel", "mince garlic", "mince ginger", "mince the".

**Judgement call.** For milk, noodle, flour, nut and butter-bean exceptions only, a listed plant or common protein may come before, also with "and" ("tomatoes and coconut milk", "beef and rice noodles"). An adjective or unknown word may not ("whole and coconut milk", "egg and rice noodles"). Blocking every "and" would have rejected much ordinary recipe wording. Meat exceptions have no such allowance.

**Deviation.** The new animal names are in `ALSO_KNOWN` (other wording for "pork", "beef", "venison"), not a new list layer. So saved rules get them at once, and the verifier's test that expects list version 2 still holds. They don't show in the review list, and removing "pork", "beef" or "venison" removes them too.

**Now blocked that could be allowed** (so a few more meals may show "Needs a pick")
- "spaghetti and beef meatballs" (accepted in the report), "turkey and beef meatballs".
- A description that isn't listed: "honey garlic chicken meatballs", "buffalo chicken meatballs".
- "mash and onion gravy", "pork bun cha", "roasted pigeon peas", "pear and lamb's lettuce salad".

**Limits**
- A meat the lists don't name still passes when no listed word is near it.
- A comma, a spaced dash or "with" is read as starting another food.
- Where the blocked word only describes the next one ("kidney beans", "goat cheese", "oyster mushrooms", "wine vinegar"), the words before are not checked.
- "mushroom gravy", "mushroom bulgogi" and "vegan chicken" are trusted by name, hence "Always check labels".

**Checks (copy of the working tree with the existing `node_modules`, empty environment, outbound network blocked):** `typecheck`, `lint` pass; `test` 1595 passed (includes all the verifier's tests); `e2e` 57 passed; `smoke:live` skips all six. Build with canary secrets: no values or key names in `.next/static`. A one-off comparison with `656283f` over 859,520 rule and wording pairs found none blocked before and allowed now. One builder expectation changed ("spaghetti and beef meatballs" is now blocked).

**Mocked:** unchanged. Nothing added to `USER_TODO.md`.
