// Built-in ingredient terms for the major allergens and common diets, written for this app.
// They err on the side of excluding too much; the user can review and edit each list.
// Hard rules must never depend on the AI, so these apply with or without it.

const list = (text: string) => text.split(",").map((term) => term.trim()).filter(Boolean);

const MILK = list(`milk, butter, buttermilk, cream, sour cream, half and half, half-and-half, creme fraiche, ghee,
  cheese, cheesecake, parmesan, parmigiano, grana padano, pecorino, mozzarella, cheddar, feta, ricotta, mascarpone,
  paneer, queso, halloumi, gouda, gruyere, brie, camembert, provolone, gorgonzola, cotija, burrata, yogurt, yoghurt,
  kefir, labneh, curd, whey, casein, caseinate, lactose, custard, ice cream, gelato, condensed milk, evaporated milk,
  milk powder, milk chocolate, dulce de leche, pesto, alfredo, bechamel, ranch dressing, caesar dressing, tzatziki,
  raita, naan, brioche, nougat`);

const EGG = list(`egg, egg white, egg yolk, eggnog, mayonnaise, mayo, aioli, meringue, albumen, albumin, hollandaise,
  bearnaise, tartar sauce, caesar dressing, ranch dressing, custard, frittata, quiche, omelet, omelette, shakshuka,
  carbonara, egg noodle, fresh pasta, brioche, challah, surimi, imitation crab, nougat, marshmallow`);

const FISH = list(`fish, seafood, anchovy, anchovy paste, salmon, tuna, cod, tilapia, halibut, trout, sardine,
  mackerel, herring, haddock, pollock, hake, whiting, mahi mahi, mahi-mahi, mahimahi, swordfish, snapper, sea bass,
  bass, branzino, barramundi, arctic char, catfish, flounder, sole, turbot, monkfish, grouper, perch, pike, carp,
  eel, unagi, rockfish, sablefish, pompano, wahoo, marlin, sturgeon, smelt, shark, skate, whitefish, orata, fishcake,
  lox, gravlax, roe, caviar, tarama, taramasalata, bonito, katsuobushi, dashi, furikake, fish sauce, fish stock,
  nam pla, nuoc mam, worcestershire, caesar dressing, surimi, imitation crab, kimchi, curry paste`);

const SHELLFISH = list(`shellfish, seafood, shrimp, prawn, crab, crabmeat, lobster, crayfish, crawfish, langoustine,
  scampi, krill, clam, clam juice, mussel, oyster, oyster sauce, scallop, squid, calamari, octopus, cuttlefish,
  snail, escargot, abalone, cockle, whelk, geoduck, shrimp paste, belacan, xo sauce, surimi, imitation crab, kimchi,
  curry paste`);

const TREE_NUT = list(`tree nut, nut, almond, walnut, pecan, cashew, pistachio, hazelnut, filbert, macadamia,
  brazil nut, pine nut, pignoli, chestnut, praline, marzipan, almond paste, frangipane, gianduja, nutella, nougat,
  nut butter, nut milk, mixed nut, trail mix, granola, pesto, romesco, mole, dukkah, baklava, amaretto, frangelico`);

const PEANUT = list(`peanut, peanut butter, peanut oil, peanut sauce, groundnut, arachis oil, goober, monkey nut,
  beer nut, nut, nut butter, mixed nut, trail mix, satay, kung pao, pad thai, mole, pesto`);

const WHEAT = list(`wheat, wheat flour, flour, wheat berry, bread, breadcrumb, panko, breading, batter, crouton,
  pasta, spaghetti, penne, macaroni, fettuccine, linguine, rigatoni, fusilli, farfalle, lasagna, ravioli, tortellini,
  orzo, gnocchi, noodle, ramen, udon, couscous, bulgur, farro, spelt, semolina, durum, kamut, einkorn, freekeh,
  farina, seitan, vital wheat gluten, gluten, tortilla, pita, naan, bagel, baguette, bun, dinner roll, bread roll,
  croissant, ciabatta, focaccia, sourdough, brioche, challah, english muffin, muffin, biscuit, cracker, graham,
  matzo, pretzel, cake, cookie, pastry, puff pastry, phyllo, filo, pie crust, pizza, pizza dough, wonton, dumpling,
  gyoza, pancake mix, roux, gravy, soy sauce, teriyaki, hoisin, gochujang, surimi, imitation crab`);

const GLUTEN = [
  ...WHEAT,
  ...list(`barley, barley malt, rye, pumpernickel, triticale, malt, malt vinegar, beer, ale, lager, brewer yeast,
    oat, oatmeal, miso, worcestershire`),
];

const SOY = list(`soy, soya, soybean, soy sauce, soy milk, soy protein, soy lecithin, tofu, bean curd, tempeh,
  edamame, miso, tamari, shoyu, teriyaki, hoisin, ponzu, natto, okara, yuba, kecap manis, black bean sauce,
  oyster sauce, gochujang, doenjang, textured vegetable protein, tvp`);

