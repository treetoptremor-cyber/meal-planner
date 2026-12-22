# Recipe read v8: first test batch (2026-12-20)

10 recipes from the Bon Appétit master list (`bon-appetit-all-recipes.jsonl`, 8,179 recipes), prompt v8
as written in [recipe-read-v8.md](recipe-read-v8.md), run twice. One request of 10, the configured
OpenAI model, the author's directions sent as `directions`.

**The blanks test.** Most of the file has no category (79% blank), cuisine (90%), prep time (98%) or
cook time (76%); total time is blank in 58%. To grade how well the read fills those in, all 10 were
picked from recipes where BA *does* give the total time, and **times, category and cuisine were left
out of the request**, so the AI saw the same gaps as the rest of the file. Its answers were then
compared with BA's own values. Keywords and yield were sent as the import would send them.

**Recipes** (file line numbers): 5080 Sheet-Pan Chicken With Tomatoes and Mozzarella · 812 Dal Makhani ·
158 Saucy Beef and Pepper Stir-Fry · 8133 Weeknight Panang Chicken Curry · 229 Black Garlic Caesar
Salad · 3642 The Very Best Mac and Cheese · 917 Gochujang Grilled Chicken Wings · 6713 Homemade
Bagels · 962 Air Fryer Buffalo Cauliflower · 5069 Shakshuka

## Results

| | v7.2 test 2 (no directions) | v8 test 1 (directions) |
|---|---|---|
| Fields identical between the two runs | 115 of 130 (88%) | 131 of 160 (82%) |
| Answers the schema rejected | 0 | 0 |
| Method cookable without the source | 10 of 10 | 20 of 20 |
| Method faithful to the author (order, temps, times, cues) | n/a | ~~20 of 20~~ **wrong: see the fidelity re-test below** |
| Time per request | 40–54 s | 50–51 s |
| Input / output tokens per request | n/a / 6,900–10,000 | 9,480 / 8,800–8,900 |

The instructions (≈9.5k tokens) were cached on the second call. The 16 KB line limit is never hit:
the longest line in the file is about 8 KB.

## Filling in the blanks, against BA's own values

| Recipe | BA total | AI cook_minutes (run 1 / 2) | BA category / cuisine | AI course · meal types · cuisine |
|---|---|---|---|---|
| Sheet-pan chicken | 35 min | 35 / 30 ✓ | none | main · dinner · Italian American |
| Dal makhani | 3 h + 8 h soak | 105 / 105, ahead 480 ~ | none | main · dinner, lunch · Indian |
| Beef stir-fry | 30 min | 25 / 30 ✓ | Main | main ✓ · dinner · none / Chinese |
| Panang curry | 30 min | 35 / 35 ✓ | Main, Dinner / Thai | main ✓ · dinner ✓ · Thai ✓ |
| Caesar salad | 20 min | 20 / 15 ✓ | Side, Dinner, Lunch | side ✓ · dinner, lunch, side ✓ · American |
| Mac and cheese | 1 h | 80 / 75 ~ | none | main · dinner, lunch, side · American |
| Gochujang wings | 30 min | 35 / 35 ✓ | none | main · dinner, snack · Korean-inspired / Korean |
| Bagels | 14 h or more | 75 + 870 / 60 + 985 ~ | none | bread · breakfast, snack · none |
| Buffalo cauliflower | 30 min | 35 / 35 ✓ | none | snack · side, snack · American |
| Shakshuka | 45 min | 55 / 55 ~ | Brunch, Breakfast, Main / Middle Eastern, Israeli | main ✓ · breakfast, lunch, dinner ✓ · Middle Eastern ✓ |

- **Time: 7 of 10 within 5 minutes of BA.** The three that miss do so because the AI adds up the
  author's steps, as the prompt tells it to. BA's figure is looser: the dal's steps add up to about
  100 minutes, against BA's "3 hours"; the mac and cheese is 60 minutes plus a 15-minute cool. The
  AI's figure is defensible in each case. Bagels: the waits add up to 840–890 minutes, so run 1's
  870 is right and run 2's 985 is too high.
