// Foods whose names contain a blocked word but are not that food ("coconut milk" has no
// milk). Each entry clears only the listed words, only for the listed rules, so a coconut
// rule still blocks coconut milk. Terms are never removed from a rule's list.
// Every entry lets something through, so only certain cases belong here, and each fails
// closed: unless it says otherwise, the words before it must be ones known not to change
// what the food is. "boar and beef meatballs" and "plain and rice flour" stay blocked.

import { STARTER_TERMS } from "./starter-terms";

const list = (text: string) => text.split(",").map((term) => term.trim()).filter(Boolean);

const DAIRY_RULES = ["milk", "vegan"];
const EGG_RULES = ["egg", "vegan"];
const WHEAT_RULES = ["wheat", "gluten-free"];
const ALCOHOL_RULES = ["alcohol-free"];
const NUT_RULES = ["tree nut", "peanut"];
const MEAT_RULES = ["vegetarian", "vegan", "pescatarian", "pork-free", "beef-free", "red-meat-free"];
const SEAFOOD_RULES = ["shellfish", "fish", "vegetarian", "vegan"];

/** The words that may surround a safe phrase, or a free-from label. */
export const CONTEXT = {
  // Amounts. Numbers need no listing.
  measures: list(`g, kg, mg, ml, cl, l, oz, lb, x, pound, ounce, gram, kilo, liter, litre, cup, tbsp, tbs, tsp,
    tablespoon, teaspoon, can, tin, jar, pack, packet, package, pkg, bag, box, tub, tray, punnet, bottle, carton,
    block, bunch, handful, pinch, dash, splash, drizzle, knob, slice, piece, serving, portion, clove, head, inch, cm,
    dozen, couple, few, one, two, three, four, five, six, eight, ten, twelve, a, an, the, some, your, more, extra`),
  // Size and state. For the exceptions that a cooking word would put in doubt.
  plain: list(`small, medium, large, big, jumbo, baby, fresh, frozen, ripe, organic, raw, whole, half, sliced,
    chopped, diced, shredded, red, green, yellow, white, purple, sweet, creamy, crispy, smoky, soft, canned, tinned,
    dried, drained, rinsed, young, mixed, salted, free range, hard boiled, soft boiled`),
  // What may stand before a dish named with its meat: "2 lb lean swedish beef meatballs".
  meat: list(`lean, ground, minced, spicy, mild, hot, mini, small, medium, large, big, jumbo, baby, swedish, italian,
    korean, thai, greek, spanish, mexican, indian, chinese, japanese, vietnamese, french, american, english, german,
    moroccan, turkish, asian, mediterranean, style, homemade, home made, store bought, shop bought, ready made,
    ready cooked, frozen, fresh, freshly, cooked, uncooked, precooked, raw, prepared, organic, grass fed, free range,
    pasture raised, all, whole, half, grilled, baked, fried, stir fried, roast, roasted, seared, smoked, braised,
    steamed, barbecued, bbq, marinated, glazed, seasoned, spiced, sliced, diced, chopped, shredded, crumbled, drained,
    quick, easy, simple, classic, juicy, tender, sticky, crispy, warm, cold, garlic, herb, teriyaki, low fat,
    reduced fat, full fat, gluten free, dairy free, non dairy, egg free, nut free, sugar free`),
  // Also before other foods: "light canned coconut milk", "wild mushroom pate".
  food: list(`light, lite, rich, smooth, crunchy, natural, pure, plain, unsweetened, sweetened, unsalted, smoky,
    thick, thin, wide, flat, long, short, soft, firm, silken, golden, brown, black, blue, dark, vanilla, chocolate,
    glutinous, wholemeal, wholegrain, whole grain, multigrain, toasted, dried, canned, tinned, jarred, rinsed, grated,
    wild, king, young, lump, dressed, picked, flaked, boneless, skinless, centre, center, cut, atlantic, pacific,
    alaskan, yellowfin, ahi, albacore, sockeye, sushi grade, line caught, shiitake, portobello, porcini, cremini,
    chestnut, button, buffalo, miso, sesame, soy, harissa, chipotle, cajun, tandoori, sriracha, ginger, lemon, lime,
    pepper, chilli, chili, curry, vegan, vegetarian, plant based, speculoos, diet, caramelized, caramelised,
    savoury, savory, hearty, favourite, favorite`),
  // "spaghetti with beef meatballs": what came before is a food of its own.
  connectors: ["with", "in", "on", "over", "of"],
  // Plants and proteins that never name a kind of milk, noodle or flour: "tomatoes and coconut milk".
  neutral: list(`tomato, onion, garlic, ginger, chilli, chili, pepper, spinach, kale, chickpea, lentil, bean, bamboo,
    pea, potato, carrot, broccoli, cauliflower, zucchini, courgette, eggplant, aubergine, mushroom, squash, pumpkin,
    cucumber, cabbage, lettuce, avocado, celery, leek, shallot, scallion, basil, mint, cilantro, coriander, parsley,
    herb, spice, lime, lemon, mango, banana, apple, berry, jelly, jam, rice, quinoa, corn, maize, coconut, almond,
    cashew, hazelnut, oat, soy, soya, hemp, flax, shoot, vegetable, veg, tofu, tempeh, chicken, turkey, duck, beef,
    pork, lamb, fish, salmon, tuna, prawn, shrimp, salt, sugar, water, oil, broth, stock, paste, sauce, curry,
    turmeric, cumin`),
  // Foods that are blocked or allowed on their own: "coconut milk and coconut cream".
  heads: list("milk, cream, butter, yogurt, yoghurt, cheese, noodle, flour, pasta"),
  allergens: list("egg, gluten, nut, peanut, soy, sesame, wheat, dairy, milk"),
  // "non-vegetarian chicken curry".
  negations: ["no", "non", "not", "never", "isnt", "arent"],
  // "chicken free from antibiotics" is chicken.
  notFree: ["range", "from", "of", "run", "roam", "roaming", "farmed", "raised", "reared", "flow", "flowing"],
  // Meats that name a mock food's flavour: "vegan chicken nuggets". Not "vegan bacon chicken".
  mockFlavours: list("chicken, beef, pork, turkey, duck, fish, meat"),
  // Listed words that may sit between a label and the food it is about: "gluten-free wheat bread".
  passthrough: list("wheat, flour, bread, pizza, oat, barley, rye, durum, spelt, malt, nut, soy, wine"),
  fleshBetween: ["ground", "style", "shredded", "sliced", "grated", "dried", "fresh"],
  // "dairy-free sour cream", "vegan cream cheese".
  dairyBetween: ["cream", "sour", "ice"],
  dairyFoods: ["cream", "cheese", "sourcream", "icecream"],
};

