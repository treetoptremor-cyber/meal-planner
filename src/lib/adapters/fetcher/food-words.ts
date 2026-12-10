// The words ingredient lines are made of. A step can use any verb at all, so no list of
// verbs catches every step. Foods and the words that describe them are a far smaller set,
// so a line with no clear amount is kept only if its words are found here. Base forms of
// cooking verbs ("fry", "boil", "stir") are deliberately missing. Words are lowercase,
// without accents or apostrophes; plurals are worked out from the singular.

const words = (list: string) => list.trim().split(/\s+/);

const FOODS = words(`
  acorn adobo agave aioli albacore alfredo alfalfa allspice almond amaranth amaretto amchur anchovy
  andouille anise ancho apple applesauce apricot arrowroot arugula artichoke asiago asparagus aubergine
  avocado baby bacon bagel baguette baharat balsamic bamboo banana barbecue barberry barley basa basil
  bass batter bay bbq bean beansprout bechamel beef beer beet beetroot bell bellini berbere berry biryani biscotti
  biscuit bisque bitters blackberry blueberry bok bologna bonito bouillon boursin bourbon boysenberry
  bran brandy bratwurst bread breadcrumb breadstick breast brie brine brioche brisket broccoli broccolini
  broth brownie brussels buckwheat bulgur bun burger burrata burrito butter buttermilk butternut
  butterscotch cabbage cacao caesar cake calamari camembert candy cannellini canola cantaloupe caper capocollo
  capon capsicum caramel caraway cardamom carp carrot cashew cassava catfish cauliflower caviar cayenne
  celeriac celery cereal challah chalk chamomile champagne chana chanterelle chard chayote cheddar cheese
  cheesecake cherry chervil chestnut chevre chia chicken chickpea chicory chile chili chilli chimichurri
  chipotle chip chive chocolate chop chorizo choy chuck chutney ciabatta cider cilantro cinnamon citron
  citrus clam clementine clove cob cocktail cocoa coconut cod coffee cognac colby coleslaw collard compote
  concentrate condiment confectioner consomme cookie coriander corn cornbread cornflake cornflour cornichon
  cornmeal cornstarch cotija cottage couscous crab crabmeat cracker cranberry crawfish crayfish cream
  creamer creme crepe cress crisp crispbread croissant crouton crumb crumble crumpet crust cucumber cumin
  cup cupcake curd currant curry custard cutlet daikon dandelion dashi date demerara dijon dill dip dolma
  dough doenjang doubanjiang dragonfruit dressing dried drumette drumstick duck dukkah dulce dumpling
  durian eclair edamame eel egg eggplant eggnog elderflower emmental empanada enchilada endive english
  escarole espresso essence evoo extract falafel farfalle farina farro fat fava fennel fenugreek feta
  fettuccine fig filbert filet fillet filling filo fish fishsauce flake flan flank flatbread flax flaxseed
  flesh floret flounder flour flower focaccia foie fontina food frankfurter freekeh frisee fritter
  frosting froyo fruit fudge fusilli galangal ganache garam garbanzo garlic garnish gelatin gelato gem
  gemelli germ ghee gherkin giblet gin ginger gingerbread gingersnap ginseng glaze glucose gluten gnocchi
  goat gochugaru gochujang goji golden goose gooseberry gorgonzola gouda graham grain granola grape
  grapefruit grapeseed gravy green greens grenadine griddle grill grit ground groundnut grouper gruyere
  guacamole guajillo guanciale guava gum gumbo habanero haddock hake half halibut halloumi ham hamburger
  harissa hash havarti hazelnut heart hemp herb herring hibiscus hickory hing hoisin hollandaise
  hominy honey honeycomb honeydew horseradish hotdog huckleberry hummus ice icing italian jackfruit jaggery
  jalapeno jam jelly jerk jerky jicama juice juniper kabocha kahlua kalamata kale kamut kasha kataifi
  kebab kecap kefir kelp ketchup kewpie khaki kidney kielbasa kimchee kimchi kingfish kipper kirsch
  kiwi kiwifruit kohlrabi kombu kombucha korma kumquat labneh lactose ladyfinger lager lamb langoustine
  lard lardon lasagna lasagne lassi latte lavash lavender leaf leaves leche leek leg legume lemon
  lemonade lemongrass lentil lettuce licorice lime limoncello linguine linseed liqueur liquid liquor
  liver loaf lobster loin lollipop longan loofah lotus lovage lox lucuma lychee macadamia macaroni
  macaroon mace mackerel madeira mahi mahimahi maida maitake maize malt mandarin mango mangosteen
  manicotti manioc maple maraschino margarine marinade marinara marjoram marmalade marmite marrow marsala
  marshmallow marzipan masa mascarpone mash masala matcha matzo mayo mayonnaise meal meat meatball
  meatloaf medallion melon meringue merluza mesclun mezcal microgreen milk millet mince mincemeat mint
  mirin mirepoix miso mix mixture mizuna mocha molasses mole monkfish morel mortadella morello mozzarella
  muesli muffin mulberry mullet mung mushroom muscovado mussel mustard mutton naan nacho nasturtium
  natto navel nectar nectarine neufchatel nibs nigella nectar noodle nori nougat nut nutella nutmeg
  oat oatmeal octopus oil okra olive omelet onion orange orecchiette oregano oreo orzo oyster paella
  paksoi palm pancake pancetta paneer panettone panko pansotti papadum papaya pappardelle paprika
  parfait parmesan parmigiano parsley parsnip partridge passata passion pasta paste pastrami pastry
  pasty pate patty pavlova pea peach peanut pear pearl pecan pecorino pectin peel penne pepita pepper
  peppercorn pepperjack peppermint pepperoncini pepperoni perch persimmon pesto petal pheasant phyllo
  piccalilli pickle pico pie pierogi pig pigeon pike pilaf pimento pimiento pine pineapple pinto pipian
  piri pisco pistachio pita pizza plaice plantain plum polenta pollock pollack pomegranate pomelo pompano
  ponzu popcorn poppadom poppy poppyseed porcini pork porridge port portabella portabello portobello
  potato poultry pound powder praline prawn preserve pretzel prickly primrose profiterole prosciutto
  provolone prune psyllium pudding puff pulp pulse pumpkin pumpernickel puree puri purslane quail quark
  quatre queso quiche quince quinoa quorn rabbit rack raclette radicchio radish ragu raisin raita ramen
  ramp ranch rapeseed raspberry ratatouille ravioli reduction relish remoulade rennet rhubarb rib ribeye
  rice ricotta rigatoni rind ripple risotto roast roe roll romaine romano rooster root roquefort rose
  rosemary rosewater roti rotini rotisserie roux rub rum rump rutabaga rye saffron sage sago sake salad
  salami salmon salsa salsify salt sambal sambar samphire sandwich sangria sapote sardine sashimi satay
  satsuma sauce sauerkraut sausage savoy scallion scallop scampi schmaltz schnapps scone scotch
  seafood seaweed seed seitan semolina serrano sesame shabu shallot shank shaoxing shark shawarma sheet
  shell shellfish sherbet sherry shichimi shiitake shimeji shio shiraz shiso shortbread shortcake
  shortening shortrib shot shoulder shoot shrimp sichuan sirloin sirup skate skewer slaw sloe smelt
  smoothie snail snapper snow soba soda sofrito sole sorbet sorghum sorrel souffle soup sourdough soursop
  soy soya soybean spaghetti spam spareribs sparerib spatchcock spearmint spelt spice spinach spirit
  spirulina splenda sponge sprat spray spread sprig spring sprinkle sprinkles sprite sprout spud squab
  squash squid sriracha starch stalk steak stem stevia stew stick stilton stock stout stracciatella
  strawberry streusel strip strudel stuffing suet sugar sultana sumac summer sun sundae sunflower sunchoke
  surimi sushi swede sweet sweetbread sweetcorn sweetener swiss swordfish syrup tabasco tabbouleh taco
  tagliatelle tahini tail taleggio tamale tamari tamarillo tamarind tangelo tangerine tapenade tapioca
  taquito taro tarragon tart tartar tartare tatsoi tea teff tempeh tempura tender tenderloin tendon
  tentacle tequila teriyaki terrine thigh thyme tilapia timut tip toast toffee tofu tomatillo tomato
  tongue tonic topping torte tortellini tortelloni tortilla tostada tot treacle tripe triticale trotter
  trout truffle tuna turbot turkey turmeric turnip turtle tzatziki udon ugli umeboshi unagi urad
  vanilla vanillin veal vegetable veggie vegemite velveeta venison verjuice vermicelli vermouth vinaigrette
  vinegar vodka wafer waffle wakame walleye walnut wasabi water watercress watermelon wax wedge wheat
  wheatgerm whelk whey whisky whiskey whitebait whitefish wine wing winter wonton worcestershire wrap
  wrapper xanthan yam yeast yoghurt yogurt yolk yuba yuca yuzu zaatar zest ziti zoodle zucchini
`);