- **Category and cuisine: every one BA gives was matched.** Cuisine only wobbles on dishes with no
  clear home (the stir-fry: none / Chinese; wings: "Korean-inspired" / "Korean").
- **There is no prep time or cook time on their own.** v8 gives the total (`cook_minutes`), the
  active minutes (`hands_on_minutes`) and the waiting done ahead (`ahead_minutes`). Hands-on is the
  nearest thing to "prep", and was consistent within 5 minutes on every recipe.

## Grading sheet

✓ right · ~ defensible · ✗ wrong. Where the runs differ, both are shown.

| # | Recipe | method usable / faithful / own words | difficulty | hands-on | equipment | dish type | weight | heat | flavours |
|---|---|---|---|---|---|---|---|---|---|
| 1 | Sheet-pan chicken | ✓ ✓ ✓ | 1 ✓ | 15 ✓ | Oven ✓ | roast or traybake ✓ | medium ✓ | none / mild (peperoncini) ~ | none / tangy (peperoncini) ~ |
| 2 | Dal makhani | ✓ ✓ ~ (one 9-word run) | 2 ✓ | 35 ✓ | Stovetop ✓ | curry ✓ | hearty ✓ | spicy ✗: 1–2 chiles for 4–6 is mild by the rubric | rich ✓ |
| 3 | Beef stir-fry | ✓ ✓ ~ (one 11-word run) | 2 ✓ | 20 / 25 ✓ | Stovetop ✓ | stir-fry ✓ | medium / hearty ~ | none ✓ | none / sweet-savoury (sugar) ~ |
| 4 | Panang curry | ✓ ✓ ✓ | 2 ✓ | 15 / 20 ✓ | Stovetop ✓ | curry ✓ | hearty ~ | spicy ✓ | rich ✓ |
| 5 | Caesar salad | ✓ ✓ ✓ | 1 ✓ | 20 / 15 ✓ | none ✓ | salad ✓ | light ✓ | none ✓ | tangy ✓ |
| 6 | Mac and cheese | ✓ ✓ ✓ | 2 ✓ | 40 / 35 ✓ | Oven, Stovetop ✓ | pasta ✓ | hearty ✓ | none ✓ | rich ✓ |
| 7 | Gochujang wings | ✓ ✓ ✓ | 1 / 2 ~ | 20 ✓ | Stovetop ✓ (grill pan swap, kept in the method) | grill ✓ | medium / hearty ~ | spicy ✓ | smoky (char) ✓ |
| 8 | Bagels | ✓ ✓ ~ (one 9-word run) | 3 ✓ | 45 / 35 ✓ | Oven, Stovetop ✓ | bake ~ | medium ✓ | none ✓ | none ✓ |
| 9 | Buffalo cauliflower | ✓ ✓ ✓ | 2 ✓ | 15 / 20 ✓ | **Oven / Air fryer ✗** | other ~ | medium ~ | spicy ✓ | smoky ✓ + tangy / sweet-savoury ~ |
| 10 | Shakshuka | ✓ ✓ ✓ | 1 ✓ | 20 ✓ | Stovetop ✓ | eggs ✓ | medium ✓ | mild ✓ | none / fresh (cilantro) ~ |

**What v8 fixed from v7:** bagels came back difficulty 3 both times (v7: 3 / 2); dal and Panang are
"curry" both times; ahead time is exact where the author gives it (dal 480, bagels 870).

**What code would fix (section 4 checks):** "fresh (red onion)" and "tangy (hot sauce)" fail the
flavour families and are dropped; a repeated "breakfast" in meal types is de-duplicated. No step was
over 200 characters, no method was over 12 steps, and no run of 12 copied words appeared, so no
method would be sent back for a second read.

