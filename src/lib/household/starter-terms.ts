// Built-in ingredient terms for the major allergens and common diets, written for this app.
// They err on the side of excluding too much; the user can review and edit each list.
// Hard rules must never depend on the AI, so these apply with or without it.
//
// Saved rules hold their own copy of a list, so that the user can edit it. A food added
// later reaches them only if it is in a numbered layer below: add a new layer and leave
// the earlier ones as they are. Other spellings of a listed food don't need a layer; they
// go in ALSO_KNOWN (safe-foods.ts), which applies to every rule at once.

const list = (text: string) => text.split(",").map((term) => term.trim()).filter(Boolean);

type Part =
  | "milk"
  | "egg"
  | "fish"
  | "shellfish"
  | "treeNut"
  | "peanut"
  | "wheat"
  | "gluten"
  | "soy"
  | "sesame"
  | "pork"
  | "beef"
  | "redMeat"
  | "meat"
  | "vegetarian"
  | "vegan"
  | "alcohol";

const FIRST: Record<Part, string> = {
  milk: `milk, butter, buttermilk, cream, sour cream, half and half, half-and-half, creme fraiche, ghee,
  cheese, cheesecake, parmesan, parmigiano, grana padano, pecorino, mozzarella, cheddar, feta, ricotta, mascarpone,
  paneer, queso, halloumi, gouda, gruyere, brie, camembert, provolone, gorgonzola, cotija, burrata, yogurt, yoghurt,
  kefir, labneh, curd, whey, casein, caseinate, lactose, custard, ice cream, gelato, condensed milk, evaporated milk,
  milk powder, milk chocolate, dulce de leche, pesto, alfredo, bechamel, ranch dressing, caesar dressing, tzatziki,
  raita, naan, brioche, nougat`,
  egg: `egg, egg white, egg yolk, eggnog, mayonnaise, mayo, aioli, meringue, albumen, albumin, hollandaise,
  bearnaise, tartar sauce, caesar dressing, ranch dressing, custard, frittata, quiche, omelet, omelette, shakshuka,
  carbonara, egg noodle, fresh pasta, brioche, challah, surimi, imitation crab, nougat, marshmallow`,
  fish: `fish, seafood, anchovy, anchovy paste, salmon, tuna, cod, tilapia, halibut, trout, sardine,
  mackerel, herring, haddock, pollock, hake, whiting, mahi mahi, mahi-mahi, mahimahi, swordfish, snapper, sea bass,
  bass, branzino, barramundi, arctic char, catfish, flounder, sole, turbot, monkfish, grouper, perch, pike, carp,
  eel, unagi, rockfish, sablefish, pompano, wahoo, marlin, sturgeon, smelt, shark, skate, whitefish, orata, fishcake,
  lox, gravlax, roe, caviar, tarama, taramasalata, bonito, katsuobushi, dashi, furikake, fish sauce, fish stock,
  nam pla, nuoc mam, worcestershire, caesar dressing, surimi, imitation crab, kimchi, curry paste`,
  shellfish: `shellfish, seafood, shrimp, prawn, crab, crabmeat, lobster, crayfish, crawfish, langoustine,
  scampi, krill, clam, clam juice, mussel, oyster, oyster sauce, scallop, squid, calamari, octopus, cuttlefish,
  snail, escargot, abalone, cockle, whelk, geoduck, shrimp paste, belacan, xo sauce, surimi, imitation crab, kimchi,
  curry paste`,
  treeNut: `tree nut, nut, almond, walnut, pecan, cashew, pistachio, hazelnut, filbert, macadamia,
  brazil nut, pine nut, pignoli, chestnut, praline, marzipan, almond paste, frangipane, gianduja, nutella, nougat,
  nut butter, nut milk, mixed nut, trail mix, granola, pesto, romesco, mole, dukkah, baklava, amaretto, frangelico`,
  peanut: `peanut, peanut butter, peanut oil, peanut sauce, groundnut, arachis oil, goober, monkey nut,
  beer nut, nut, nut butter, mixed nut, trail mix, satay, kung pao, pad thai, mole, pesto`,
  wheat: `wheat, wheat flour, flour, wheat berry, bread, breadcrumb, panko, breading, batter, crouton,
  pasta, spaghetti, penne, macaroni, fettuccine, linguine, rigatoni, fusilli, farfalle, lasagna, ravioli, tortellini,
  orzo, gnocchi, noodle, ramen, udon, couscous, bulgur, farro, spelt, semolina, durum, kamut, einkorn, freekeh,
  farina, seitan, vital wheat gluten, gluten, tortilla, pita, naan, bagel, baguette, bun, dinner roll, bread roll,
  croissant, ciabatta, focaccia, sourdough, brioche, challah, english muffin, muffin, biscuit, cracker, graham,
  matzo, pretzel, cake, cookie, pastry, puff pastry, phyllo, filo, pie crust, pizza, pizza dough, wonton, dumpling,
  gyoza, pancake mix, roux, gravy, soy sauce, teriyaki, hoisin, gochujang, surimi, imitation crab`,
  // Besides everything under wheat.
  gluten: `barley, barley malt, rye, pumpernickel, triticale, malt, malt vinegar, beer, ale, lager, brewer yeast,
    oat, oatmeal, miso, worcestershire`,
  soy: `soy, soya, soybean, soy sauce, soy milk, soy protein, soy lecithin, tofu, bean curd, tempeh,
  edamame, miso, tamari, shoyu, teriyaki, hoisin, ponzu, natto, okara, yuba, kecap manis, black bean sauce,
  oyster sauce, gochujang, doenjang, textured vegetable protein, tvp`,
  sesame: `sesame, sesame seed, sesame oil, sesame paste, tahini, tahina, hummus, baba ganoush,
  baba ghanoush, halva, halvah, za'atar, zaatar, dukkah, gomasio, gomashio, goma dressing, furikake, benne, gingelly,
  til oil, til seed, everything bagel, everything seasoning, simit, mole`,
  pork: `pork, pork belly, pork chop, pork rind, bacon, ham, prosciutto, pancetta, guanciale, speck,
  coppa, capicola, salami, pepperoni, chorizo, sausage, andouille, kielbasa, bratwurst, hot dog, mortadella, bologna,
  nduja, carnitas, chicharron, chicharrones, spam, lard, spare rib, baby back rib, gelatin, gelatine, marshmallow`,
  beef: `beef, steak, veal, brisket, hamburger, ground chuck, sirloin, ribeye, short rib, prime rib,
  oxtail, suet, tallow, pastrami, corned beef, bresaola, jerky, hot dog, meatball, bologna, demi glace,
  demi-glace, beef broth, beef stock, bone broth, gelatin, gelatine, marshmallow`,
  // Besides pork and beef.
  redMeat: `lamb, mutton, venison, bison, goat meat, boar`,
  // Besides red meat. Meat, poultry and other things made from slaughtered animals.
  meat: `meat, deli meat, lunch meat, carne, chicken, turkey, duck, goose, quail, pheasant, poultry, rabbit,
    liver, pate, foie gras, tripe, sweetbread, schmaltz, chicken broth, chicken stock`,
  // Besides meat, fish and shellfish. Hard cheeses and pesto are usually listed because of animal rennet.
  vegetarian: `rennet, parmesan, parmigiano, grana padano, pecorino, pesto`,
  // Besides vegetarian, milk and egg.
  vegan: `honey, mead, bee pollen`,
  alcohol: `alcohol, wine, cooking wine, shaoxing, marsala, sherry, port wine, vermouth, champagne,
  prosecco, sake, mirin, beer, ale, lager, hard cider, rum, vodka, gin, tequila, whiskey, whisky, bourbon, brandy,
  cognac, liqueur, kahlua, amaretto, frangelico, vanilla extract`,
};