/** Words that describe a food: sizes, colours, forms, places and the like. */
const DESCRIPTORS = words(`
  active added aged all almond american ancient anjou any asian assorted authentic baby back bag baking barilla bartlett basmati bella belly best better big bird birds bite bitter bittersweet black
  blanc blanco blend bleu blistered blonde blood blue boiling bone boneless bonnet bosc bottle
  bottled bough box braeburn brand breakfast bright brine british broad brown bulb bulk bunch
  butterflied button caja cajun calabrian california canadian candied canned cannery carnaroli carton
  caster castelvetrano cavendish center centre ceylon chai cherry chestnut chinese choice chopped chunk
  chunky ciliegine classic clarified cleaned coarse cold colored coloured comice condensed container
  cooked cooking cool cooled cored corned courgette country cracked crate cremini creole crimini crisp
  crispy cross crumbly crunch crunchy crushed crystallized cube cubed cuban cured curly cut cute dark
  dash day deli delicata delicate demi desired desiccated deveined diagonal diced diet dinner distilled
  divided dollop double drained drawn dried drinking drizzle drop dry dutch ear eastern easy egg
  envelope european evaporated extra eye fancy farm favorite favourite fermented fine finger fingerling
  finishing fire firm five flat flavor flavored flavorless flavour flavoured fleshed fleur
  floral floury fluid foil food forest free french fresh fried fries frozen fruity fryer fuji full gala
  gallon garden generous genoa georgian german giant glass glutinous gold golden good gourmet grade
  grain grainy granny granulated grass grated greasing greek green grey grilled grilling gross ground
  gummy half halved halves handful hard haricot hass head heaped heaping heart hearty heavy heirloom
  herbed hickory high hog holland homemade honeycrisp hot house hubbard hulled hungarian iceberg
  iced imported inch indian indonesian infused instant irish israeli italian jamaican japanese jar
  jarred jasmine juicy julienned jumbo kaffir kalamata kashmiri kernel key king knob korean kosher
  kraft lacinato lady lager lambrusco large lasagna lean leaf leafy leftover legume lengthwise less
  level light lightly link lipton little loaf loin long loose low lower lukewarm lump maldon makrut
  malabar malted maple marble marinated maris marzano mashed matchstick mature meaty medium medjool
  melted melting mexican meyer middle mild minced mini miniature mixed moist morton mount mountain
  muscovado natural navel navy neck neutral new nice nonfat nonstick norwegian nutritional ocean of
  old one organic original overripe pack package packaged packed packet pad pale pan pappy parboiled
  part pasteurized pat peeled penny persian pickled pickling piece pinch pint pinto piri pit pitted
  plain plant plastic plum plump poached pod portion pot pouch pounded powdered precooked prepared
  pressed prime process processed provencal pullman pulled pure purple purpose quality quart quarter
  quartered quick raw ready real reduced refined refrigerated regular rendered reserved rib rich ring
  ripe rinsed roaster roasting roll rolled roma romano room root rosso rotisserie rough round royal
  rubbed russet russian salted salty sanding sashimi sauvignon savory savoury scant scotch sea seasonal
  seasoned seasoning seed seeded seedless segment self semi serving shaoxing shaved shelled short
  shoulder shredded sichuan side silken silver single sized skim skimmed skin skinless slab slice sliced
  slivered small smoked smoky smooth snap soft softened sour southern spanish sparkling spear spiced
  spicy spiral spiralized split sprig spring square squeeze stale stalk standard star steamed steel
  sterilized stewed stick sticky stoned store strained streaky strip strong stuffed style sub
  substitute sugar sugared sun super superfine sustainable sweet sweetened swirl swiss szechuan tail
  tamed tart tasty temperature tender tex thai thawed thick thigh thin tin tinned tiny tipo toasted
  tomato tony topping torn tree trimmed tub tube turkish tuscan twin ultra uncooked undrained unpeeled
  unrefined unsalted unseasoned unsweetened vacuum vanilla vegan vegetarian vera very vidalia
  vietnamese vine virgin vital washed waxy wedge weight western wheel whipped whipping white whole
  wholegrain wholemeal wholewheat wide wild winter wood wrapped yellow young yukon zero zesty
  crusty creamy flaky fluffy red starchy tangy warm zingy
  aril bicarbonate cap crema de everything fresco gallo jack monterey mushy paper raising slurry smith
  wrapper yorkshire
  bianco blanca dolce kosho negra negro nuevo picante piccante roja rojo rosa tikka verde vindaloo
`);

