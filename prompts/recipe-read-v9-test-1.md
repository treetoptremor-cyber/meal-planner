# Recipe read v9: first test batch (2026-12-20)

This tested the first v9 prompt. The revised prompt is tested in [test 2](recipe-read-v9-test-2.md).

10 recipes from the Bon Appétit file that no earlier test used, prompt [v9](recipe-read-v9.md), run
twice. One request of 10, the configured OpenAI model. As in the v8 tests, all 10 give a total time,
and times, category and cuisine were left out of the request to test how well the gaps are filled.

**Recipes** (file lines): 4846 Sausage Sheet-Pan Dinner · 813 Dark and Stormy–Braised Pot Roast ·
387 Caramelized Pork and Cucumber Stir-Fry · 159 Beef Stroganoff · 358 Cabbage and Burrata Salad With
Spicy Tahini · 96 BA's Best Baked Ziti · 12 Adana-Style Kebabs · 133 Best Risotto (directions in the
author's voice, so `rewrite: true`) · 18 Air-Fryer Chicken Tikka · 385 Caramelized Onion and Spinach
Quiche

## Results

| | v8.1 (tuned on its 10) | v9 (10 unseen) |
|---|---|---|
| Steps the cook sees | AI rewrite | the author's, as written (9 of 10); AI rewrite for the risotto |
| Steps lost or reworded on the 9 shown as written | n/a | none, by construction |
| Answers the schema rejected | 0 | 0 |
| Planner fields identical between runs | n/a | 142 of 170 (84%) |
| Output tokens per request of 10 | ~10,500 | 7,900–8,400 |
| Time per request | 52–66 s | 42–45 s |

For the whole file that is about 6.7M output tokens, against about 8.6M for v8.1.

**Code cleanup.** 4 of the 10 had an editor's note at the end of a step (publication dates, "head
this way for more of our best … recipes →"). All were removed; nothing else was touched.

**Blurbs.** 20 of 20 passed every check: 47–62 words, no banned words, no amounts or temperatures, no
run of 12+ words from the directions. Read in full: all are accurate to their recipe, name only its
ingredients, and stay off history and claims. They lean toward listing ingredients; a later tweak
could ask for fewer ingredients and more of what it is like to eat.

**Rewrite (risotto).** The core recipe kept **16 of 16** amounts and times, in the author's order,
with every cue ("translucent around the edges", the glassy sound of the rice, ¾-cup additions, 2–3
minutes each). No prose run of 12+ words. The author's last step goes on, after "here are a few
options we love", to 2,700 characters of optional topping variations (sugar snap peas, mushrooms and
so on). The rewrite left those out with the author's voice, so 11 of their amounts and times are not
on the card. **Open question for the user:** keep optional variations, as extra steps or a separate
"Variations" part, or leave them out.

**Appliance rule.** The air-fryer tikka got `Air fryer, Oven` and an `alternative` both times:
"No air fryer? Roast the chicken on an oiled sheet … 400°F, turning once, … 25–30 minutes."

**Lists agree.** All 10 came back `lists_agree: true`, correctly. The Beef Stroganoff looked mismatched
to the mechanical check (its steps don't restate amounts), but its lists match; the AI was right.
So the earlier "88 mismatched recipes" is an upper bound. **(Corrected 2026-12-22: it was far too low.
About 1 recipe in 8 has the wrong list; see [test 2](recipe-read-v9-test-2.md).)** Catching real mismatches was shown in the
v8.1 test (4 of 4).

## Times against Bon Appétit's own

| Recipe | BA | v9 (run 1 / 2) | Verdict |
|---|---|---|---|
| Sausage sheet-pan | 25 min | 25 / 35 | ✓ / ~ |
| Pot roast | 4 h 45 | 300 | ✓ |
| Pork and cucumber stir-fry | 45 min | 30 / 40 | ~ |
| Beef stroganoff | 40 min | 45 | ✓ |
| Cabbage and burrata salad | 15 min | 15 | ✓ |
| Baked ziti | 1 h 10 | 100 / 95 | ~ the author's steps add up to about 90–100 |
| Adana kebabs | 1 h 15 | 40 / 50 | ~ a 15-minute chill plus grilling; BA counts prep generously |
| Risotto | 1 h | 55 / 60 | ✓ |
| Chicken tikka | 45 min | 40 / 45 | ✓ |
| Quiche | 2 h | 150 + 180 ahead / 180 + 120 ahead | run 2 ✓ (2-hour dough chill ahead); run 1 over-counted the chill |

## Problems found

| Recipe | Field | Run 1 / Run 2 | Note |
|---|---|---|---|
| Baked ziti | equipment | Blender, Oven, Stovetop / Oven, Stovetop | ✗ run 1: the author crushes the tomatoes by hand |
| Quiche | ahead_minutes | 180 / 120 | ✗ run 1: the dough chills "at least 2 hours" |
| Sausage sheet-pan | heat | mild / none | ~ "sweet or spicy Italian sausage": either is defensible |
| several | flavours, weight, packs_well | borderline flips | soft scores, as in earlier tests |
| Stroganoff | cuisine | none / Russian | dish with a debatable home |
| Risotto | method | variations left out | open question above |

## Checking

Graded with scripts kept in the session scratchpad: field-by-field comparison of the two runs, blurb
checks (length, banned words, amounts, copied runs), and for the rewrite the v8.1 completeness check
(every amount, time, temperature and size in the author's steps must appear).