/** Added in the second version: foods and dishes the first lists missed. */
const SECOND: Record<Part, string> = {
  milk: `skyr, quark, lassi, ayran, dahi, khoa, malai, rabri, kulfi, kheer, barfi, peda, rasgulla,
    ras malai, gulab jamun, shrikhand, chenna, mishti doi, creme, crema, leche, smetana, schmand, kaymak, beurre,
    mantequilla, smen, samna, niter kibbeh, cacio, fromage, formaggio, queijo, emmental, jarlsberg, edam, havarti,
    muenster, monterey jack, pepper jack, colby, asiago, fontina, taleggio, stracchino, stracciatella, scamorza,
    caciocavallo, bocconcini, provola, crescenza, robiola, montasio, romano, roquefort, stilton, wensleydale,
    red leicester, double gloucester, caerphilly, reblochon, raclette, comte, beaufort, appenzeller, vacherin,
    tomme, cantal, morbier, mimolette, cambozola, chevre, boursin, neufchatel, port salut, limburger, manchego,
    requeson, quesillo, kashkaval, kasseri, kefalotyri, kefalograviera, graviera, manouri, mizithra, anthotyro,
    brunost, gjetost, kashk, akkawi, nabulsi, sirene, bryndza, twarog, velveeta, lactalbumin, lactoglobulin,
    lactoferrin, caramel, toffee, fudge, butterscotch, white chocolate, ganache, panna cotta, tiramisu, flan,
    fondue, mornay, dauphinoise, rarebit, tres leches, carbonara, caesar, ranch, quiche, french toast,
    yorkshire pudding, spanakopita, tiropita, cajeta, ovaltine, horlicks,
    white sauce, hollandaise, bearnaise, au gratin, tartiflette, aligot, onion dip, semifreddo, affogato, cappuccino, latte, rice pudding, bread pudding, chaas, chaach, croissant, cupcake, brownie, pound cake, sponge cake, babka, rugelach, blintz`,
  egg: `yolk, huevo, oeuf, uovo, tamago, tamagoyaki, omurice, oyakodon, okonomiyaki, kewpie, remoulade,
    thousand island, mousseline, sabayon, zabaglione, advocaat, pavlova, macaron, macaroon, souffle, flan,
    creme brulee, creme caramel, creme anglaise, tiramisu, lemon curd, royal icing, choux, profiterole, eclair,
    sponge cake, crepe, pancake, waffle, french toast, popover, yorkshire pudding, schnitzel, spaetzle, pierogi,
    ravioli, tortellini, tagliatelle, pappardelle, lo mein, caesar, kani, balut, ovalbumin, ovomucoid, lysozyme,
    vitellin, livetin,
    cheesecake, angel food cake, cupcake, brownie, muffin, cookie, pound cake, meatloaf, tempura, ranch, chocolate mousse, ladyfinger, savoiardi, crab stick, bread pudding, tortilla espanola, menemen, latke, kugel, blintz, babka, rugelach, katsudon, bread and butter pudding, crab cake, fish cake`,
  fish: `bream, sea bream, gilthead, dorado, dorade, loup de mer, kipper, bloater, sprat, pilchard,
    brisling, sild, whitebait, rollmop, boquerone, alici, anchoveta, ahi, albacore, skipjack, yellowfin, bluefin,
    maguro, toro, katsuo, hamachi, yellowtail, kampachi, amberjack, saba, iwashi, sanma, saury, anago, hirame,
    fugu, mahi, steelhead, sockeye, coho, chinook, ikura, tobiko, masago, mentaiko, tarako, bottarga,
    coley, saithe, pollack, lingcod, ling, hoki, roughy, plaice, brill, megrim, john dory, dory, gurnard, mullet,
    porgy, scup, shad, alewife, grunion, grayling, burbot, pickerel, walleye, zander, tench, crappie, bluegill,
    cobia, escolar, opah, barracuda, croaker, snoek, kingklip, basa, swai, pangasius, rohu, hilsa, ilish, pomfret,
    surmai, conger, lamprey, elver, arbroath smokie, finnan haddie, bacalao, bacalhau, baccala, brandade,
    lutefisk, gefilte, sashimi, kamaboko, kani, kanikama, chikuwa, hanpen, narutomaki, patis, bagoong, padaek,
    prahok, colatura, garum, niboshi, iriko, hondashi, mentsuyu, tsuyu, ponzu, caesar, puttanesca, tapenade,
    bagna cauda, poisson, pescado,
    crab stick, bangus, shirasu, chirimen, capelin, karasumi, unadon, kanpachi, buri, sawara, kedgeree, pissaladiere, mam nem, ngapi, budu, pla ra`,
  shellfish: `langostino, langosta, gamba, camaron, crevette, ebi, amaebi, hotate, ika, tako, kani,
    kanikama, crawdad, yabby, moreton bay bug, balmain bug, barnacle, percebe, vongole, quahog, littleneck,
    cherrystone, cozze, moule, calamar, calamaro, octopi, octopuses, limpet, ormer, paua, pipi, winkle, har gow,
    shumai, krupuk, terasi, kapi, mam tom, bagoong, clamato, marisco,
    crab stick, udang, goong, jhinga, huitre, vieira, coquille, homard, ecrevisse, pulpo, polpo, seppia, sepia, mejillon, almeja, ngapi`,
  treeNut: `cobnut, candlenut, kemiri, beechnut, marron, macadamia nut, pinoli, pignolia, pinon,
    nocciola, mandorle, amande, almendra, badam, kaju, pista, akhrot, turron, torrone, amaretti, orgeat, nocino,
    macaron, macaroon, financier, bakewell, stollen, muesli, waldorf, muhammara, tarator, satsivi, ajo blanco,
    pine kernel, charoset`,
  peanut: `arachis, arachide, cacahuete, cacahuate, earthnut, sate, pb, pbfit, chikki, dan dan,
    muesli,
    pinda, kacang tanah, bumbu kacang, moongphali, singdana, shengdana`,
  wheat: `roti, chapati, paratha, puri, bhatura, kulcha, phulka, thepla, lavash, pitta, atta, maida,
    sooji, rava, sevai, seviyan, vermicelli, dalia, emmer, khorasan, semola, matzah, farfel, kreplach, dough,
    crumpet, scone, pancake, waffle, crepe, doughnut, strudel, biscotti, wafer, cupcake, shortcake, cheesecake,
    fruitcake, oatcake, cobbler, brownie, beignet, churro, choux, profiterole, eclair, tiramisu, savoiardi,
    french toast, toast, crostini, bruschetta, stuffing, panini, hoagie, saltine, oreo, grissini, rusk, zwieback,
    licorice, popover, yorkshire pudding, wellington, pot pie, quiche, galette, flammkuchen, calzone, stromboli,
    spanakopita, borek, kataifi, kadayif, knafeh, baklava, samosa, empanada, egg roll, pierogi, spaetzle, knodel,
    mantou, bao, baozi, mandu, momo, potsticker, schnitzel, tempura, katsu, karaage, battered, nugget,
    fish finger, fish stick, bechamel, white sauce, risoni, pastina, ditalini, ditali, orecchiette, pappardelle,
    tagliatelle, tagliolini, bucatini, cavatappi, cavatelli, conchiglie, gemelli, campanelle, radiatori, rotini,
    ziti, paccheri, pici, trofie, strozzapreti, trenette, mafalda, manicotti, cannelloni, tortelloni, agnolotti,
    angel hair, capellini, spaghettini, fideo, mac and cheese, somen, soba, yakisoba, lo mein, chow mein,
    ramyeon, tabbouleh, kibbeh, fattoush, panzanella, muesli, granola, mock duck, shoyu, ponzu, mentsuyu,
    kecap manis, black bean sauce, oyster sauce, doubanjiang, tianmianjiang, maggi, kani,
    wrap, crusty loaf, meatloaf, tart shell, sausage roll, crab stick, ladyfinger, blintz, knish, kugel, babka, rugelach`,
  gluten: `porridge, flapjack, malted, stout, porter, pilsner, ipa, shandy, lambic, kvass, marmite,
    vegemite, ovaltine, horlicks, mugi, oat milk`,
  soy: `soja, mukimame, liquid aminos, kinako, inari, aburaage, atsuage, agedashi, ganmodoki, tofurky,
    kecap, ganjang, ssamjang, chunjang, cheonggukjang, douchi, fermented black bean, doubanjiang, tianmianjiang,
    sweet bean sauce, yellow bean sauce, yakitori sauce, yakiniku sauce, unagi sauce, mentsuyu,
    hydrolyzed vegetable protein, maggi, lecithin,
    tahu, taho, dubu, sundubu, kongnamul, tauco, tao jiew`,
  sesame: `sesamum, benniseed, til, gingili, simsim, ajonjoli, goma, halawa, mutabal, tarator, pasteli,
    shichimi, togarashi, nanami, ssamjang, japchae, dan dan, chili crisp, chilli crisp`,
  pork: `pig, hog, swine, hock, trotter, porchetta, boston butt, gammon, rasher, lardon, lardo, fatback,
    crackling, scratching, chitterling, chitlin, headcheese, head cheese, brawn, scrapple, goetta, livermush,
    charcuterie, salume, soppressata, culatello, cotechino, zampone, jamon, jambon, cerdo, puerco, maiale, lechon,
    pernil, tocino, al pastor, char siu, chashu, tonkatsu, shumai, xiao long bao, chipolata, banger, saveloy,
    polony, frankfurter, wiener, weenie, brat, wurst, kolbasa, saucisson, saucisse, andouillette, salchicha,
    salsiccia, linguica, longaniza, lap cheong, boudin, morcilla, black pudding, white pudding, baloney,
    deli meat, lunch meat, luncheon meat, cold cut, meatball, cassoulet, jello,
    porc, kassler, eisbein, leberkase, sisig, dinuguan, crispy pata, samgyeopsal, katsudon, little smokie, cocktail frank, lomo`,
  beef: `tongue, ox cheek, ox heart, calf, chuck, flank, rump, silverside, topside, tri tip, t bone,
    porterhouse, entrecote, filet mignon, chateaubriand, london broil, pot roast, ground round, mince, wagyu,
    angus, boeuf, manzo, carne asada, barbacoa, birria, bulgogi, galbi, biltong, boerewors, sucuk, frankfurter,
    wiener, dripping, bone marrow, lengua, jello,
    gyudon, menudo`,
  redMeat: `goat, cabrito, chevon, capretto, hogget, agneau, agnello, cordero, merguez, elk, moose,
    reindeer, caribou, antelope, springbok, kangaroo, ostrich, emu, hare, horse meat, buffalo meat,
    lamb chop`,
  meat: `kidney, offal, giblet, gizzard, rillette, hen, cornish hen, poussin, capon, fowl, guinea fowl,
    squab, pigeon, partridge, grouse, woodcock, snipe, mallard, duckling, gosling, geese, turducken, pollo, poulet,
    canard, frog, alligator, crocodile, breast, thigh, drumstick, wing, loin, tenderloin, shank, escalope,
    schnitzel, cornish pasty, coq au vin, lomo,
    marrow bone, soup bone, neck bone, knuckle, spleen, caul fat, keema, gosht, murgh, yakitori, squirrel, turtle soup`,
  vegetarian: `carmine, cochineal, pepsin, urchin, sea cucumber, cricket flour, cricket powder`,
  vegan: `honeycomb, royal jelly, propolis, beeswax, shellac, lanolin`,
  alcohol: `vin, coq au vin, bourguignon, ruby port, tawny port, madeira, cava, lambrusco, moscato, vin santo,
    sauternes, riesling, chardonnay, merlot, cabernet, sauvignon, pinot, shiraz, syrah, zinfandel, chianti, rioja,
    burgundy, bordeaux, beaujolais, chablis, claret, sangria, dry cider, mead, stout, porter, pilsner, ipa, shandy,
    lambic, soju, baijiu, mijiu, makgeolli, umeshu, shochu, awamori, armagnac, calvados, grappa, kirsch, schnapps,
    absinthe, ouzo, raki, arak, pastis, pernod, sambuca, limoncello, triple sec, cointreau, grand marnier, curacao,
    bailey, irish cream, creme de cassis, creme de menthe, creme de cacao, campari, aperol, amaro, drambuie,
    benedictine, pisco, cachaca, aquavit, genever, mojito, margarita, daiquiri, pina colada, liquor, booze,
    angostura, almond extract, lemon extract, orange extract, peppermint extract,
    mezcal, huangjiu, pedro ximenez, amontillado, oloroso, rhum, eau de vie, aguardiente, vino, vinho, hard seltzer`,
};