/** Units, containers and cuts. */
const MEASURES = words(`
  amount bag ball bar basket batch block bottle bowl box bulb bunch bundle c can carton chunk clove cm
  container cube cup dash dessertspoon dollop dozen drop ear envelope fl fluid g gallon gm gr gram
  gramme handful head inch jar kg kilo kilogram knob l large lb leaf leaves length liter litre lg log
  measure medium med mg milliliter millilitre ml mm nest ounce oz pack package packet pat piece pinch
  pint pkg pkt portion pouch pound pt punnet qt quart rasher rib ring round sachet scoop segment serving
  shake sheet shot size slab slice sleeve small sm splash spoon spoonful sprig square squeeze stalk
  stem stick strip tablespoon tbl tbs tbsp teaspoon thumb tin tsp tub tube twist wedge wheel x
`);

/** Small words that join an ingredient phrase together. */
const CONNECTORS = words(`
  a about additional an and any approx approximately around as at bit choice couple each eight either
  extra few five four half i if kind like little more nine of one optional optionally or other per plus
  preferably quarter roughly seven six some sort sub such substitute ten three to total twelve
  two type use used variety whichever x your
`);

const ADVERBS = words(`
  coarsely crosswise diagonally evenly finely firmly freshly generously gently lengthwise lightly loosely
  neatly newly optionally preferably roughly slightly thickly thinly tightly very well widthwise
`);

