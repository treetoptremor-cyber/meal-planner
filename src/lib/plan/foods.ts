// Telling when two names mean the same food, which aisle it is in, and which ingredient is
// a meal's main protein. None of this is used for hard rules: see household/match.ts.
import { normalizeIngredientName } from "@/lib/cache/normalize";
import type { Category, Unit } from "@/lib/pantry/types";
import { PREP_TABLE } from "@/lib/prep/table";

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

// Vegetables are left out of both: matching them is the pantry's ordinary business.
const STORE_CUPBOARD = PREP_TABLE.filter((row) => ["grain", "legume", "stock", "dressing"].includes(row.kind));

/** Other names the prep table gives for the very same food. */
const ALIASES = new Map(
  [...STORE_CUPBOARD, ...PREP_TABLE.filter((row) => row.kind === "protein")].flatMap((row) =>
    (row.aliases ?? []).map((alias) => [foodKey(alias), foodKey(row.name)] as const),
  ),
);
const TABLE_FOODS = new Set(STORE_CUPBOARD.map((row) => foodKey(row.name)));

/**
 * The key the pantry, the shopping list and prep match on: `foodKey`, with broth and stock
 * as one thing, words that only say it was made earlier dropped, and the table's aliases.
 */
export function matchKey(name: string): string {
  let key = foodKey(name).replace(/\b(?:home ?made|leftover|prepped) /g, "").replace(/\bbroth\b/g, "stock");
  if (/\bstock$/.test(key)) key = key.replace(/\b(?:(?:low|reduced|no) (?:sodium|salt)|unsalted|bone(?= stock)) /g, "");
  const plain = key.replace(/^(?:dry|steamed|boiled|precooked|prepared) /, "");
  if (TABLE_FOODS.has(ALIASES.get(plain) ?? plain)) key = plain;
  return ALIASES.get(key) ?? key;
}

/** Whether an amount is weighed dry or raw, or as it is eaten. Cooked weight is not dry weight. */
export type Form = "dry" | "cooked" | "canned";

// "par-boiled" rice is sold dry, so "boiled" after "par" doesn't count.
const COOKED = /\b(?:cooked|precooked|leftover|prepped|prepared|steamed|(?<!\bpar[- ])boiled)\b/i;
// A container named in the wording counts: "can of black beans", "chickpeas (15 oz can)".
const CANNED = /\b(?:canned|tinned|jarred|cans?|tins?|jars? of)\b/i;
/** Wording that says the food is dry or raw, whatever it is stored in. */
const DRY = /\b(?:dried|dry|uncooked|raw)\b/i;

/**
 * A first guess at the form of an amount, from its name and unit. It only sets where the
 * "Already cooked" switch starts on Made it; whatever the user chooses there is what counts.
 *
 * `query`, the search text kept for nutrition, says which weight was meant when the name
 * doesn't: "chickpeas" searched as "chickpeas canned" is weighed out of the can.
 */
export function formOf(name: string, unit: Unit | null = null, query = ""): Form {
  // A name that says dried, dry or raw stays dry whatever it is stored in: a jar of dried beans.
  if (DRY.test(name) && !COOKED.test(name)) return "dry";
  if (CANNED.test(name)) return "canned";
  if (COOKED.test(name)) return "cooked";
  if (unit === "can" || unit === "jar") return "canned";
  if (CANNED.test(query)) return "canned";
  return COOKED.test(query) ? "cooked" : "dry";
}

/** "Cooked brown rice" -> "brown rice": what to buy to make it. */
export const dryName = (name: string) =>
  name
    .replace(/\([^)]*\b(?:cans?|tins?|jars?)\)/gi, " ")
    .replace(new RegExp(`${COOKED.source}|${CANNED.source}`, "gi"), " ")
    .replace(/\s+/g, " ")
    .trim() || name;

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