/**
 * Rule names not recognised in the first version. A rule saved under one holds only the
 * name itself, so it is given the lists it stands for.
 */
const SECOND_NAMES: Record<string, string[]> = {
  "celiac disease": ["gluten-free"],
  "coeliac disease": ["gluten-free"],
  soja: ["soy"],
  "sea food": ["fish", "shellfish"],
  "plant based": ["vegan"],
  "plant-based": ["vegan"],
};

const LAYERS = [FIRST, SECOND];

/** Saved rules record which version of its built-in list they were given. */
export const LIST_VERSION = LAYERS.length;

/** The lists as they stood at a version, keyed like ALLERGEN_PICKS and DIET_PICKS. */
function listsAt(version: number): Record<string, string[]> {
  const part = (name: Part) => LAYERS.slice(0, version).flatMap((layer) => list(layer[name]));
  const milk = part("milk");
  const egg = part("egg");
  const fish = part("fish");
  const shellfish = part("shellfish");
  const wheat = part("wheat");
  const pork = part("pork");
  const beef = part("beef");
  const redMeat = [...pork, ...beef, ...part("redMeat")];
  const meat = [...redMeat, ...part("meat")];
  const vegetarian = [...meat, ...fish, ...shellfish, ...part("vegetarian")];
  return {
    milk,
    egg,
    fish,
    shellfish,
    "tree nut": part("treeNut"),
    peanut: part("peanut"),
    wheat,
    soy: part("soy"),
    sesame: part("sesame"),
    vegetarian,
    vegan: [...vegetarian, ...milk, ...egg, ...part("vegan")],
    pescatarian: meat,
    "gluten-free": [...wheat, ...part("gluten")],
    "pork-free": pork,
    "beef-free": beef,
    "red-meat-free": redMeat,
    "alcohol-free": part("alcohol"),
  };
}

const VERSIONS = LAYERS.map((_, index) => listsAt(index + 1));

export const STARTER_TERMS: Record<string, string[]> = VERSIONS[LIST_VERSION - 1];

/** What a rule's built-in list has gained since a version. Empty for rules without such a list. */
export function termsAddedSince(key: string, version: number): string[] {
  if (version < 2 && Object.hasOwn(SECOND_NAMES, key)) return SECOND_NAMES[key].flatMap((name) => STARTER_TERMS[name]);
  if (!Object.hasOwn(STARTER_TERMS, key)) return [];
  const before = new Set(VERSIONS[version - 1]?.[key]);
  return STARTER_TERMS[key].filter((term) => !before.has(term));
}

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
  ...SECOND_NAMES,
};
