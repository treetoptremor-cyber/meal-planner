// Telling when two names mean the same food, which aisle it is in, and which ingredient is
// a meal's main protein. None of this is used for hard rules: see household/match.ts.
import { normalizeIngredientName } from "@/lib/cache/normalize";
import type { Category } from "@/lib/pantry/types";

/** Words that don't change which food to buy. */
const DESCRIPTORS = new Set(
  "baby boneless canned chopped cooked diced dried fresh freshly frozen grated large lean medium minced organic plain raw ripe shredded skinless sliced small uncooked whole".split(
    " ",
  ),
);

const SPICES = "allspice|black pepper|cardamom|cinnamon|clove|coriander|cumin|ginger|nutmeg|paprika|turmeric";

const REWRITES: [RegExp, string][] = [
  [/\bextra virgin\b/, ""],
  [/\b(?:bone in|skin on)\b/, ""],
  [new RegExp(`\\bground (${SPICES})\\b`), "$1"],
  [/\bgarbanzo(?: bean)?\b/, "chickpea"],
  [/\b(?:scallion|spring onion)\b/, "green onion"],
  [/\bcoriander leaf\b/, "cilantro"],
  [/\b(?:kosher|sea|table) salt\b/, "salt"],
  [/\b(?:red|green|yellow|orange) bell pepper\b/, "bell pepper"],
  [/\b(?:yellow|brown|white) onion\b/, "onion"],
  [/\bwhite rice\b/, "rice"],
  [/\b(?:curly|lacinato|tuscan) kale\b/, "kale"],
  [/\b(?:garlic clove|clove garlic)\b/, "garlic"],
  [/\begg (?:white|yolk)\b/, "egg"],
  [/^pepper$/, "black pepper"],
];

/** "Fresh Baby Spinach, chopped" -> "spinach". */
export function foodKey(name: string): string {
  const base = normalizeIngredientName(name.replace(/\([^)]*\)/g, " ").split(",")[0].replace(/-/g, " "));
  const rewritten = REWRITES.reduce((text, [pattern, replacement]) => text.replace(pattern, replacement), base)
    .replace(/\s+/g, " ")
    .trim();
  const kept = rewritten.split(" ").filter((word) => !DESCRIPTORS.has(word));
  return kept.length ? kept.join(" ") : base;
}

/** Nobody shops for these. */
export const isWater = (name: string) => /^(?:(?:hot|cold|warm|boiling|tap|iced?) )?(?:water|ice)$/.test(foodKey(name));

// First match wins, so the more specific wording comes first.
const SECTIONS: [Category, RegExp][] = [
  ["frozen", /\bfrozen\b/],
  ["canned_jarred", /\b(?:canned|can of|jarred|broth|stock|bouillon|tomato (?:sauce|paste|puree)|passata|coconut (?:milk|cream)|peanut butter|butter bean|jam|olive(?! oil)|caper|salsa|chickpea|black bean|kidney bean|pinto bean|cannellini)\b/],
  ["spices", /\b(?:salt|black pepper|peppercorn|cumin|paprika|oregano|cinnamon|turmeric|nutmeg|cardamom|allspice|coriander|seasoning|spice|powder|flake|bay leaf|thyme|za'atar|masala)\b/],
  ["oils_condiments", /\b(?:oil|vinegar|sauce|mustard|mayonnaise|mayo|ketchup|dressing|paste|honey|syrup|tahini|miso|sriracha|pesto|hummus)\b/],
  ["dairy_eggs", /\b(?:milk|cheese|yogurt|yoghurt|butter(?! lettuce)|cream|egg(?! noodle)|parmesan|mozzarella|cheddar|feta|ricotta|paneer|ghee)\b/],
  ["meat_seafood", /\b(?:chicken|beef|pork|turkey|lamb|steak|sausage|bacon|ham|salmon|tuna|cod|fish|shrimp|prawn|crab|scallop|mussel)\b/],
  ["bakery", /\b(?:bread|tortilla|pita|bun|naan|bagel|baguette|roll|wrap)\b/],
  ["grains_pasta", /\b(?:rice|pasta|noodle|spaghetti|penne|quinoa|oat|flour|lentil|couscous|bulgur|farro|barley|polenta|orzo|macaroni)\b/],
  ["snacks", /\b(?:chip|cracker|chocolate|cookie|nut|almond|cashew|peanut|walnut|raisin)\b/],
  ["drinks", /\b(?:juice|coffee|tea|soda|wine|beer)\b/],
  [
    "produce",
    /\b(?:apple|avocado|banana|basil|bean|beansprout|beet|berry|bok choy|broccoli|cabbage|carrot|cauliflower|celery|cilantro|corn|cucumber|dill|eggplant|garlic|ginger|grape|green|herb|kale|leek|lemon|lettuce|lime|mango|mint|mushroom|onion|orange|parsley|pea|pepper|pineapple|potato|pumpkin|radish|rocket|arugula|scallion|shallot|spinach|squash|tofu|tomato|zucchini)\b/,
  ],
];

export function sectionOf(name: string): Category {
  const text = normalizeIngredientName(name.replace(/-/g, " "));
  return SECTIONS.find(([, pattern]) => pattern.test(text))?.[0] ?? "other";
}

const PROTEINS: [string, RegExp][] = [
  ["chicken", /\bchicken\b/],
  ["turkey", /\bturkey\b/],
  ["beef", /\b(?:beef|steak|brisket|sirloin)\b/],
  ["pork", /\b(?:pork|bacon|ham|sausage|prosciutto|chorizo)\b/],
  ["lamb", /\blamb\b/],
  ["fish", /\b(?:salmon|tuna|cod|tilapia|halibut|trout|sardine|mackerel|haddock|fish)\b/],
  ["shellfish", /\b(?:shrimp|prawn|scallop|crab|lobster|mussel|clam)\b/],
  ["tofu", /\b(?:tofu|tempeh|seitan)\b/],
  ["chickpea", /\b(?:chickpea|garbanzo)\b/],
  ["lentil", /\blentil\b/],
  ["beans", /\b(?:black|kidney|pinto|cannellini|white|navy) bean\b|\bedamame\b/],
  ["egg", /\begg\b(?! noodle)/],
  ["cheese", /\b(?:paneer|halloumi)\b/],
];

/** The protein there is most of, or null. */
export function mainProtein(ingredients: readonly { name: string; grams: number | null }[]): string | null {
  let best: string | null = null;
  let most = -1;
  for (const { name, grams } of ingredients) {
    // Stocks and sauces flavor a dish; they aren't what it is made of.
    if (/\b(?:broth|stock|sauce|bouillon|paste)\b/i.test(name)) continue;
    const text = normalizeIngredientName(name);
    const found = PROTEINS.find(([, pattern]) => pattern.test(text))?.[0];
    if (found && (grams ?? 0) > most) {
      best = found;
      most = grams ?? 0;
    }
  }
  return best;
}