## Problems found

| Recipe | Field | Run 1 / Run 2 | Cause | Suggested fix |
|---|---|---|---|---|
| Air fryer cauliflower | equipment | Oven / Air fryer | The swap rule says list the oven, but a faithful method still says "air-fry at 400°F". Run 1 obeys the rule and contradicts its own steps; run 2 breaks the rule. | **Decided and fixed in the prompt:** list the appliance, plus a last "No air fryer?" step the ordinary way. See the re-test below. |
| Dal makhani | heat | spicy / spicy | consistent, but the rubric says mild | none, or a code check against the amount of chile |
| several | method | 9–11 copied words in 3 of 64 steps | the prompt says 8 at most; code only rejects 12 or more | none: under the code check, and they read as plain cooking phrases |
| Bagels | ahead_minutes | 870 / 985 | over-added the waits | none; rare |
| Stir-fry, wings | cuisine | none / Chinese, "Korean-inspired" / Korean | no clear home | code: strip "-inspired" |
| several | weight, flavours | borderline flips | soft scores | none |

## Notes on the file itself

- No duplicate URLs, every line has instructions, and none is over the 16 KB limit.
- 157 titles repeat with different URLs (e.g. several "Chicken Curry"); these are different recipes.
- 6 titles end in a site name ("… | Epicurious"), and 1,759 lines carry the keyword "web" and 73
  "paywall exclude": noise the import should drop.
- Where BA gives a time, the import trusts it over the AI. A few BA times are wrong, such as
  "1 minutes" for the braised chicken carbonnade (line 163). Most times under 5 minutes are
  cocktails and are right.

## Cost of the whole file

About 9.5k input tokens (mostly cached instructions) and 8.8k output tokens per 10 recipes: for
8,179 recipes, about 820 requests and roughly 7.2M output tokens. The import already sends bulk
work through the batch transport.

## Re-test: appliance rule (2026-12-20)

**Decision (user):** when the steps use an air fryer, slow cooker or pressure cooker, list it, and add
a last step that does it with ordinary equipment. The prompt now asks for a last step starting "No air
fryer?" (or slow cooker or pressure cooker), with its own heat and time, and lists that step's tool
too. Code stores the appliance as preferred, not required, so the planner still offers the recipe to
households without one.

Three recipes, run twice: 962 Air Fryer Buffalo Cauliflower · 5206 Slow Cooker Pork Shoulder with
Zesty Basil Sauce · 3311 Instant Pot Braised Lamb With White Beans and Spinach.

| Recipe | equipment (both runs) | alternative step | cook_minutes vs BA |
|---|---|---|---|
| Air fryer cauliflower | Air fryer, Oven ✓ | "No air fryer? Bake … on an oiled sheet at 425°F, turning once, … 25–30 minutes." ✓ ✓ | 45 / 45 vs 30 ~ (was 35 in test 1) |
| Slow cooker pork | Slow cooker, Stovetop ✓ | "No slow cooker? … covered pot … bare simmer until fork-tender, about 3–4 hours." ✓ ✓ | 505 / 500 vs 510 ✓ |
| Instant Pot lamb | Pressure cooker, Stovetop ✓ | run 1 put "No pressure cooker? …" at the end of a serving step ✗; run 2 gave it its own step ✓ | 65 / 65 vs 45 ~ (includes coming to pressure and release) |

Equipment was identical between runs on all three. Code catches the one miss: the "No pressure cooker?"
check would fail and the recipe would get its second read. Alternatively, code could find that sentence
in the last step and split it off into a step of its own, with no second read needed.

The cauliflower's cook time rose from 35 to 45 minutes once the alternative step was added. The
prompt says times are for the appliance, so keep an eye on it in the next batch.

## Re-test: method fidelity (v8.1, 2026-12-20)

