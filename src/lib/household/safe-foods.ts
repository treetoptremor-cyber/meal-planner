// Foods whose names contain a blocked word but are not that food ("coconut milk" has no
// milk). Each entry clears only the listed words, only for the listed rules, so a coconut
// rule still blocks coconut milk. Terms are never removed from a rule's list.
// Every entry lets something through, so only certain cases belong here.

import { STARTER_TERMS } from "./starter-terms";

const list = (text: string) => text.split(",").map((term) => term.trim()).filter(Boolean);

const DAIRY_RULES = ["milk", "vegan"];
const EGG_RULES = ["egg", "vegan"];
const WHEAT_RULES = ["wheat", "gluten-free"];
const ALCOHOL_RULES = ["alcohol-free"];
const NUT_RULES = ["tree nut", "peanut"];
const MEAT_RULES = ["vegetarian", "vegan", "pescatarian", "pork-free", "beef-free", "red-meat-free"];
const SEAFOOD_RULES = ["shellfish", "fish", "vegetarian", "vegan"];

export interface SafePhrase {
  rules: readonly string[];
  /** The blocked words these phrases don't contain after all. */
  clears: readonly string[];
  phrases: readonly string[];
}

export const SAFE_PHRASES: readonly SafePhrase[] = [
  {
    rules: DAIRY_RULES,
    clears: ["milk"],
    phrases: list(`coconut milk, almond milk, soy milk, soya milk, oat milk, rice milk, cashew milk, hemp milk,
      flax milk, pea milk, hazelnut milk, macadamia milk, nut milk, plant milk`),
  },
  {
    rules: DAIRY_RULES,
    clears: ["butter"],
    phrases: list(`peanut butter, almond butter, cashew butter, sunflower butter, sunflower seed butter,
      pumpkin seed butter, nut butter, seed butter, soy nut butter, cocoa butter, shea butter, apple butter,
      butter lettuce, butter bean`),
  },
  { rules: DAIRY_RULES, clears: ["cream"], phrases: list("coconut cream, cream of tartar") },
  { rules: DAIRY_RULES, clears: ["yogurt", "yoghurt"], phrases: list("coconut yogurt, soy yogurt, coconut yoghurt, soy yoghurt") },
  { rules: DAIRY_RULES, clears: ["curd"], phrases: list("bean curd") },
  { rules: EGG_RULES, clears: ["egg"], phrases: list("flax egg, chia egg, egg plant") },
  {
    rules: WHEAT_RULES,
    clears: ["noodle"],
    phrases: list(`rice noodle, glass noodle, cellophane noodle, mung bean noodle, sweet potato noodle,
      kelp noodle, shirataki noodle, zucchini noodle`),
  },
  { rules: WHEAT_RULES, clears: ["pasta"], phrases: list("rice pasta, corn pasta, chickpea pasta, lentil pasta") },
  {
    rules: WHEAT_RULES,
    clears: ["flour"],
    phrases: list(`rice flour, almond flour, coconut flour, chickpea flour, gram flour, corn flour, tapioca flour,
      potato flour, buckwheat flour, sorghum flour, oat flour, teff flour, cassava flour`),
  },
  { rules: WHEAT_RULES, clears: ["tortilla"], phrases: list("corn tortilla") },
  { rules: WHEAT_RULES, clears: ["cake"], phrases: list("rice cake") },
  { rules: [...WHEAT_RULES, ...ALCOHOL_RULES], clears: ["ale"], phrases: list("ginger ale") },
  { rules: [...WHEAT_RULES, ...ALCOHOL_RULES], clears: ["beer"], phrases: list("root beer") },
  {
    rules: ALCOHOL_RULES,
    clears: ["wine", "sherry", "champagne"],
    phrases: list(`wine vinegar, white wine vinegar, red wine vinegar, rice wine vinegar, sherry vinegar,
      champagne vinegar`),
  },
  { rules: NUT_RULES, clears: ["chestnut", "nut"], phrases: list("water chestnut") },
  {
    rules: SEAFOOD_RULES,
    clears: ["oyster", "lobster", "crab", "scallop"],
    phrases: list("oyster mushroom, lobster mushroom, crab apple, scallop squash"),
  },
  { rules: MEAT_RULES, clears: ["meat"], phrases: list("coconut meat, mushroom gravy, vegetable gravy, onion gravy") },
  { rules: MEAT_RULES, clears: ["beef"], phrases: list("beefsteak tomato, beef tomato") },
  { rules: MEAT_RULES, clears: ["hamburger", "hot dog"], phrases: list("hamburger bun, hot dog bun") },
];

