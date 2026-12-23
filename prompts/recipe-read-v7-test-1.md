# Recipe read v7: first test batch (2026-12-18)

10 recipes from `bon-appetit-recipes.jsonl`, one request each run (the import's real batch size), sent
to the configured OpenAI model with Structured Outputs. Each prompt version was run twice to check
consistency. The AI never saw any directions: the file has none, and only the import's fields were sent.

**Recipes** (file line numbers): 69 Sheet-Pan Chicken and Potatoes With Lots of Lemon · 59 Dal Makhani ·
51 Gochujang Chicken Stir-Fry · 1 Weeknight Panang Chicken Curry · 16 No-Mayo Tuna Salad ·
63 Smoky Orange Chicken Thighs · 48 Orecchiette With Fresh Corn Alfredo · 57 Tiny Tomato Galettes ·
221 Oven-Fried Chicken with Potato Wedges and Green Sauce · 202 Zucchini Frittata

## Results

| | v7 | v7.1 |
|---|---|---|
| Fields identical between the two runs | 104 of 120 (87%) | 121 of 130 (93%) |
| Heat changed between runs | 6 of 10 | 1 of 10 |
| Flavours changed between runs | 3 of 10 | 0 of 10 |
| Answers the schema rejected | 0 | 0 |
| Flavours dropped by the evidence check | 0 | 0 |
| Time per request | ~46 s | ~42 s |
| Output tokens per request | ~7,900 | ~7,500 |

**What v7.1 fixed:**
- **Heat:** "mild" had included black-pepper warmth, so almost anything could be mild. Now only a
  chilli ingredient counts, the AI names it (heat_evidence), and "when torn, the milder one".
- **Flavours:** the evidence check stopped made-up causes but not trivial ones (a squeeze of lime made
  a pasta "tangy"). The "would someone name this taste first?" test settled all three that flipped.
- **Blender:** a hand-chopped green sauce no longer needs a blender, so a household without one isn't
  wrongly denied the recipe.
- **Time:** Dal Makhani's 8-hour soak was counted as 11 hours of cooking. Now it is 180 minutes on the
  day plus ahead_minutes 480, which the planner can treat as "start the night before".

**Method:** 9 of 10 are cookable from the steps and the ingredient list without opening the source.
The oven-fried chicken's bake step gives no time.

## Still wobbling (v7.1)

| Recipe | Field | Run 1 / Run 2 | Verdict |
|---|---|---|---|
| Dal Makhani | dish_type | curry / stew | needs an example: dal is a curry |
| Smoky Orange Chicken | heat | mild / spicy | borderline either way (chipotle in adobo) |
| No-Mayo Tuna Salad | seasons | year-round / summer | should be year-round |
| Tiny Tomato Galettes | ahead_minutes | 30 / 60 | source only says "plus chilling"; either is fine |
| Oven-Fried Chicken | difficulty | 2 / 1 | 1 is right ("when torn, lower" not always followed) |
| Zucchini Frittata | equipment | stovetop / stovetop + oven | each run's method matched its equipment; fine |
| several | hands_on_minutes | ±5–10 minutes | fine for a soft score |

## Suggested v7.2 tweaks (not yet run)

1. dish_type examples: "dal, chana masala and other spiced lentil or bean dishes are curry".
2. method: "Every step that bakes, roasts or simmers says roughly how long."
3. seasons: "When torn, year-round."
