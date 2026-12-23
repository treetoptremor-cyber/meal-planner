# Which painting goes with a recipe?

Use the [ordered table](paintings.json) for selections and [match.cjs](match.cjs) for executable examples. Run `node design/dejeuner/phase-12/match.cjs` from the repo root. A result of 3 means `art/3.webp`. The ten small paintings are decoration. Never infer ingredients, suitability or allergy safety from them.

## Choose the pair once

1. Take an explicit course from the first table below when present. A pear dressing gets the cruets even though its name says pear.
2. Otherwise check the **title**, then the **tags** as a group, then the **main ingredient**. For each of those three passes, scan the `keywords` array from the beginning. First matching row wins. The vertical bars separate literal alternatives. Match one or more whole words inside one field or tag. Normalize with NFKD, remove combining marks, lowercase and replace punctuation and whitespace runs with one space. “Eggplant” does not match “egg”. A title match always beats a tag match.
3. Use a supplied main ingredient when known. Otherwise take the named ingredient with the greatest finite positive grams per serving, ignoring the exact pantry basics in `mainIngredient()`. First in recipe order wins ties. Skip if weights are missing. Never compare raw cup counts with weights. Do not search full ingredient lines, notes, instructions or personal data.
4. If still unmatched, use the remaining course defaults, then the actual scheduled slot. Without a slot, use the first present meal type in this fixed order — breakfast, lunch, dinner, side, snack, dessert. Last resort is **09, then 08**. A completely blank placeholder for a missing meal keeps its normal empty state.
5. Compute the pair when the card is read or its relevant fields change. Carry the pair on slim results if ingredients are unavailable there. The list must not load full cards just for art. Cache by recipe revision and table version. Apply the repeat rule only after sorting the visible list. No AI, random number, network request or new database column is necessary.

## Course and meal defaults

| Priority | App field | Values | Primary | Alternate |
|---|---|---|---|---|
| Before keywords | course | sauce, dressing, condiment | 02 | 01 |
| Before keywords | course | bread, baked | 05 | 07 |
| Before keywords | course | drink | 07 | 09 |
| After keywords | course | side | 03 | 09 |
| After keywords | course | snack | 04 | 05 |
| After keywords | course | dessert | 04 | 07 |
| Continue to slot | course | main, other, null or missing | — | — |
| Slot or meal type | breakfast | | 07 | 04 |
| Slot or meal type | lunch | | 09 | 08 |
| Slot or meal type | dinner | | 08 | 09 |
| Meal type only | side, snack, dessert | | As for course | As for course |
| No match | any | | 09 | 08 |

## Keyword guide

These are representative matches. [paintings.json](paintings.json) gives every accepted spelling and the exact precedence, including compound dishes before broad matches.

| Art | ID and subject | Examples | Alternate |
|---|---|---|---|
| <img src="../art/1.webp" width="72" alt=""> | 01 · Pantry jars | Alternate for condiments and preserves | — |
| <img src="../art/2.webp" width="72" alt=""> | 02 · Pickles and preserves | Pesto, kimchi, jam, vinaigrette, hummus | 01 |
| <img src="../art/3.webp" width="72" alt=""> | 03 · Radishes and herbs | Radish, salad, greens, chard, cabbage | 09 |
| <img src="../art/4.webp" width="72" alt=""> | 04 · Orchard fruit | Pear, apple, berries, fruit, crumble | 07 |
| <img src="../art/5.webp" width="72" alt=""> | 05 · Bread and wheat | Toast, loaf, sandwich, flatbread, pastry | 07 |
| <img src="../art/6.webp" width="72" alt=""> | 06 · Sliced roast and jus | Beef, lamb, chicken, pork, turkey | 08 |
| <img src="../art/7.webp" width="72" alt=""> | 07 · Breakfast table | Eggs, yogurt, pancakes, granola | 04 |
| <img src="../art/8.webp" width="72" alt=""> | 08 · Supper bowl | Stew, curry, soup, noodles, legumes, tofu | 09 |
| <img src="../art/9.webp" width="72" alt=""> | 09 · Flowered lunch table | Farro salad, grain bowl, pasta, rice, tacos | 08 |
| <img src="../art/10.webp" width="72" alt=""> | 10 · Trout and potatoes | Fish, trout, shrimp, salmon, cod | 09 |

## Adjacent repeats

Walk the final list top to bottom, or in reading order in a grid. If the primary ID equals the **previous displayed ID**, take the alternate. Never change the earlier row. For cod, trout and tuna the sequence is **10 → 09 → 10**. A following unknown recipe uses 09. This also works if the previous painting was itself an alternate. All pairs must contain two distinct live dish IDs.

Start afresh for each independent list. Continue through headings, days in a continuous week, pagination and virtualized rows. Keep the previous ID at a page boundary. Recompute in the new order when sorting or filtering changes. A record opened from a list inherits its displayed painting, including its alternate. A direct link uses the primary. When replacing a meal, prefer a new image if it can also avoid the preceding neighbor. The neighbor rule wins. Never persist that temporary alternate on the recipe. If an asset fails, use its distinct fallback when possible, otherwise leave the reserved space blank. Never substitute a table scene.

## Adding the founder’s paintings

Only IDs 01–10 ship as dishes today. Reserve 11–14 for the scenes forever. Assign 15 and up to new dishes in approval order. With 20–30 dishes the final range ends at 24–34. Do not point a rule at an anticipated file.

- Give each new square master a stable numeric filename. Use a **copy** of the extracted Handoff directory. Preserve its existing sources and put new masters beside them under `art/`. Keep original files outside the repo.
- From this folder run `node export-art.cjs /path/to/Handoff /path/to/empty-staging-folder 25` for 25 dishes, changing the count as needed. Create the empty directory first. This uses the repo’s Sharp dependency. The exporter refuses to overwrite a populated folder and checks the total against 3,000,000 bytes. Review any non-square master with the founder before cropping.
- Add each ID and subject to `art` in the JSON. Insert exact dishes such as “beef stew” before general families. Keep non-specific category paintings as alternates. Change the course defaults when category paintings arrive. Add the new cases to the matcher, bump `version`, and verify every ID resolves. If over budget, lower the scene or brush quality first and inspect texture and button edges.
- Check recognizable subjects at 64 and 100 CSS px against paper, including a long run of similar recipes. Check the four scene crops and every brush band. After review, publish only the web assets to the designated art directory and rerun the matcher. The preview’s fixture art is illustrative. The matching table governs real data.