export interface Qualifier {
  /** Said before a food to mean a version without the blocked thing: "gluten-free pasta". */
  phrases: readonly string[];
  rules: readonly string[];
  /** The words it can clear. Others in the same rule stay blocked. */
  family: readonly string[];
}

const { milk, egg, vegetarian, fish, shellfish, wheat, peanut, soy, sesame } = STARTER_TERMS;
const ANIMAL = [...vegetarian, ...milk, ...egg, "honey"];

export const QUALIFIERS: readonly Qualifier[] = [
  { phrases: ["gluten free"], rules: WHEAT_RULES, family: STARTER_TERMS["gluten-free"] },
  { phrases: ["wheat free"], rules: ["wheat"], family: wheat },
  { phrases: ["dairy free", "non dairy"], rules: DAIRY_RULES, family: milk },
  { phrases: ["egg free"], rules: EGG_RULES, family: egg },
  {
    phrases: ["vegan", "plant based"],
    rules: [...DAIRY_RULES, "egg", "fish", "shellfish", ...MEAT_RULES],
    family: ANIMAL,
  },
  { phrases: ["vegetarian", "meatless", "meat free"], rules: [...MEAT_RULES, "fish", "shellfish"], family: [...vegetarian, ...fish, ...shellfish] },
  { phrases: ["nut free", "peanut free"], rules: ["peanut"], family: peanut },
  { phrases: ["nut free", "tree nut free"], rules: ["tree nut"], family: STARTER_TERMS["tree nut"] },
  { phrases: ["soy free"], rules: ["soy"], family: soy },
  { phrases: ["sesame free"], rules: ["sesame"], family: sesame },
  { phrases: ["alcohol free", "non alcoholic"], rules: ALCOHOL_RULES, family: STARTER_TERMS["alcohol-free"] },
];

/** Words that can sit between a qualifier and the food: "gluten-free whole grain bread". */
export const BETWEEN_WORDS = list(
  "whole, grain, multi, all, purpose, plain, unsweetened, soft, hard, fresh, dried, ground, style, shredded, grated, sliced, cream, sour, firm, extra",
);

/** Blocked words that are also found glued to others: "buttermilk", "cheeseburger", "swordfish". */
export const COMPOUND_ROOTS = list(
  `milk, cheese, cream, butter, yogurt, egg, fish, meat, chicken, pork, beef, bacon, shrimp, prawn, crab, lobster,
  clam, mussel, oyster, squid, scallop, peanut, almond, walnut, cashew, pecan, pistachio, sesame, soy, wheat, flour, bread`,
);

/** Longer words that only look like they contain the blocked one. */
export const NOT_COMPOUNDS: Record<string, readonly string[]> = {
  butter: list("butternut, butterfly, butterflied, butterhead"),
  cream: ["creamy"],
  egg: list("eggplant, eggless"),
  meat: list("meaty, meatless"),
  crab: ["crabapple"],
  scallop: ["scalloped"],
  wheat: ["buckwheat"],
  flour: ["cornflour"],
  bread: list("breadfruit, sweetbread"),
  cheese: ["cheesecloth"],
  // For typed rules.
  apple: ["pineapple"],
  rice: ["licorice"],
  corn: list("acorn, peppercorn, unicorn, corned"),
};

/**
 * Other wording for a listed food, including dishes and pastes that are usually made with it.
 * Each applies only while its listed food is on the rule.
 */
export const ALSO_KNOWN: Record<string, readonly string[]> = {
  worcestershire: ["worcester sauce"],
  parmesan: ["parm", "parmigiano reggiano"],
  "soy sauce": ["soya sauce"],
  "fish sauce": ["nuoc cham"],
  mayonnaise: ["mayonaise"],
  peanut: ["pb2", "chili crisp", "chilli crisp"],
  nut: ["praline", "nougat", "granola"],
  satay: ["gado gado", "massaman"],
  "curry paste": ["tom yum paste", "laksa paste", "nam prik"],
  shellfish: ["crustacean", "mollusc", "mollusk", "frutti di mare"],
  seafood: ["bouillabaisse", "frutti di mare", "sea urchin"],
  snail: ["periwinkle", "conch"],
  gelatin: ["aspic", "isinglass", "gummy", "collagen"],
  meat: ["haggis", "black pudding", "bone marrow", "gravy", "bolognese sauce", "carbonara sauce", "goat curry"],
  pork: ["tonkotsu"],
  chicken: ["buffalo wing", "hot wing"],
};