/** Words in tags and categories, besides food words. */
const TAG_WORDS = words(`
  ahead air american appetizer autumn bake bbq beginner breakfast brunch budget cajun camping carb cheap
  christmas classic comfort cooker cooking course crockpot cuisine dairy dash date day diet dinner dish
  easter eastern entree european fall family fast fat favorite favourite fiber finger food free freezer
  friday friendly fusion game gluten grill healthy hearty high holiday homemade instant kid kids keto
  kosher latin leftover light low lunch main make meal meat meatless mediterranean method mex middle
  minute minutes modern night north nut one oven paleo pan party pescatarian picnic plant pot potluck
  prep pressure protein quick recipe refined school season sheet side simple slow snack south southern
  southwest spring starter stir stove stovetop street style summer sunday super supper tex thanksgiving
  traditional tuesday vegan vegetarian weeknight west western whole winter work zealand
`);

const NOUNS = new Set(FOODS);
const KNOWN = new Set([...FOODS, ...DESCRIPTORS, ...MEASURES, ...CONNECTORS, ...ADVERBS]);
const TAGS = new Set([...KNOWN, ...TAG_WORDS]);
export const ADVERB_WORDS = new Set(ADVERBS);
export const CONNECTOR_WORDS = new Set(CONNECTORS);

/** Imperatives that happen to end in "ed". */
const NOT_PARTICIPLES = new Set(words("bleed embed exceed knead proceed shred speed spread succeed"));
const IRREGULAR_PARTICIPLES = new Set(words("beaten broken chosen cut frozen ground sewn shaken split torn"));

/** "chopped", "undrained", "beaten": a state a food is in, which an order never starts with. */
export const isParticiple = (word: string) =>
  IRREGULAR_PARTICIPLES.has(word) || (/^[a-z]{3,}ed$/.test(word) && !NOT_PARTICIPLES.has(word));

const singulars = (word: string): string[] => [
  word,
  ...(word.endsWith("ies") ? [`${word.slice(0, -3)}y`, word.slice(0, -1)] : []),
  ...(word.endsWith("ves") ? [`${word.slice(0, -3)}f`] : []),
  ...(word.endsWith("es") ? [word.slice(0, -2)] : []),
  ...(word.endsWith("s") ? [word.slice(0, -1)] : []),
];

const has = (set: Set<string>, word: string) =>
  /\d|[¼-¾⅐-⅞]/.test(word) ||
  isParticiple(word) ||
  // "fries" is a food but "fry" is not listed, so plurals are only ever shortened.
  singulars(word).some((form) => set.has(form));

export const isFoodWord = (word: string) => has(KNOWN, word);
/** A word that names a food, rather than only describing or measuring one. */
export const namesFood = (word: string) => singulars(word).some((form) => NOUNS.has(form));
export const isTagWord = (word: string) => has(TAGS, word);