export interface SafePhrase {
  rules: readonly string[];
  /** The blocked words these phrases don't contain after all. */
  clears: readonly string[];
  phrases: readonly string[];
  /**
   * What may come before a phrase, back to the start or to a connector. The default is the
   * "food" words in CONTEXT and those above them. "any" is for a blocked word that only
   * describes the word after it ("kidney bean"), where nothing before can change that.
   */
  before?: "any" | "measure" | "plain" | "meat";
  /** Another food may come before, even joined by "and": a milk, a noodle, a flour. */
  mixes?: boolean;
  /** If given, the phrase must end there or go on with one of these. */
  then?: readonly string[];
  /** Words that, just before or after a phrase, mean it no longer says what the food is. */
  notAfter?: readonly string[];
  notThen?: readonly string[];
}

// A dish usually made with a forbidden meat, named with one the rule allows: "beef meatballs".
// Only the allowed meat directly before the dish clears it, with nothing but amounts and
// descriptions before that. Plain "meatballs", "boar and beef meatballs", "boar beef
// meatballs" and "non-beef meatballs" stay blocked.
const namedMeat = (rule: string, meats: string, dishes: string): SafePhrase[] =>
  list(dishes).map((dish) => ({
    rules: [rule],
    clears: [dish],
    phrases: list(meats).map((meat) => `${meat} ${dish}`),
    before: "meat" as const,
  }));

// Dishes and cuts on both the pork and beef lists, or on one of them. "No red meat" has all.
const EITHER_DISHES = "meatball, frankfurter, wiener";
const PORK_DISHES = "chipolata, deli meat, lunch meat, cold cut, rasher, lardon, al pastor";
const BEEF_DISHES = "mince, bulgogi, galbi, birria, barbacoa, pot roast, tongue, flank, rump";

// What can follow an animal's milk: "goat milk yogurt", not "goat yogurt curry".
const DAIRY_NEXT = list(`cheese, yogurt, yoghurt, kefir, powder, protein, ice, mozzarella, ricotta, feta, parmesan,
  cheddar, curd, ghee, paneer, butter, cream, caramel`);
const MILK_NEXT = [...DAIRY_NEXT, "and", "or"];
// "duck egg yolk", not "duck egg noodles" or "chicken egg fried rice".
const EGG_NEXT = ["white", "yolk", "shell", "with", "on", "in", "for", "to"];