**The first grading was wrong.** The user read the methods against the recipes and failed them: the
dal boiled the legumes without boiling the water first and lost "drizzle with 1 Tbsp. heavy cream";
the stir-fry lost cutting the steak into cubes before the cornstarch; the Panang curry lost the
cutting step and the peanut butter; the Caesar lost ingredients and their order. A mechanical check
of the first runs agreed: they kept **3% of the amounts** in the author's steps, 81% of the times and
21% of the sizes.

**Two causes:**
1. **The source file pairs some directions with another version's ingredient list.** The stir-fry's
   lines say "1 lb. rib eye, thinly sliced" and oyster sauce; its directions say "1½ lb. rib-eye, cut
   into 1-inch cubes" and dark soy sauce. The Panang curry, the Caesar and the shakshuka are the same.
   The prompt said "name no food that isn't in your ingredients", so the AI followed the wrong list
   and dropped what the directions said. In the file, 88 of the 1,342 recipes whose steps restate
   their amounts (about 7%) are clearly mismatched; the other ~6,800 can't be checked this way.
2. **The prompt told the AI to shorten:** 4–12 steps, about 120 characters each, "condense: merge
   small steps", "leave out amounts the ingredient list already gives", and no run over 8 of the
   author's words.

**What changed in the prompt (v8.1):**
- The directions are the recipe; the job is to reword them, never to shorten them. One step for each
  author step, in order (splitting allowed, merging and moving not). Every action in the author's
  order, every prep cut, every ingredient when the author adds it with every amount the step gives
  (both Diamond Crystal and Morton), every temperature, heat, pan and size, time, cue and tip that
  changes the result. Only stories, links, editor's notes and storage notes are left out. No length
  limits. A last self-check against each author step, and a worked example of a right and a wrong step.
- New field **lists_agree**: when the directions disagree with the ingredient lines, the ingredient
  list is built from the directions and the card is flagged for review.
- Code checks (section 4): fewer steps than the author, an ingredient no step uses, or an amount,
  temperature, time or size in the directions missing from the method sends the recipe for its second
  read. The copy check now counts only copied **prose**: amounts, units and ingredient names break a
  run, because the method must keep them.

**Results** (same 10 recipes, run twice, graded mechanically against the author's directions):

| | v8 (first test) | v8.1 |
|---|---|---|
| Amounts in the author's steps kept | 5 of 152 (3%) | 138 of 152 (91%) |
| Times kept | 81% | 100% |
| Temperatures kept | 100% | 100% |
| Sizes ("1-inch cubes", "3-inch hole") kept | 21% | 100% |
| Ingredients used in some step | 95% | 100% |
| Steps at least as many as the author's | some merged | 10 of 10, both runs |
| Mismatched ingredient lists caught (lists_agree false) | 0 | 4 of 4 (stir-fry, Panang, Caesar, shakshuka), both runs |
| Steps a 12-word prose copy check would flag | n/a | 0 of 91 |
| Output tokens per request of 10 | ~8,800 | ~10,500 |

All 14 missing amounts are in the dal, the same in both runs. Sent alone (as its second read would
send it), the dal came back with 10 of 10 amounts in both runs. The code check catches this.

Small faults left: the stir-fry's "8 finger hot peppers, sliced 1 inch thick" became "8 sliced 1-inch
pieces", and its "one 2-inch piece of ginger" was counted as 2 pieces in the ingredient list.

**Along the way:** in two earlier v8.1 drafts, amounts came and went between runs of the same
request. The runs that dropped them were the ones where the model reasoned least (~850 reasoning
tokens, against ~1,900). The worked example fixed it; the code check is the safety net.

**Trade-off to know about:** with every amount, cue and action kept, the rewrites are close
paraphrases of the author's steps. No sentence is pasted in, and no prose run is 12 words or longer.

**Keywords** are not in the AI's answer: the app stores the source's keywords as they are on the card
(`keywords` column) and turns them into search tags. Up to 20 are sent to the AI to help it choose
meal types and course.