/**
 * Words that are both a food (or a measure) and an order: "Butter the pan", "Roll dough".
 * Starting a line, one of these must be followed by nothing, a joining word, a participle,
 * or one of the partners listed here.
 */
const TWO_FACED: Record<string, string> = {
  bag: "",
  ball: "",
  bar: "",
  barbecue: "sauce seasoning rub",
  batter: "",
  blend: "",
  block: "",
  bone: "broth marrow in",
  bottle: "",
  box: "",
  bread: "crumb flour roll stick",
  brine: "",
  brown: "ale basmati bread butter flour jasmine lentil mushroom mustard rice sugar",
  butter: "bean chicken cookie cracker lettuce",
  can: "",
  candy: "cane",
  chop: "",
  chunk: "light pineapple tuna",
  cool: "water",
  cream: "cheese sherry soda",
  crisp: "",
  cross: "rib",
  crumb: "",
  crumble: "topping",
  crust: "",
  cube: "steak",
  cup: "",
  curry: "leaf paste powder",
  cut: "",
  date: "syrup sugar",
  dip: "",
  dollop: "",
  double: "concentrate cream zero",
  drizzle: "",
  drop: "",
  dry: "basil breadcrumb italian milk mustard oregano pasta ranch red sherry thyme vermouth white wine yeast",
  egg: "noodle roll substitute wash white yolk",
  fat: "free",
  fillet: "steak",
  finger: "biscuit chili chip lime pepper",
  firm: "tofu fresh greek ripe",
  fish: "cake fillet finger sauce stick stock",
  flake: "",
  flavor: "",
  flour: "tortilla",
  garnish: "",
  glaze: "",
  griddle: "",
  grill: "seasoning",
  hash: "brown",
  head: "cabbage cauliflower lettuce",
  herb: "",
  ice: "cream cube water",
  jam: "",
  jar: "",
  juice: "",
  layer: "",
  level: "",
  log: "",
  mash: "",
  measure: "",
  milk: "chocolate powder",
  mince: "pie",
  mix: "",
  mount: "",
  nest: "",
  oil: "spray",
  pack: "",
  pan: "",
  pat: "",
  peel: "",
  pepper: "corn flake jack jelly",
  pickle: "brine juice",
  piece: "",
  pit: "",
  plant: "based",
  portion: "",
  pot: "roast",
  pound: "cake",
  preserve: "",
  process: "",
  puff: "pastry",
  pulse: "",
  puree: "",
  quarter: "pound",
  rack: "",
  rib: "eye",
  ring: "",
  roast: "beef chicken pork turkey",
  roll: "",
  round: "steak",
  rub: "",
  salt: "cod flake pepper water",
  sauce: "",
  scoop: "",
  season: "",
  seed: "",
  shake: "",
  shell: "",
  side: "dish salad",
  skewer: "",
  skim: "milk mozzarella ricotta",
  skin: "",
  sleeve: "",
  slice: "",
  snap: "bean pea",
  soft: "boiled bun cheese flour goat roll taco tofu tortilla white brown fresh greek ripe",
  spice: "blend mix paste rub",
  split: "chickpea lentil mung pea urad",
  spoon: "",
  spray: "",
  spread: "",
  sprinkle: "",
  sprout: "",
  square: "",
  squeeze: "",
  stalk: "",
  star: "anise fruit",
  stem: "ginger",
  stew: "beef meat vegetable",
  stick: "butter cinnamon",
  stock: "cube pot",
  store: "bought",
  strip: "loin steak",
  sugar: "cube pumpkin snap syrup",
  swirl: "",
  thick: "cut rice sliced udon fresh greek ripe",
  thin: "crust cut rice sliced spaghetti fresh greek ripe",
  tin: "",
  toast: "",
  top: "round sirloin",
  twist: "",
  use: "",
  warm: "broth milk naan pita rice stock tortilla water",
  water: "chestnut cracker",
  wrap: "",
  zest: "",
};

/** True if the words read as an order, such as "butter pan" or "slice onions". */
export function readsAsOrder(tokens: readonly string[]): boolean {
  const start = tokens.findIndex((token) => !ADVERB_WORDS.has(token));
  const [first, next] = start < 0 ? [] : tokens.slice(start);
  if (!first || !next || !Object.hasOwn(TWO_FACED, first)) return false;
  if (CONNECTOR_WORDS.has(next) || isParticiple(next) || /\d|[¼-¾⅐-⅞]/.test(next)) return first === "season";
  const partners = TWO_FACED[first].split(" ");
  return !singulars(next).some((form) => partners.includes(form));
}
