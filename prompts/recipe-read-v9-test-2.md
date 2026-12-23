# Recipe read v9, revised prompt: test batch 2 (2026-12-22)

The revised [v9 prompt](recipe-read-v9.md), the configured OpenAI model, 10 recipes a request, every
request sent twice. Times, category and cuisine were left out, as before, to test how gaps are filled.
The final prompt was run on 30 recipes no earlier test used: 20 picked for types never tested (drink,
cookies, pie, dressing, bread, side, slow cooker, pressure cooker, no yield, tool lines, repeated
lines, wrong lists), then 10 drawn at random after the last edit, three of them appliance recipes.

## Results

| | First v9 prompt | Revised v9 |
|---|---|---|
| Recipes × runs | 10 × 2 | 30 × 2 |
| Answers the schema rejected | 0 | 0 |
| Lines pointing at the wrong ingredient | 1 recipe in 20 answers | 0 in 60 |
| Food lines with no entry | 1 (caused by the slip above) | 0 of 616 lines; the 17 skipped are headings, tools and water |
| Amounts wrong | not measured | 3 of 516 |
| Weights printed on the line used exactly | not measured | 24 of 24 |
| Ingredient names matched on the live USDA API | 72% | 94% (98% of all entries) |
| Fields the same in both runs | 84% of 170 | 87% of 540 (89% on the 10 random recipes) |
| "No air fryer?" and the like present when needed | 2 of 2 | 10 of 10 |
| Diet or allergy claims in tags | several ("vegetarian") | 1 of 60 ("meatless"); code drops these |
| Blurbs with a banned word or a number | 0 of 20 | 1 of 60 ("best eaten straight from the pan") |
| Seconds per request | 42–45 | 47–67 |
| Output tokens per request | 7,900–8,400 | 7,700–10,600 |

USDA figures for the two prompts come from different recipes, and the first also includes two v8.1 runs.

**Reword prompt** (sent on its own, one recipe at a time; 3 recipes × 2): 116 of 118 amounts and times
kept, no author's voice left, and the risotto's four topping variations kept in full. The first v9
prompt dropped them.

**What still wobbles.** cook_minutes and hands_on_minutes usually differ by 5–15 minutes between runs, up
to 30 on long recipes; flavours, and mild against spicy, flip on borderline dishes. These are soft
scores. When the source gives times they win.

## Round 1 found, round 2 fixed

The first draft of the revision was run on the 20 picked recipes before the final one.

| Found | Fix |
|---|---|
| `alternative` missing in 3 of 4 appliance answers: the wording could be read as "null unless the directions give one" | said plainly that it is always written when an appliance is listed |
| Line numbers slipped once, after a skipped water line | "copy it, don't count: the numbers jump"; "water or broth" now means broth |
| Waits of 20–30 minutes put in `ahead_minutes` | "always 0 or at least 60", and code enforces it |
| "canned chickpeas" and "chickpeas" shared a name, so they would share one USDA food | foods that differ need names that differ |
| 10 skewers read as 10 servings | pieces count as servings only for baked goods, sweets and snacks |

## The file's ingredient lists are often wrong

Homemade Ranch, Slow-Cooker Peanut Butter Chicken, Beef Chili and Steamed Mussels were not picked as
mismatches, yet the AI said their lists don't fit their steps. It was right about all four (the
first two confirmed on the live page, the others by reading). Checked against live Bon Appétit pages:

- **5 of 30 random recipes** have a list that isn't the page's; the other 25 match it word for word.
- **16 of 120 random recipes** were flagged by the AI. Of the 30 checked against pages it caught all 5
  and raised 1 false alarm (Peanut Chicken, where the file matches the page).
- The steps match the page's in all 27 cases where the page's data includes steps.

So roughly 1 in 8 recipes in the file, about 1,000 or more, has a wrong list. The earlier estimate of 88,
from comparing amounts by code, was far too low.

**Cause, found later the same day:** every wrong list is in the first batch of 2,356 recipes. Of the
random recipes above, the 5 wrong against the page and 15 of the 16 the AI flagged are from that batch;
the later crawl had 0 of 24 and 1 of 94 (the false alarm). When instructions were added to the first
batch, the script kept its old values for every other field. The pages have the right lists: swapped in,
they match the steps in 23 of the 24 flagged recipes. The recipes' age is not the cause; the wrong ones
run from 2002 to December 2025.

## Not tested

- The full batch route in the app: v9 is still a design document, and the app runs prompt version 6.
- Recipes with no directions (web pages and videos), which use `method`.
- The code checks in section 4 of the prompt document, which are not built yet.