export const SAFE_PHRASES: readonly SafePhrase[] = [
  {
    rules: DAIRY_RULES,
    clears: ["milk"],
    phrases: list(`coconut milk, almond milk, soy milk, soya milk, oat milk, rice milk, cashew milk, hemp milk,
      flax milk, pea milk, hazelnut milk, macadamia milk, nut milk, plant milk`),
    mixes: true,
  },
  {
    rules: DAIRY_RULES,
    clears: ["butter"],
    phrases: list(`peanut butter, almond butter, cashew butter, sunflower butter, sunflower seed butter,
      pumpkin seed butter, nut butter, seed butter, soy nut butter, cocoa butter, shea butter, apple butter,
      coconut butter, walnut butter, pistachio butter, hazelnut butter, macadamia butter, pecan butter, hemp butter,
      sesame butter, pumpkin butter, pear butter, mango butter, kokum butter`),
    mixes: true,
  },
  // Not "garlic butter beans".
  { rules: DAIRY_RULES, clears: ["butter"], phrases: list("butter lettuce, butter bean"), before: "plain", mixes: true },
  {
    rules: [...DAIRY_RULES, ...WHEAT_RULES],
    clears: ["butter", "bread"],
    phrases: ["bread and butter pickle"],
    before: "measure",
    then: ["slice", "chip", "spear", "relish"],
  },
  {
    rules: DAIRY_RULES,
    clears: ["cream"],
    phrases: list("coconut cream, oat cream, soy cream, soya cream, cashew cream"),
    mixes: true,
  },
  { rules: DAIRY_RULES, clears: ["cream"], phrases: list("cream of tartar, cream of coconut, creamed coconut"), before: "any" },
  {
    rules: DAIRY_RULES,
    clears: ["yogurt", "yoghurt"],
    phrases: list(`coconut yogurt, soy yogurt, coconut yoghurt, soy yoghurt, soya yogurt, soya yoghurt, almond yogurt,
      almond yoghurt, oat yogurt, oat yoghurt, cashew yogurt, cashew yoghurt`),
    mixes: true,
  },
  { rules: DAIRY_RULES, clears: ["kefir"], phrases: list("water kefir, coconut kefir"), mixes: true },
  { rules: DAIRY_RULES, clears: ["creme"], phrases: ["coconut creme"], mixes: true },
  { rules: DAIRY_RULES, clears: ["creme"], phrases: list("creme of coconut, creme of tartar, creme de cassis, creme de menthe, creme de cacao"), before: "any" },
  { rules: DAIRY_RULES, clears: ["crema"], phrases: ["cashew crema"], mixes: true },
  { rules: DAIRY_RULES, clears: ["crema"], phrases: ["crema de coco"], before: "any" },
  { rules: DAIRY_RULES, clears: ["leche"], phrases: ["leche de coco"], before: "any" },
  // The mushroom. A "milk cap" on a drink is dairy.
  { rules: DAIRY_RULES, clears: ["milk"], phrases: list("saffron milk cap, milk cap mushroom"), before: "any" },
  { rules: DAIRY_RULES, clears: ["caramel"], phrases: list("caramel color, caramel colour"), before: "any", then: [] },
  { rules: [...DAIRY_RULES, "egg"], clears: ["ranch"], phrases: ["ranch style bean"], before: "any" },
  {
    rules: DAIRY_RULES,
    clears: ["latte"],
    phrases: list("oat latte, oat milk latte, soy latte, soy milk latte, almond latte, almond milk latte, coconut latte"),
    mixes: true,
  },
  { rules: DAIRY_RULES, clears: ["rice pudding"], phrases: ["coconut rice pudding"], mixes: true },
  // Not "Romano pepper pasta", which may be the cheese.
  {
    rules: DAIRY_RULES,
    clears: ["romano"],
    phrases: list("romano bean, romano pepper, romano tomato, romano lettuce"),
    before: "plain",
    then: [],
  },
  { rules: DAIRY_RULES, clears: ["curd"], phrases: ["bean curd"], mixes: true },
  { rules: EGG_RULES, clears: ["egg"], phrases: list("flax egg, chia egg") },
  { rules: EGG_RULES, clears: ["egg"], phrases: ["egg plant"], then: [] },
  { rules: [...EGG_RULES, ...WHEAT_RULES], clears: ["pancake", "crepe"], phrases: list("chickpea pancake, rice pancake, chickpea crepe") },
  { rules: [...EGG_RULES, ...WHEAT_RULES], clears: ["waffle"], phrases: list("waffle fry, waffle cut") },
  { rules: EGG_RULES, clears: ["muffin"], phrases: ["english muffin"] },
  { rules: EGG_RULES, clears: ["cookie"], phrases: ["cookie butter"] },
  {
    rules: WHEAT_RULES,
    clears: ["noodle"],
    phrases: list(`rice noodle, glass noodle, cellophane noodle, mung bean noodle, sweet potato noodle,
      kelp noodle, shirataki noodle, zucchini noodle, konjac noodle, bean thread noodle, courgette noodle`),
    mixes: true,
  },
  { rules: WHEAT_RULES, clears: ["pasta"], phrases: list("rice pasta, corn pasta, chickpea pasta, lentil pasta"), mixes: true },
  {
    rules: WHEAT_RULES,
    clears: ["flour"],
    phrases: list(`rice flour, almond flour, coconut flour, chickpea flour, gram flour, corn flour, tapioca flour,
      potato flour, buckwheat flour, sorghum flour, oat flour, teff flour, cassava flour, banana flour, plantain flour,
      quinoa flour, millet flour, lentil flour, pea flour, soy flour, soya flour, amaranth flour, arrowroot flour,
      water chestnut flour, mung bean flour, maize flour`),
    mixes: true,
  },
  { rules: WHEAT_RULES, clears: ["tortilla"], phrases: ["corn tortilla"], mixes: true },
  { rules: WHEAT_RULES, clears: ["cake"], phrases: ["rice cake"] },
  {
    rules: WHEAT_RULES,
    clears: ["vermicelli"],
    phrases: list("rice vermicelli, bean vermicelli, mung bean vermicelli, glass vermicelli, sweet potato vermicelli, bean thread vermicelli"),
    mixes: true,
  },
  { rules: WHEAT_RULES, clears: ["vermicelli", "noodle"], phrases: ["vermicelli rice noodle"], mixes: true },
  { rules: WHEAT_RULES, clears: ["sevai"], phrases: ["rice sevai"], mixes: true },
  { rules: WHEAT_RULES, clears: ["rava"], phrases: list("rice rava, idli rava"), mixes: true },
  { rules: WHEAT_RULES, clears: ["dough"], phrases: list("corn dough, masa dough, rice dough") },
  { rules: WHEAT_RULES, clears: ["wafer"], phrases: ["rice wafer"] },
  { rules: WHEAT_RULES, clears: ["nugget"], phrases: ["nugget potato"] },
  { rules: WHEAT_RULES, clears: ["galette"], phrases: list("potato galette, rice galette, corn galette") },
  { rules: WHEAT_RULES, clears: ["empanada"], phrases: ["corn empanada"] },
  { rules: WHEAT_RULES, clears: ["porridge"], phrases: list("rice porridge, millet porridge, corn porridge, quinoa porridge, chia porridge, cornmeal porridge") },
  {
    rules: WHEAT_RULES,
    clears: ["wrap"],
    phrases: list("lettuce wrap, rice paper wrap, collard wrap, nori wrap, corn wrap, corn tortilla wrap"),
    mixes: true,
  },
  // Vietnamese "bún" is rice noodles.
  { rules: WHEAT_RULES, clears: ["bun"], phrases: list("bun cha, bun bo, bun rieu") },
  { rules: [...WHEAT_RULES, ...ALCOHOL_RULES], clears: ["ale"], phrases: ["ginger ale"] },
  { rules: [...WHEAT_RULES, ...ALCOHOL_RULES], clears: ["beer"], phrases: ["root beer"] },
  {
    rules: ALCOHOL_RULES,
    clears: ["wine", "sherry", "champagne"],
    phrases: list(`wine vinegar, white wine vinegar, red wine vinegar, rice wine vinegar, sherry vinegar,
      champagne vinegar`),
    before: "any",
  },
  { rules: NUT_RULES, clears: ["chestnut", "nut"], phrases: ["water chestnut"], mixes: true },
  { rules: NUT_RULES, clears: ["nut"], phrases: ["tiger nut"], mixes: true },
  { rules: NUT_RULES, clears: ["macaroon"], phrases: ["coconut macaroon"] },
  { rules: ["soy"], clears: ["liquid aminos"], phrases: ["coconut liquid aminos"], mixes: true },
  { rules: ["soy"], clears: ["lecithin"], phrases: list("sunflower lecithin, egg lecithin, rapeseed lecithin"), mixes: true },
  { rules: ["sesame"], clears: ["togarashi"], phrases: ["ichimi togarashi"] },
  // Not "saba banana leaf parcels".
  { rules: ["fish", "vegetarian", "vegan"], clears: ["saba"], phrases: ["saba banana"], before: "any", then: [] },
  { rules: ["vegan"], clears: ["honey"], phrases: ["honey nut squash"] },
  { rules: ALCOHOL_RULES, clears: ["liquor"], phrases: list("chocolate liquor, pot liquor") },
  { rules: ALCOHOL_RULES, clears: ["madeira"], phrases: ["madeira cake"], before: "any" },
  { rules: ALCOHOL_RULES, clears: ["margarita"], phrases: ["margarita pizza"], before: "any" },
  {
    rules: ALCOHOL_RULES,
    clears: ["margarita", "mojito", "daiquiri", "pina colada"],
    phrases: list("virgin margarita, virgin mojito, virgin daiquiri, virgin pina colada"),
  },
  { rules: SEAFOOD_RULES, clears: ["oyster"], phrases: ["oyster mushroom"], before: "any" },
  { rules: SEAFOOD_RULES, clears: ["lobster"], phrases: ["lobster mushroom"], before: "any", then: [] },
  // Not "crab apple salad" or "seared scallop squash puree".
  { rules: SEAFOOD_RULES, clears: ["crab"], phrases: ["crab apple"], before: "plain", then: ["jelly", "jam"] },
  { rules: SEAFOOD_RULES, clears: ["scallop"], phrases: ["scallop squash"], before: "plain", then: [] },
  {
    rules: MEAT_RULES,
    clears: ["meat"],
    phrases: list("coconut meat, mushroom gravy, vegetable gravy, onion gravy, crab meat, lobster meat, clam meat, mussel meat"),
  },
  { rules: MEAT_RULES, clears: ["beef"], phrases: ["beefsteak tomato"], before: "any" },
  // Not "beef tomato stew".
  { rules: MEAT_RULES, clears: ["beef"], phrases: ["beef tomato"], before: "plain", then: [] },
  {
    rules: MEAT_RULES,
    clears: ["hamburger", "hot dog"],
    phrases: list("hamburger bun, hot dog bun"),
    before: "any",
    then: ["split", "toasted", "roll"],
  },
  {
    rules: MEAT_RULES,
    clears: ["goat"],
    phrases: list("goat cheese, goat feta, goat cheddar, goat gouda, goat brie, goat ricotta, goat ice cream, goat horn pepper"),
    before: "any",
  },
  { rules: MEAT_RULES, clears: ["goat"], phrases: ["goat milk"], before: "any", then: MILK_NEXT },
  {
    rules: MEAT_RULES,
    clears: ["goat"],
    phrases: list("goat yogurt, goat yoghurt, goat curd, goat butter, goat kefir, goat cream"),
    before: "any",
    then: DAIRY_NEXT,
  },
  { rules: MEAT_RULES, clears: ["cow", "camel", "yak"], phrases: list("cow cheese, camel cheese, yak cheese, cow pea"), before: "any" },
  { rules: MEAT_RULES, clears: ["cow", "camel", "yak"], phrases: list("cow milk, camel milk, yak milk"), before: "any", then: MILK_NEXT },
  {
    rules: MEAT_RULES,
    clears: ["cow", "camel", "yak"],
    phrases: list("cow yogurt, cow yoghurt, cow curd, cow butter, cow ghee, cow kefir, cow cream, yak butter"),
    before: "any",
    then: DAIRY_NEXT,
  },
  // Not "lamb lettuce wraps".
  { rules: MEAT_RULES, clears: ["lamb"], phrases: ["lamb lettuce"], before: "plain", then: ["salad", "leaf", "with"] },
  { rules: MEAT_RULES, clears: ["lamb"], phrases: list("lamb quarter green, lamb quarter leaf"), before: "any" },
  { rules: MEAT_RULES, clears: ["kidney"], phrases: ["kidney bean"], before: "any" },
  { rules: MEAT_RULES, clears: ["tongue"], phrases: ["cat tongue"] },
  { rules: MEAT_RULES, clears: ["tongue"], phrases: ["tongue of fire bean"], before: "any" },
  {
    rules: MEAT_RULES,
    clears: ["pigeon"],
    phrases: ["pigeon pea"],
    before: "any",
    notAfter: ["wood", "roast", "roasted", "seared", "squab", "braised"],
    notThen: ["puree", "shoot", "risotto", "mousse", "veloute", "mash"],
  },
  { rules: MEAT_RULES, clears: ["hen"], phrases: ["hen of the wood"], before: "any" },
  { rules: MEAT_RULES, clears: ["chicken"], phrases: ["chicken of the wood"], before: "any" },
  { rules: MEAT_RULES, clears: ["hen"], phrases: ["hen egg"], before: "plain", then: EGG_NEXT },
  { rules: MEAT_RULES, clears: ["chicken"], phrases: ["chicken egg"], before: "plain", then: EGG_NEXT },
  { rules: MEAT_RULES, clears: ["duck"], phrases: ["duck egg"], before: "plain", then: EGG_NEXT },
  {
    rules: MEAT_RULES,
    clears: ["quail", "goose", "pheasant", "emu", "ostrich", "turkey"],
    phrases: list("quail egg, goose egg, pheasant egg, emu egg, ostrich egg, turkey egg"),
    before: "plain",
    then: EGG_NEXT,
  },
  { rules: MEAT_RULES, clears: ["duck"], phrases: ["mock duck"] },
  { rules: MEAT_RULES, clears: ["duck"], phrases: ["duck sauce"], before: "plain", then: [] },
  { rules: MEAT_RULES, clears: ["turkey"], phrases: list("turkey tail mushroom, turkey tail powder, turkey tail extract"), before: "any" },
  // Plants, when that is all there is: not "turkey berry sauce" or "hog plum glaze".
  {
    rules: MEAT_RULES,
    clears: ["turkey", "goose", "partridge", "kangaroo", "alligator", "hog", "ostrich"],
    phrases: list("turkey berry, goose berry, partridge berry, kangaroo apple, alligator pear, hog plum, ostrich fern"),
    before: "plain",
    then: [],
  },
  { rules: MEAT_RULES, clears: ["wing"], phrases: list("wing bean, skate wing, cauliflower wing") },
  { rules: MEAT_RULES, clears: ["drumstick"], phrases: list("drumstick leaf, drumstick pod"), before: "any" },
  { rules: MEAT_RULES, clears: ["drumstick"], phrases: ["moringa drumstick"] },
  { rules: MEAT_RULES, clears: ["loin"], phrases: list("tuna loin, cod loin, salmon loin, swordfish loin, fish loin") },
  {
    rules: MEAT_RULES,
    clears: ["steak"],
    phrases: list(`cauliflower steak, portobello steak, portobello mushroom steak, oyster mushroom steak, celeriac steak,
      tofu steak, tempeh steak, eggplant steak, aubergine steak, tuna steak, salmon steak, swordfish steak, cod steak,
      halibut steak, marlin steak, monkfish steak, fish steak`),
  },
  { rules: MEAT_RULES, clears: ["pate"], phrases: list("mushroom pate, lentil pate, olive pate, walnut pate, salmon pate, tuna pate, mackerel pate, fish pate") },
  { rules: MEAT_RULES, clears: ["pate"], phrases: list("pate brisee, pate sucree, pate sablee, pate a choux"), before: "any" },
  { rules: MEAT_RULES, clears: ["jerky"], phrases: list("mushroom jerky, coconut jerky, salmon jerky, tuna jerky") },
  { rules: MEAT_RULES, clears: ["mince"], phrases: list("soy mince, soya mince, quorn mince, mushroom mince, lentil mince, plant mince, fish mince, vegetable mince") },
  // The verb, ending an ingredient line.
  { rules: MEAT_RULES, clears: ["mince"], phrases: list("finely mince, mince finely"), then: [] },
  ...namedMeat("pork-free", "beef, chicken, turkey, lamb", `${EITHER_DISHES}, ${PORK_DISHES}`),
  ...namedMeat("beef-free", "pork, chicken, turkey, lamb", `${EITHER_DISHES}, ${BEEF_DISHES}`),
  ...namedMeat("red-meat-free", "chicken, turkey", `${EITHER_DISHES}, ${PORK_DISHES}, ${BEEF_DISHES}, merguez`),
  { rules: ["pork-free", "beef-free", "red-meat-free"], clears: ["meatball"], phrases: ["fish meatball"], before: "meat" },
  { rules: ["pork-free"], clears: ["wiener"], phrases: ["wiener schnitzel"], before: "any" },
  { rules: MEAT_RULES, clears: ["suet"], phrases: ["vegetable suet"] },
  { rules: MEAT_RULES, clears: ["tonkatsu"], phrases: ["tonkatsu sauce"], before: "any", then: [] },
  { rules: MEAT_RULES, clears: ["schnitzel"], phrases: list("celeriac schnitzel, tofu schnitzel") },
  { rules: MEAT_RULES, clears: ["bulgogi"], phrases: list("tofu bulgogi, mushroom bulgogi") },
  { rules: MEAT_RULES, clears: ["coq au vin"], phrases: ["mushroom coq au vin"] },
  { rules: MEAT_RULES, clears: ["keema"], phrases: list("soy keema, soya keema, mushroom keema, paneer keema") },
  { rules: MEAT_RULES, clears: ["yakitori"], phrases: ["yakitori sauce"], before: "any", then: [] },
  { rules: MEAT_RULES, clears: ["ox heart", "ox"], phrases: ["ox heart tomato"], before: "plain", then: [] },
  // Okra and a banana share a name with the sponge biscuit.
  { rules: [...EGG_RULES, ...WHEAT_RULES], clears: ["ladyfinger"], phrases: list("lady finger okra, lady finger banana"), before: "any", then: [] },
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
  "whole, grain, multi, all, purpose, plain, unsweetened, soft, hard, fresh, dried, ground, style, shredded, grated, sliced, cream, sour, firm, extra, ice",
);

