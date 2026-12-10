// The ingredient filter, in both directions: lines that must be kept and steps that must be
// dropped, whatever verb they use. Every line here was written for this project.
import { describe, expect, it } from "vitest";
import { ingredientText, listedIngredient } from "@/lib/adapters/fetcher/ingredient-text";
import { sanitizePage } from "@/lib/adapters/fetcher/sanitize";

const KEEP = [
  // Amounts and units, including foods and brands the word list doesn't know.
  "200g wheat noodles",
  "1 1/2 cups all-purpose flour",
  "1 (15-ounce) can chickpeas, drained and rinsed",
  "2 x 400g tins chopped tomatoes",
  "2 tbsp doubanjiang",
  "1 cup Kewpie mayonnaise",
  "1 can Ro-Tel",
  "1 sheet puff pastry, thawed",
  // Counts and descriptions.
  "1 onion, finely chopped",
  "1 red bell pepper, thinly sliced",
  "4 bone-in, skin-on chicken thighs",
  "12 large shrimp, peeled and deveined, tails on",
  "1 lb boneless, skinless chicken thighs, cut into 1-inch pieces",
  "1 stick unsalted butter, at room temperature",
  "Potatoes - 2 lb",
  "Flour (200 g)",
  // No amount.
  "Salt and freshly ground black pepper, to taste",
  "Fresh basil, to serve",
  "Olive oil, for frying",
  "Oil for the pan",
  "Juice of 1 lemon",
  "Zest and juice of 2 limes",
  "Lime wedges, for serving",
  "Neutral oil such as canola or grapeseed",
  "Sun-dried tomatoes packed in oil",
  "Cooked white rice or noodles, for serving",
  "Roast beef",
  "Brown sugar",
  "Warm water",
  "Butter lettuce",
  "Cream cheese",
  "Egg noodles",
  "Flour tortillas",
  "Pico de gallo",
  "Everything bagel seasoning",
  "Gochujang",
  "Pesto",
];

const DROP = [
  // Verbs no list of cooking words has to know.
  "Julienne carrots",
  "Sizzle garlic in oil",
  "Pour over noodles",
  "Toss with soy",
  "Wilt kale",
  "Render pancetta",
  "Blitz sauce",
  "Smoosh avocado",
  "Bash lemongrass",
  "Zap tortillas",
  "Skewer shrimp",
  "Pound chicken flat",
  "Finely chop onion",
  "Garlic goes in",
  "Onions soften",
  "Noodles next",
  "Garlic first",
  "Off the heat",
  "Oven to 400",
  "Chuck it all in",
  // Words that are both a food and an order.
  "Butter pan",
  "Oil grill grates",
  "Flour work surface",
  "Cream butter and sugar",
  "Mash potatoes",
  "Toast buns",
  "Cube bread",
  "Roll dough",
  "Brown beef",
  "Salt the water",
  "Season chicken",
  // Numbered, timed and amount-led steps.
  "2 Pile aromatics",
  "3 Julienne carrots",
  "4 - Toss noodles",
  "30 sec fry spices",
  "1 cup rice cooks covered",
  "3 cloves garlic smash well",
  "2 sheets nori toast briefly",
  "2 tbsp butter melts in pan",
  // Video chapters.
  "0:20 Pile aromatics on noodles",
  "02:30 Fry aromatics in oil",
  "(0:45) Smash garlic",
  "[1:05] Pour hot oil",
  "Pile aromatics 0:20",
  "Pour oil - 1:05",
  "Course: chop onions and fry",
  "Makes 2 sizzle garlic",
];

const inList = (line: string) => ingredientText(`Ingredients\n2 eggs\n${line}`).text.split("\n").slice(2).join("\n");

describe("lines in an ingredient list", () => {
  it.each(KEEP)("keeps %s", (line) => {
    expect(inList(line)).toBe(line);
    expect(listedIngredient(line)).toEqual({ text: line, trimmed: false });
  });

  it.each(DROP)("drops %s", (line) => {
    expect(inList(line)).toBe("");
    expect(listedIngredient(line)).toBeNull();
  });

  it.each([
    ["2 lb potatoes, peel and boil", "2 lb potatoes"],
    ["1 lb beef, brown in a skillet", "1 lb beef"],
    ["1 onion (sweat it in butter)", "1 onion"],
    ["Tofu, press, cube, fry", "Tofu"],
    ["Garlic - fry first", "Garlic"],
  ])("keeps only the food of %s, and says the list isn't whole", (line, food) => {
    expect(inList(line)).toBe(food);
    expect(listedIngredient(line)).toEqual({ text: food, trimmed: true });
    expect(ingredientText(`Ingredients\n${line}`).partial).toBe(true);
  });

  it("carries on past an item it doesn't recognise", () => {
    const read = ingredientText("Ingredients\n2 eggs\nGrandma's secret blend\nFresh basil\n1 cup oats");
    expect(read).toEqual({ text: "Ingredients\n2 eggs\nFresh basil\n1 cup oats", partial: true });
  });
});

describe("video chapters", () => {
  it("skips a chapter list, with or without times, and reads the list after it", () => {
    const read = ingredientText("CHAPTERS 👇\nIntro\nSizzle garlic\nGarlic and oil\n\nWhat you need\n1 cup rice");
    expect(read.text).toBe("Ingredients\n1 cup rice");
  });
});

describe("headings and bullets with symbols", () => {
  it("reads a list under a decorated heading, and none of the steps after it", () => {
    const read = ingredientText(
      "🛒 INGREDIENTS (serves 2)\n→ 200g udon\n✅ Chili crisp\n• Spring onion, to finish\n\n👩‍🍳 HOW WE DO IT\n→ Loosen the paste\n🔥 Dunk noodles",
    );
    expect(read.text).toBe("Ingredients\n200g udon\nChili crisp\nSpring onion, to finish");
  });
});

describe("tags in a page's recipe data", () => {
  it("drops steps written as keywords, cuisine, category or yield", () => {
    const data = {
      "@type": "Recipe",
      recipeIngredient: ["2 eggs"],
      keywords: "chop onions, fry garlic, julienne carrots, weeknight dinner, stir fry, one pot, kid friendly",
      recipeCategory: ["Main Course", "Whisk sauce"],
      recipeCuisine: ["Tex Mex", "Boil pasta"],
      recipeYield: "Bake 25",
    };
    const page = sanitizePage(
      "https://x.example.com/",
      "https://x.example.com/",
      `<script type="application/ld+json">${JSON.stringify(data)}</script>`,
    );
    expect(page.recipes[0]).toMatchObject({
      keywords: ["weeknight dinner", "stir fry", "one pot", "kid friendly"],
      category: ["Main Course"],
      cuisine: ["Tex Mex"],
      yield: undefined,
    });
  });
});