const SESAME = list(`sesame, sesame seed, sesame oil, sesame paste, tahini, tahina, hummus, baba ganoush,
  baba ghanoush, halva, halvah, za'atar, zaatar, dukkah, gomasio, gomashio, goma dressing, furikake, benne, gingelly,
  til oil, til seed, everything bagel, everything seasoning, simit, mole`);

const PORK = list(`pork, pork belly, pork chop, pork rind, bacon, ham, prosciutto, pancetta, guanciale, speck,
  coppa, capicola, salami, pepperoni, chorizo, sausage, andouille, kielbasa, bratwurst, hot dog, mortadella, bologna,
  nduja, carnitas, chicharron, chicharrones, spam, lard, spare rib, baby back rib, gelatin, gelatine, marshmallow`);

const BEEF = list(`beef, steak, veal, brisket, hamburger, ground chuck, sirloin, ribeye, short rib, prime rib,
  oxtail, suet, tallow, pastrami, corned beef, bresaola, jerky, hot dog, meatball, bologna, demi glace,
  demi-glace, beef broth, beef stock, bone broth, gelatin, gelatine, marshmallow`);

const OTHER_RED_MEAT = list(`lamb, mutton, venison, bison, goat meat, boar`);

/** Meat, poultry and other things made from slaughtered animals. */
const MEAT = [
  ...PORK,
  ...BEEF,
  ...OTHER_RED_MEAT,
  ...list(`meat, deli meat, lunch meat, carne, chicken, turkey, duck, goose, quail, pheasant, poultry, rabbit,
    liver, pate, foie gras, tripe, sweetbread, schmaltz, chicken broth, chicken stock`),
];

// Hard cheeses and pesto are usually listed because of animal rennet.
const VEGETARIAN = [
  ...MEAT,
  ...FISH,
  ...SHELLFISH,
  ...list(`rennet, parmesan, parmigiano, grana padano, pecorino, pesto`),
];

const VEGAN = [...VEGETARIAN, ...MILK, ...EGG, ...list(`honey, mead, bee pollen`)];

const ALCOHOL = list(`alcohol, wine, cooking wine, shaoxing, marsala, sherry, port wine, vermouth, champagne,
  prosecco, sake, mirin, beer, ale, lager, hard cider, rum, vodka, gin, tequila, whiskey, whisky, bourbon, brandy,
  cognac, liqueur, kahlua, amaretto, frangelico, vanilla extract`);

/** Keyed like ALLERGEN_PICKS and DIET_PICKS. */
export const STARTER_TERMS: Record<string, string[]> = {
  milk: MILK,
  egg: EGG,
  fish: FISH,
  shellfish: SHELLFISH,
  "tree nut": TREE_NUT,
  peanut: PEANUT,
  wheat: WHEAT,
  soy: SOY,
  sesame: SESAME,
  vegetarian: VEGETARIAN,
  vegan: VEGAN,
  pescatarian: MEAT,
  "gluten-free": GLUTEN,
  "pork-free": PORK,
  "beef-free": BEEF,
  "red-meat-free": [...PORK, ...BEEF, ...OTHER_RED_MEAT],
  "alcohol-free": ALCOHOL,
};

/** Other ways people type a built-in rule. Keys are normalized (lowercase, singular). */
export const RULE_ALIASES: Record<string, string[]> = {
  dairy: ["milk"],
  seafood: ["fish", "shellfish"],
  "wheat gluten": ["gluten-free"],
  lactose: ["milk"],
  "cow milk": ["milk"],
  "cow's milk": ["milk"],
  "milk (dairy)": ["milk"],
  crustacean: ["shellfish"],
  "crustacean shellfish": ["shellfish"],
  mollusc: ["shellfish"],
  mollusk: ["shellfish"],
  "shell fish": ["shellfish"],
  "tree-nut": ["tree nut"],
  treenut: ["tree nut"],
  groundnut: ["peanut"],
  nut: ["tree nut", "peanut"],
  soya: ["soy"],
  soybean: ["soy"],
  "soy bean": ["soy"],
  "sesame seed": ["sesame"],
  veggie: ["vegetarian"],
  meat: ["vegetarian"],
  pescetarian: ["pescatarian"],
  gluten: ["gluten-free"],
  "gluten free": ["gluten-free"],
  celiac: ["gluten-free"],
  coeliac: ["gluten-free"],
  pork: ["pork-free"],
  "pork free": ["pork-free"],
  beef: ["beef-free"],
  "beef free": ["beef-free"],
  "red meat": ["red-meat-free"],
  "red-meat": ["red-meat-free"],
  alcohol: ["alcohol-free"],
  "alcohol free": ["alcohol-free"],
};