/** Blocked words that are also found glued to others: "buttermilk", "cheeseburger", "swordfish". */
export const COMPOUND_ROOTS = list(
  `milk, cheese, cream, butter, yogurt, egg, fish, meat, chicken, pork, beef, bacon, shrimp, prawn, crab, lobster,
  clam, mussel, oyster, squid, scallop, peanut, almond, walnut, cashew, pecan, pistachio, sesame, soy, wheat, flour, bread, sausage, wurst`,
);

/** Longer words that only look like they contain the blocked one. */
export const NOT_COMPOUNDS: Record<string, readonly string[]> = {
  butter: list(`butternut, butterfly, butterflied, butterhead, butterbean, butterbur, buttercup, butterfish,
    peanutbutter, almondbutter, cashewbutter, sunbutter, cocoabutter, applebutter`),
  milk: list("milkfish, milkweed, coconutmilk, almondmilk, soymilk, soyamilk, oatmilk, ricemilk"),
  cream: ["creamy"],
  egg: list("eggplant, eggless"),
  meat: list("meaty, meatless, crabmeat"),
  crab: ["crabapple"],
  scallop: ["scalloped"],
  wheat: ["buckwheat"],
  flour: list("cornflour, flourless"),
  bread: list("breadfruit, sweetbread"),
  cheese: ["cheesecloth"],
  // For typed rules.
  apple: ["pineapple"],
  rice: ["licorice"],
  corn: list("acorn, peppercorn, unicorn, corned"),
};

