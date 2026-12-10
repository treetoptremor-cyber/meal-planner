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
  /** Words that, just before a phrase, mean it no longer says what the food is. */
  notAfter?: readonly string[];
}

// A dish usually made with a forbidden meat, named with one the rule allows: "beef meatballs".
// Only the allowed meat directly before the dish clears it. Plain "meatballs", "beef and pork
// meatballs" and "non-beef meatballs" stay blocked.
const namedMeat = (rule: string, meats: string, dishes: string): SafePhrase[] =>
  list(dishes).map((dish) => ({
    rules: [rule],
    clears: [dish],
    phrases: list(meats).map((meat) => `${meat} ${dish}`),
    notAfter: ["no", "non", "not"],
  }));

// Dishes and cuts on both the pork and beef lists, or on one of them. "No red meat" has all.
const EITHER_DISHES = "meatball, frankfurter, wiener";
const PORK_DISHES = "chipolata, deli meat, lunch meat, cold cut, rasher, lardon, al pastor";
const BEEF_DISHES = "mince, bulgogi, galbi, birria, barbacoa, pot roast, tongue, flank, rump";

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
      butter lettuce, butter bean, coconut butter, walnut butter, pistachio butter, hazelnut butter, macadamia butter,
      pecan butter, hemp butter, sesame butter, pumpkin butter, pear butter, mango butter, kokum butter,
      bread and butter pickle`),
  },
  {
    rules: DAIRY_RULES,
    clears: ["cream"],
    phrases: list("coconut cream, cream of tartar, cream of coconut, creamed coconut, oat cream, soy cream, soya cream, cashew cream"),
  },
  {
    rules: DAIRY_RULES,
    clears: ["yogurt", "yoghurt"],
    phrases: list(`coconut yogurt, soy yogurt, coconut yoghurt, soy yoghurt, soya yogurt, soya yoghurt, almond yogurt,
      almond yoghurt, oat yogurt, oat yoghurt, cashew yogurt, cashew yoghurt`),
  },
  { rules: DAIRY_RULES, clears: ["kefir"], phrases: list("water kefir, coconut kefir") },
  { rules: DAIRY_RULES, clears: ["creme"], phrases: list("coconut creme, creme of coconut, creme of tartar, creme de cassis, creme de menthe, creme de cacao") },
  { rules: DAIRY_RULES, clears: ["crema"], phrases: list("cashew crema, crema de coco") },
  { rules: DAIRY_RULES, clears: ["leche"], phrases: list("leche de coco") },
  { rules: DAIRY_RULES, clears: ["milk"], phrases: list("milk cap") },
  { rules: DAIRY_RULES, clears: ["caramel"], phrases: list("caramel color, caramel colour") },
  { rules: [...DAIRY_RULES, "egg"], clears: ["ranch"], phrases: list("ranch style bean") },
  {
    rules: DAIRY_RULES,
    clears: ["latte"],
    phrases: list("oat latte, oat milk latte, soy latte, soy milk latte, almond latte, almond milk latte, coconut latte"),
  },
  { rules: DAIRY_RULES, clears: ["rice pudding"], phrases: list("coconut rice pudding") },
  { rules: DAIRY_RULES, clears: ["romano"], phrases: list("romano bean, romano pepper, romano tomato, romano lettuce") },
  { rules: DAIRY_RULES, clears: ["curd"], phrases: list("bean curd") },
  { rules: EGG_RULES, clears: ["egg"], phrases: list("flax egg, chia egg, egg plant") },
  { rules: [...EGG_RULES, ...WHEAT_RULES], clears: ["pancake", "crepe"], phrases: list("chickpea pancake, rice pancake, chickpea crepe") },
  { rules: [...EGG_RULES, ...WHEAT_RULES], clears: ["waffle"], phrases: list("waffle fry, waffle cut") },
  { rules: EGG_RULES, clears: ["muffin"], phrases: list("english muffin") },
  { rules: EGG_RULES, clears: ["cookie"], phrases: list("cookie butter") },
  {
    rules: WHEAT_RULES,
    clears: ["noodle"],
    phrases: list(`rice noodle, glass noodle, cellophane noodle, mung bean noodle, sweet potato noodle,
      kelp noodle, shirataki noodle, zucchini noodle, konjac noodle, bean thread noodle, courgette noodle`),
  },
  { rules: WHEAT_RULES, clears: ["pasta"], phrases: list("rice pasta, corn pasta, chickpea pasta, lentil pasta") },
  {
    rules: WHEAT_RULES,
    clears: ["flour"],
    phrases: list(`rice flour, almond flour, coconut flour, chickpea flour, gram flour, corn flour, tapioca flour,
      potato flour, buckwheat flour, sorghum flour, oat flour, teff flour, cassava flour, banana flour, plantain flour,
      quinoa flour, millet flour, lentil flour, pea flour, soy flour, soya flour, amaranth flour, arrowroot flour,
      water chestnut flour, mung bean flour, maize flour`),
  },
  { rules: WHEAT_RULES, clears: ["tortilla"], phrases: list("corn tortilla") },
  { rules: WHEAT_RULES, clears: ["cake"], phrases: list("rice cake") },
  {
    rules: WHEAT_RULES,
    clears: ["vermicelli"],
    phrases: list("rice vermicelli, bean vermicelli, mung bean vermicelli, glass vermicelli, sweet potato vermicelli, bean thread vermicelli, vermicelli rice noodle"),
  },
  { rules: WHEAT_RULES, clears: ["sevai"], phrases: list("rice sevai") },
  { rules: WHEAT_RULES, clears: ["rava"], phrases: list("rice rava, idli rava") },
  { rules: WHEAT_RULES, clears: ["dough"], phrases: list("corn dough, masa dough, rice dough") },
  { rules: WHEAT_RULES, clears: ["wafer"], phrases: list("rice wafer") },
  { rules: WHEAT_RULES, clears: ["nugget"], phrases: list("nugget potato") },
  { rules: WHEAT_RULES, clears: ["galette"], phrases: list("potato galette, rice galette, corn galette") },
  { rules: WHEAT_RULES, clears: ["empanada"], phrases: list("corn empanada") },
  { rules: WHEAT_RULES, clears: ["porridge"], phrases: list("rice porridge, millet porridge, corn porridge, quinoa porridge, chia porridge, cornmeal porridge") },
  { rules: WHEAT_RULES, clears: ["bread"], phrases: list("bread and butter pickle") },
  { rules: WHEAT_RULES, clears: ["wrap"], phrases: list("lettuce wrap, rice paper wrap, collard wrap, nori wrap, corn wrap, corn tortilla wrap") },
  // Vietnamese "bún" is rice noodles.
  { rules: WHEAT_RULES, clears: ["bun"], phrases: list("bun cha, bun bo, bun rieu") },
  { rules: [...WHEAT_RULES, ...ALCOHOL_RULES], clears: ["ale"], phrases: list("ginger ale") },
  { rules: [...WHEAT_RULES, ...ALCOHOL_RULES], clears: ["beer"], phrases: list("root beer") },
  {
    rules: ALCOHOL_RULES,
    clears: ["wine", "sherry", "champagne"],
    phrases: list(`wine vinegar, white wine vinegar, red wine vinegar, rice wine vinegar, sherry vinegar,
      champagne vinegar`),
  },
  { rules: NUT_RULES, clears: ["chestnut", "nut"], phrases: list("water chestnut") },
  { rules: NUT_RULES, clears: ["nut"], phrases: list("tiger nut") },
  { rules: NUT_RULES, clears: ["macaroon"], phrases: list("coconut macaroon") },
  { rules: ["soy"], clears: ["liquid aminos"], phrases: list("coconut liquid aminos") },
  { rules: ["soy"], clears: ["lecithin"], phrases: list("sunflower lecithin, egg lecithin, rapeseed lecithin") },
  { rules: ["sesame"], clears: ["togarashi"], phrases: list("ichimi togarashi") },
  { rules: ["fish", "vegetarian", "vegan"], clears: ["saba"], phrases: list("saba banana") },
  { rules: ["vegan"], clears: ["honey"], phrases: list("honey nut squash") },
  { rules: ALCOHOL_RULES, clears: ["liquor"], phrases: list("chocolate liquor, pot liquor") },
  { rules: ALCOHOL_RULES, clears: ["madeira"], phrases: list("madeira cake") },
  {
    rules: ALCOHOL_RULES,
    clears: ["margarita", "mojito", "daiquiri", "pina colada"],
    phrases: list("margarita pizza, virgin margarita, virgin mojito, virgin daiquiri, virgin pina colada"),
  },
  {
    rules: SEAFOOD_RULES,
    clears: ["oyster", "lobster", "crab", "scallop"],
    phrases: list("oyster mushroom, lobster mushroom, crab apple, scallop squash"),
  },
  {
    rules: MEAT_RULES,
    clears: ["meat"],
    phrases: list("coconut meat, mushroom gravy, vegetable gravy, onion gravy, crab meat, lobster meat, clam meat, mussel meat"),
  },
  { rules: MEAT_RULES, clears: ["beef"], phrases: list("beefsteak tomato, beef tomato") },
  { rules: MEAT_RULES, clears: ["hamburger", "hot dog"], phrases: list("hamburger bun, hot dog bun") },
  {
    rules: MEAT_RULES,
    clears: ["goat"],
    phrases: list(`goat cheese, goat milk, goat yogurt, goat yoghurt, goat curd, goat butter, goat kefir, goat feta,
      goat cheddar, goat gouda, goat brie, goat ricotta, goat cream, goat ice cream, goat horn pepper`),
  },
  { rules: MEAT_RULES, clears: ["lamb"], phrases: list("lamb lettuce, lamb quarter, lamb ear") },
  { rules: MEAT_RULES, clears: ["kidney"], phrases: list("kidney bean") },
  { rules: MEAT_RULES, clears: ["tongue"], phrases: list("cat tongue, tongue of fire bean") },
  { rules: MEAT_RULES, clears: ["pigeon"], phrases: list("pigeon pea") },
  { rules: MEAT_RULES, clears: ["hen"], phrases: list("hen of the wood, hen egg") },
  { rules: MEAT_RULES, clears: ["chicken"], phrases: list("chicken of the wood, chicken egg") },
  { rules: MEAT_RULES, clears: ["duck"], phrases: list("duck egg, mock duck, duck sauce") },
  {
    rules: MEAT_RULES,
    clears: ["quail", "goose", "pheasant", "emu", "ostrich", "turkey"],
    phrases: list("quail egg, goose egg, pheasant egg, emu egg, ostrich egg, turkey egg"),
  },
  {
    rules: MEAT_RULES,
    clears: ["turkey", "goose", "partridge", "kangaroo", "alligator", "hog", "ostrich"],
    phrases: list("turkey tail, turkey berry, goose berry, partridge berry, kangaroo apple, alligator pear, hog plum, ostrich fern"),
  },
  { rules: MEAT_RULES, clears: ["wing"], phrases: list("wing bean, skate wing, cauliflower wing") },
  { rules: MEAT_RULES, clears: ["drumstick"], phrases: list("drumstick leaf, drumstick pod, moringa drumstick") },
  { rules: MEAT_RULES, clears: ["loin"], phrases: list("tuna loin, cod loin, salmon loin, swordfish loin, fish loin") },
  {
    rules: MEAT_RULES,
    clears: ["steak"],
    phrases: list(`cauliflower steak, portobello steak, mushroom steak, celeriac steak, tofu steak, tempeh steak,
      eggplant steak, aubergine steak, tuna steak, salmon steak, swordfish steak, cod steak, halibut steak,
      marlin steak, monkfish steak, fish steak`),
  },
  {
    rules: MEAT_RULES,
    clears: ["pate"],
    phrases: list(`mushroom pate, lentil pate, olive pate, walnut pate, salmon pate, tuna pate, mackerel pate, fish pate,
      pate brisee, pate sucree, pate sablee, pate a choux`),
  },
  { rules: MEAT_RULES, clears: ["jerky"], phrases: list("mushroom jerky, coconut jerky, salmon jerky, tuna jerky") },
  { rules: MEAT_RULES, clears: ["mince"], phrases: list("soy mince, soya mince, quorn mince, mushroom mince, lentil mince, plant mince, fish mince, vegetable mince") },
  // The verb, in an ingredient line. A named meat beside it is still blocked on its own.
  { rules: MEAT_RULES, clears: ["mince"], phrases: list("finely mince, mince finely, mince the, mince garlic, mince ginger") },
  ...namedMeat("pork-free", "beef, chicken, turkey, lamb", `${EITHER_DISHES}, ${PORK_DISHES}`),
  ...namedMeat("beef-free", "pork, chicken, turkey, lamb", `${EITHER_DISHES}, ${BEEF_DISHES}`),
  ...namedMeat("red-meat-free", "chicken, turkey", `${EITHER_DISHES}, ${PORK_DISHES}, ${BEEF_DISHES}, merguez`),
  { rules: ["pork-free", "beef-free", "red-meat-free"], clears: ["meatball"], phrases: list("fish meatball") },
  { rules: ["pork-free"], clears: ["wiener"], phrases: list("wiener schnitzel") },
  { rules: MEAT_RULES, clears: ["suet"], phrases: list("vegetable suet") },
  { rules: MEAT_RULES, clears: ["tonkatsu"], phrases: list("tonkatsu sauce") },
  { rules: MEAT_RULES, clears: ["schnitzel"], phrases: list("celeriac schnitzel, mushroom schnitzel, tofu schnitzel") },
  { rules: MEAT_RULES, clears: ["bulgogi"], phrases: list("tofu bulgogi, mushroom bulgogi") },
  { rules: MEAT_RULES, clears: ["coq au vin"], phrases: list("mushroom coq au vin") },
  { rules: MEAT_RULES, clears: ["keema"], phrases: list("soy keema, soya keema, mushroom keema, paneer keema") },
  { rules: MEAT_RULES, clears: ["yakitori"], phrases: list("yakitori sauce") },
  { rules: MEAT_RULES, clears: ["ox heart"], phrases: list("ox heart tomato") },
  // Okra and a banana share a name with the sponge biscuit.
  { rules: [...EGG_RULES, ...WHEAT_RULES], clears: ["ladyfinger"], phrases: list("lady finger okra, lady finger banana") },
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
  // A pig too, and not on the pork list by name. Not "boar" alone: "Boar's Head" is a deli brand.
  pork: list("tonkotsu, wild boar, boar meat"),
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
