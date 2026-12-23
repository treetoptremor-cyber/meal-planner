# Recipe read v7.2: second test batch (2026-12-18)

10 recipes not used in the first batch, prompt v7.2, run twice. The same setup as
[test 1](recipe-read-v7-test-1.md): one request of 10, the configured OpenAI model, no directions sent.

**Recipes** (file line numbers): 29 Tteokbokki · 47 Ratatouille · 58 Homemade Bagels · 45 Sacha Beef ·
49 Paella de Pollo con Verduras · 30 Weeknight Pumpkin Chili · 97 Shrimp Tacos with Pineapple ·
54 Spicy Cod and Potato Chowder · 185 Blissed-Out Crispy Cheesy Broccoli Gratin ·
234 Potato, Anchovy, and Jarlsberg Pita Pizza

## Results

| | Test 1, v7.1 (tuned on these) | Test 2, v7.2 (new recipes) |
|---|---|---|
| Fields identical between the two runs | 121 of 130 (93%) | 115 of 130 (88%) |
| Answers the schema rejected | 0 | 0 |
| Method cookable without the source | 9 of 10 | 10 of 10 |
| Time per request | ~42 s | 40–54 s |
| Output tokens per request | ~7,500 | 6,900–10,000 |

The drop is expected: these are new recipes, picked to be harder (bagels, tteokbokki, a spicy chowder).

**What held up:**
- **v7.2's changes worked.** Chili came back as stew and paella as a rice dish both times, and every
  cooking step carried a time or a doneness cue.
- **ahead_minutes** was right and consistent: Sacha Beef 120 (marinating), bagels 720 (overnight chill).
- **Dish type, equipment, difficulty and heat** were consistent on 7–9 of 10 each.
- **Course:** the gratin was correctly a side, the bagels bread.

## Problems found

| Recipe | Field | Run 1 / Run 2 | Cause | Fix |
|---|---|---|---|---|
| Tteokbokki | flavours | smoky (dried anchovies) / none | the evidence is a real ingredient, but not smoked | code checks evidence against a word list per flavour |
| Spicy Cod Chowder | heat | spicy / mild | ignored "spicy in the title" | code: "spicy" or "fiery" in the title → spicy |
| Shrimp Tacos | equipment | Grill / Stovetop | the method says "broil or grill" | prompt: a grill swaps for the broiler or a grill pan |
| Spicy Cod Chowder | seasons | spring + winter / spring | no clear season | see below |
| Sacha Beef, Paella | method | one step of 123 / 131 characters | over the 120 limit | see below |
| Homemade Bagels | difficulty | 3 / 2 | dough from scratch should be 3 | none; rare |
| Tteokbokki | dish_type | noodles / other | rice cakes fit nothing | "other" is fine |
| Chowder, Pita Pizza | weight | medium vs hearty | borderline dishes | none; soft score |
| several | hands_on, cook_minutes | ±5–10 min (bagels 60 / 120) | estimates | none; soft score |

## Recommendations for v7.3

1. **Check flavour evidence against word lists in code.** Each flavour has a small family of causes
   (smoky: smoked, chipotle, bacon, grill…; tangy: vinegar, lemon, lime, tamarind, yogurt, pickle,
   capers…). Evidence outside its family is dropped. The current check only proves the ingredient
   exists, which let "smoky (dried anchovies)" through.
2. **"Spicy" or "fiery" in the title sets heat to spicy in code.** ("Hot" is left out: "hot honey" and
   "hot dog" exist.)
3. **Grill swaps to the broiler or a grill pan,** so Grill is almost never required. Equipment is a
   hard rule, and a wrong Grill hides the recipe from most households.
4. **Steps: the prompt asks for 120 characters, code accepts up to 160.** Dropping one step from the
   middle breaks the method. Over 160, drop the whole method and keep the link instead.
5. **Drop seasons from the AI read.** It was the least consistent field in both tests (tuna salad,
   frittata, chowder) and the least important (a slight boost). Code can do it better with no AI:
   in-season produce from the produce calendar we already planned, plus a rule that soups, stews and
   hearty dishes get a slight boost in cold months and salads and light dishes in warm ones.

## Re-run with v7.3 (2026-12-19)

Seasons removed, the grill swap added, and the new code checks (flavour families, "spicy" in the
title, steps up to 160 characters) applied. Same 10 recipes, run twice.

| | v7.2 | v7.3 |
|---|---|---|
| Fields the AI answered the same both runs | 115 of 130 (88%) | 111 of 120 (92.5%) |
| The same after code's checks, as they would be stored | — | 113 of 120 (94%) |
| Methods dropped for a step over 160 characters | — | 0 |

The new code checks were also replayed on the first batch's v7.1 answers: they changed nothing there,
so the flavour families didn't drop any real flavour.

**Fixed:**
- **Grill:** the shrimp tacos no longer require a grill (stovetop in one run, oven in the other, both
  ordinary).
- **Flavours:** the families dropped two wrong "smoky" tags, from dried anchovies (v7.2) and from
  gochugaru (v7.3). Chilli flakes are heat, not smoke.
- **Heat:** "Spicy Cod and Potato Chowder" came back mild once again, and the title rule corrected it.

**Left as they are:**
- Homemade bagels are difficulty 2 in both runs, though "dough from scratch" is listed under 3.
  Consistent, and arguable for a confident cook.
- Equipment for the gratin is oven, or oven plus stovetop for melting the butter. Both are ordinary.
- packs_well and keeps_well wobble on tacos and chowder. These are v6 fields, not new ones.
- Time estimates are 5–30 minutes apart (bagels 90 / 120). Fine for a soft score.