/**
 * Other wording for a listed food: spellings, other languages, and dishes and pastes that are
 * usually made with it. Each applies only while its listed food is on the rule, so a food
 * taken off a list takes its other spellings with it.
 */
export const ALSO_KNOWN: Record<string, readonly string[]> = {
  // Dairy.
  yogurt: list("yogourt, yoghourt, yaourt, jogurt"),
  parmesan: list("parm, parmigiano reggiano, parmasan, parmesean, parmezan, parmegiano, reggiano"),
  mozzarella: list("mozarella, mozzerella"),
  mascarpone: list("marscapone"),
  ricotta: list("riccotta"),
  halloumi: list("haloumi, hellim"),
  paneer: list("panir"),
  labneh: list("labne, lebneh, labaneh"),
  feta: list("fetta"),
  cheddar: list("chedder"),
  gruyere: list("gruyer"),
  ghee: list("ghi"),
  kefir: list("kephir"),
  quark: list("kvarg"),
  tzatziki: list("tsatsiki, tzaziki, tzatsiki, cacik"),
  "half and half": list("half & half"),
  khoa: list("khoya, mawa"),
  barfi: list("burfi"),
  rasgulla: list("rosogolla, rasagulla"),
  chenna: list("chhena, chhana"),
  rabri: list("rabdi"),
  samna: list("samneh"),
  emmental: list("emmentaler, emmenthal, emmenthaler"),
  muenster: list("munster"),
  mizithra: list("myzithra"),
  akkawi: list("ackawi, akawi"),
  dauphinoise: list("dauphinois"),
  // Egg.
  mayonnaise: list("mayonaise, mayonaisse"),
  aioli: list("aoili, allioli, alioli"),
  omelet: list("omlette, omlet"),
  meringue: list("merangue"),
  frittata: list("fritata"),
  shakshuka: list("shakshouka"),
  "tartar sauce": list("tartare sauce"),
  zabaglione: list("zabaione"),
  uovo: list("uova"),
  spaetzle: list("spatzle"),
  pierogi: list("pierogy, perogy, perogi"),
  // Fish and shellfish.
  worcestershire: list("worcester sauce, worchestershire, worstershire, lea perrins, lea and perrins"),
  "fish sauce": list("nuoc cham, nuoc nam"),
  branzino: list("bronzino, branzini"),
  dorade: list("daurade"),
  pollock: list("pollack"),
  gravlax: list("gravadlax, gravad lax"),
  "arbroath smokie": list("arbroath smoky"),
  kanikama: list("kani kama"),
  "curry paste": list("tom yum paste, laksa paste, nam prik"),
  shellfish: list("crustacean, mollusc, mollusk, frutti di mare"),
  seafood: list("bouillabaisse, frutti di mare, sea urchin, cioppino"),
  snail: list("periwinkle, conch"),
  camaron: list("camarone"),
  calamar: list("calamare"),
  "har gow": list("har gau, har kow"),
  shumai: list("siu mai, shu mai, siew mai, shaomai"),
  belacan: list("belachan, blachan, balachan"),
  terasi: list("trassi"),
  krupuk: list("kerupuk"),
  // Peanuts and tree nuts.
  peanut: list("pb2, chili crisp, chilli crisp"),
  nut: list("praline, nougat, granola"),
  satay: list("gado gado, massaman"),
  "kung pao": list("kung po, gong bao"),
  "pad thai": list("phad thai"),
  pistachio: list("pistacchio"),
  gianduja: list("gianduia"),
  marzipan: list("marzapane"),
  baklava: list("baklawa"),
  praline: list("pralin"),
  // Wheat and gluten.
  chapati: list("chapatti, chappati, chapathi, chappathi"),
  paratha: list("parotta, porotta, parantha, prantha"),
  lavash: list("lavosh, lahvash"),
  puri: list("poori"),
  bhatura: list("bhature"),
  sooji: list("suji"),
  bulgur: list("bulghur, burghul, bulgar"),
  matzo: list("matza, matzoh"),
  pita: list("pitta"),
  doughnut: list("donut"),
  hoagie: list("hoagy"),
  panini: list("panino"),
  borek: list("burek, byrek"),
  knafeh: list("kunafa, kanafeh"),
  licorice: list("liquorice"),
  fettuccine: list("fettucine, fettuccini, fettucini, fetuccine"),
  linguine: list("linguini"),
  lasagna: list("lasagne"),
  macaroni: list("maccheroni"),
  "mac and cheese": list("mac cheese, mac n cheese"),
  somen: list("soumen"),
  ramyeon: list("ramyun"),
  tabbouleh: list("tabouli, tabbouli, taboule, tabouleh"),
  malt: list("malted"),
  // Soy.
  "soy sauce": list("soya sauce"),
  tofu: list("doufu, toufu, dofu"),
  tempeh: list("tempe"),
  shoyu: list("shouyu"),
  gochujang: list("kochujang"),
  kecap: list("ketjap"),
  aburaage: list("aburage, abura age"),
  doubanjiang: list("toban djan, toban jiang, doubanjan"),
  "hydrolyzed vegetable protein": list("hydrolysed vegetable protein"),
  // Sesame.
  hummus: list("houmous, hummous, humous, hommus, houmus, humus, hoummos, humos"),
  tahini: list("tehina, tehini, tahin, tahine, tachini"),
  "za'atar": list("zatar, zahtar"),
  dukkah: list("dukka, duqqa"),
  "baba ganoush": list("baba ghanouj, baba ganouj"),
  halva: list("halawah"),
  mutabal: list("moutabal, mutabbal"),
  // Meat.
  gelatin: list("aspic, isinglass, gummy, collagen, jell o"),
  meat: list("haggis, black pudding, bone marrow, gravy, bolognese sauce, carbonara sauce, goat curry"),
  // The animal's own names, kinds and cuts. "Boar's Head", a deli brand, is blocked with them.
  pork: list(`tonkotsu, wild boar, boar meat, boar, piglet, kurobuta, mangalitsa, mangalica, duroc, iberico, razorback,
    siu yuk, siew yuk, schweinefleisch, javelina, peccary`),
  beef: list(`ox, oxen, cow, cattle, steer, heifer, bullock, kobe, hereford, charolais, picanha, bavette, ossobuco,
    rindfleisch, carne de res`),
  // Other red meat with no entry of its own.
  venison: list("deer, yak, camel"),
  chicken: list("buffalo wing, hot wing"),
  prosciutto: list("proscuitto"),
  salami: list("salame"),
  kielbasa: list("kielbasi, kolbasz"),
  mortadella: list("mortadela"),
  chorizo: list("chourico, chourizo"),
  capicola: list("capocollo, capicollo, gabagool"),
  bologna: list("boloney"),
  soppressata: list("sopressata, soppresata, sopresata"),
  salume: list("salumi"),
  longaniza: list("longganisa"),
  "lap cheong": list("lap chong, lap cheung, lop cheong, lop chong, lap xuong"),
  "char siu": list("char siew, cha siu, char sui"),
  chashu: list("cha shu"),
  crackling: list("cracklin"),
  galbi: list("kalbi"),
  sucuk: list("sujuk, soujouk"),
  calf: list("calves"),
  // Alcohol.
  shaoxing: list("shaohsing, shao hsing, shaosing, xiaoxing"),
  mirin: list("mirrin"),
  mijiu: list("michiu"),
  kirsch: list("kirschwasser"),
  aquavit: list("akvavit"),
  bourguignon: list("bourguignonne"),
  anchovy: list("anchois"),
  "little smokie": list("little smoky"),
  "tao jiew": list("tao jiao"),
  tauco: list("taucheo, taucu"),
  keema: list("kheema, qeema"),
  jhinga: list("jheenga"),
  mejillon: list("mejillone"),
  moongphali: list("mungfali"),
};
