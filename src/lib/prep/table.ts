// The one table of what batch prep knows. To add a grain, vegetable or protein, add a row; to
// add a starter template, add a line to STARTERS. Nothing else needs to change.
// Shared by server and browser code.
//
// Water, vinegar, yields, weights per cup and cooking times (for every cooking method) are the
// build agent's own rough figures, not from a published source, and every one can be edited on
// a template.
//
// Figures that follow outside guidance (links and how each was read are in
// verification/phase-9/BUILD_NOTES.md):
// - cooked leftovers: 3 to 4 days in the fridge, 3 to 4 months in the freezer (USDA FSIS)
// - soups and stews: 3 to 4 days, 2 to 3 months (FoodSafety.gov, cold storage chart)
// - homemade oils with garlic or herbs: discard after 4 days (CDC)
// - hard-cooked eggs: use within 1 week (FDA)
// - cooked poultry: 3 to 4 days, 2 to 6 months (FoodSafety.gov, cold storage chart)
// - quick refrigerator pickles: 2 weeks (University of Wisconsin Extension)
// - sauerkraut: 3 tablespoons of salt to 5 lb of cabbage; fully fermented in 3 to 4 weeks at
//   70 to 75°F; then several months in the fridge (National Center for Home Food Preservation)
// - sauerkraut salt: 2 to 2.5% of the cabbage's weight (Colorado State Extension)
// Freezer times are about quality. Anything uncertain takes the shorter figure.
import type { Method, PrepInput, PrepKind } from "./types";

/** What changes with the cooking method. */
export interface MethodFigures {
  /** Grams of water for one gram of the main ingredient. */
  water: number;
  /** Grams made from one gram of the main ingredient. Null: the weight of everything in it. */
  yield: number | null;
  minutes: number;
}

export interface Defaults {
  /** The methods that make sense, the one to prefer first. */
  methods: Partial<Record<Method, MethodFigures>>;
  /** What a cup of the main ingredient weighs. */
  gramsPerCup: number;
  fridgeDays: number;
  freezerDays: number | null;
  /** Days before it can be eaten, for ferments. */
  readyDays?: number;
  /** Grams of vinegar for one gram of the main ingredient, for quick pickles. */
  vinegar?: number;
  /** Grams of salt for one gram of the main ingredient, for ferments. */
  salt?: number;
}

export interface PrepRow extends Defaults {
  /** Weight per cup of the finished food, distinct from the dry input. */
  cookedGramsPerCup?: number;
  /** The main ingredient, as typed on a shopping list. */
  name: string;
  kind: PrepKind;
  /** Other names for the very same food. These also count when matching pantry and meals. */
  aliases?: string[];
  /** Other ingredients that take these figures, but are not the same food. */
  also?: string[];
  /** What to search FoodData Central for, dry or raw. */
  query: string;
  /** What it makes, when that has a name of its own: "chicken stock", "sauerkraut". */
  makes?: string;
  /** Other things a meal may call what it makes. */
  covers?: string[];
  /** It stands in only for its own name: a boiled egg can't be scrambled. */
  nameOnly?: boolean;
  /** A short note about cooking it safely. */
  safety?: string;
}

const MONTHS_3 = 90;

type Figure = [water: number, yieldPer: number | null, minutes: number];
const figure = ([water, yieldPer, minutes]: Figure): MethodFigures => ({ water, yield: yieldPer, minutes });

const grainMethods = (stovetop: Figure, riceCooker: Figure, pressure?: Figure): Defaults["methods"] => ({
  rice_cooker: figure(riceCooker),
  stovetop: figure(stovetop),
  ...(pressure && { pressure_cooker: figure(pressure) }),
});
const potMethods = (stovetop: Figure, pressure: Figure): Defaults["methods"] => ({
  pressure_cooker: figure(pressure),
  stovetop: figure(stovetop),
});
const noCooking = (water: number, yieldPer: number | null, minutes: number): Defaults["methods"] => ({
  none: { water, yield: yieldPer, minutes },
});
const inOven = (yieldPer: number, minutes: number): Defaults["methods"] => ({
  oven: { water: 0, yield: yieldPer, minutes },
});

const grain = { kind: "grain", fridgeDays: 4, freezerDays: MONTHS_3 } as const;
const legume = { kind: "legume", fridgeDays: 4, freezerDays: MONTHS_3 } as const;
const stock = { kind: "stock", gramsPerCup: 150, fridgeDays: 3, freezerDays: MONTHS_3 } as const;
const dressing = { kind: "dressing", methods: noCooking(0, null, 10), freezerDays: null } as const;
const protein = { kind: "protein", gramsPerCup: 140, fridgeDays: 3, freezerDays: MONTHS_3 } as const;
const roast = { kind: "roasted_veg", gramsPerCup: 120, fridgeDays: 3, freezerDays: MONTHS_3 } as const;
const pickle = { kind: "pickle", gramsPerCup: 120, fridgeDays: 14, freezerDays: null } as const;
const ferment = {
  kind: "ferment",
  gramsPerCup: 90,
  fridgeDays: 60,
  freezerDays: null,
  readyDays: 21,
  salt: 0.0225,
  methods: noCooking(0, 0.9, 0),
} as const;

/** Safe temperatures from FDA's "Safe Food Handling" and egg safety pages. */
const POULTRY = "Cook until the thickest part reaches 165°F (74°C).";
const EGGS = "Cook until the yolks and whites are firm.";
const ANY_PROTEIN =
  "Check the temperature inside: poultry 165°F (74°C), ground meat 160°F (71°C), fish and whole cuts of beef, pork or lamb 145°F (63°C), with a 3-minute rest for the meat.";

export const PREP_TABLE: PrepRow[] = [
  // Rice takes the short end of the guidance: it spoils the least visibly.
  { ...grain, name: "white rice", cookedGramsPerCup: 195, aliases: ["long grain white rice", "long grain rice"], query: "rice white raw", gramsPerCup: 185, fridgeDays: 3, methods: grainMethods([2.5, 3, 25], [1.7, 2.6, 30], [1.4, 2.3, 20]) },
  { ...grain, name: "brown rice", cookedGramsPerCup: 195, aliases: ["long grain brown rice"], query: "rice brown raw", gramsPerCup: 190, fridgeDays: 3, methods: grainMethods([2.8, 2.7, 50], [2.2, 2.6, 60], [1.5, 2.4, 40]) },
  { ...grain, name: "farro", cookedGramsPerCup: 190, aliases: ["pearled farro"], query: "farro raw", gramsPerCup: 180, methods: grainMethods([4, 2.4, 35], [2.5, 2.4, 45], [2.5, 2.4, 30]) },
  { ...grain, name: "quinoa", aliases: ["white quinoa"], query: "quinoa raw", gramsPerCup: 170, methods: grainMethods([2.5, 3, 20], [2, 2.8, 25], [1.7, 2.7, 15]) },
  { ...grain, name: "barley", aliases: ["pearl barley", "pearled barley"], query: "barley pearled raw", gramsPerCup: 200, methods: grainMethods([3.5, 3.2, 45], [3, 3, 55], [2.8, 3, 35]) },
  { ...grain, name: "bulgur", query: "bulgur raw", gramsPerCup: 140, methods: grainMethods([2, 2.8, 20], [1.8, 2.7, 25]) },
  { ...grain, name: "millet", query: "millet raw", gramsPerCup: 200, methods: grainMethods([2.4, 3, 30], [2.2, 2.9, 35], [2, 2.8, 20]) },
  { ...grain, name: "wild rice", query: "wild rice raw", gramsPerCup: 160, fridgeDays: 3, methods: grainMethods([4, 3, 55], [3, 3, 65], [3, 3, 45]) },

  { ...legume, name: "black beans", query: "beans black raw", gramsPerCup: 195, methods: potMethods([4, 2.3, 90], [3, 2.2, 55]) },
  { ...legume, name: "chickpeas", aliases: ["garbanzo beans"], query: "chickpeas raw", gramsPerCup: 200, methods: potMethods([4, 2.2, 120], [3, 2.1, 70]) },
  { ...legume, name: "lentils", cookedGramsPerCup: 198, aliases: ["green lentils", "brown lentils"], query: "lentils raw", gramsPerCup: 190, methods: potMethods([3, 2.5, 30], [2.5, 2.4, 25]) },
  { ...legume, name: "red lentils", query: "lentils red raw", gramsPerCup: 190, methods: potMethods([3, 2.5, 20], [2.5, 2.4, 15]) },
  { ...legume, name: "white beans", aliases: ["cannellini beans", "cannellini", "great northern beans", "navy beans"], query: "beans white raw", gramsPerCup: 200, methods: potMethods([4, 2.4, 90], [3, 2.3, 55]) },
  { ...legume, name: "pinto beans", query: "beans pinto raw", gramsPerCup: 195, methods: potMethods([4, 2.4, 90], [3, 2.3, 55]) },
  { ...legume, name: "kidney beans", aliases: ["red kidney beans"], query: "beans kidney raw", gramsPerCup: 185, methods: potMethods([4, 2.3, 90], [3, 2.2, 55]) },

  { ...stock, name: "chicken bones", also: ["chicken carcass", "chicken wings", "chicken backs", "chicken frames"], makes: "chicken stock", query: "chicken stock", methods: potMethods([3, 2.2, 240], [2.2, 2, 90]) },
  { ...stock, name: "beef bones", also: ["beef shank", "oxtail"], makes: "beef stock", query: "beef stock", methods: potMethods([3, 2, 360], [2, 1.8, 150]) },
  { ...stock, name: "mixed vegetables", also: ["vegetable scraps", "vegetable trimmings", "vegetables"], makes: "vegetable stock", query: "vegetable stock", methods: potMethods([2.5, 2, 60], [2, 1.9, 30]) },
  { ...stock, name: "turkey carcass", also: ["turkey bones"], makes: "turkey stock", query: "turkey stock", methods: potMethods([3, 2.2, 240], [2.2, 2, 90]) },
  { ...stock, name: "fish bones", also: ["fish frames", "fish heads"], makes: "fish stock", query: "fish stock", freezerDays: 60, methods: potMethods([2.5, 2, 45], [2, 1.9, 20]) },

  { ...dressing, name: "olive oil", query: "olive oil", gramsPerCup: 216, fridgeDays: 4 },
  { ...dressing, name: "tahini", query: "tahini", gramsPerCup: 240, fridgeDays: 4 },
  { ...dressing, name: "plain yogurt", also: ["yogurt", "greek yogurt"], query: "yogurt plain", gramsPerCup: 245, fridgeDays: 3 },

  { ...protein, name: "chicken thighs", query: "chicken thigh meat raw", safety: POULTRY, methods: { oven: figure([0, 0.7, 35]), stovetop: figure([0, 0.7, 20]), pressure_cooker: figure([0.5, 0.68, 25]) } },
  { ...protein, name: "chicken breast", aliases: ["chicken breasts"], query: "chicken breast raw", safety: POULTRY, methods: { oven: figure([0, 0.72, 30]), stovetop: figure([0, 0.72, 20]), pressure_cooker: figure([0.5, 0.7, 25]) } },
  { ...protein, name: "tofu", aliases: ["firm tofu", "extra firm tofu"], makes: "baked tofu", query: "tofu raw firm", gramsPerCup: 250, methods: inOven(0.75, 35) },
  { ...protein, name: "eggs", makes: "hard-boiled eggs", covers: ["boiled eggs", "hard boiled eggs"], nameOnly: true, query: "egg whole raw", gramsPerCup: 243, fridgeDays: 7, freezerDays: null, safety: EGGS, methods: { stovetop: figure([2, 1, 20]), pressure_cooker: figure([0.5, 1, 15]) } },

  { ...roast, name: "broccoli", query: "broccoli raw", methods: inOven(0.75, 25) },
  { ...roast, name: "cauliflower", query: "cauliflower raw", methods: inOven(0.75, 30) },
  { ...roast, name: "bell pepper", also: ["bell peppers", "red bell pepper", "peppers"], query: "peppers bell red raw", methods: inOven(0.7, 25) },
  { ...roast, name: "red onion", also: ["onion", "onions"], query: "onions red raw", methods: inOven(0.7, 30) },
  { ...roast, name: "sweet potato", also: ["sweet potatoes"], query: "sweet potato raw", methods: inOven(0.75, 35) },
  { ...roast, name: "carrots", query: "carrots raw", methods: inOven(0.75, 35) },
  { ...roast, name: "potatoes", query: "potatoes raw", methods: inOven(0.75, 40) },
  { ...roast, name: "butternut squash", also: ["squash", "pumpkin"], query: "squash butternut raw", methods: inOven(0.75, 40) },
  { ...roast, name: "brussels sprouts", query: "brussels sprouts raw", methods: inOven(0.75, 30) },
  { ...roast, name: "zucchini", also: ["courgettes"], query: "zucchini raw", methods: inOven(0.7, 20) },
  { ...roast, name: "eggplant", also: ["aubergine"], query: "eggplant raw", methods: inOven(0.65, 30) },
  { ...roast, name: "mushrooms", query: "mushrooms white raw", methods: inOven(0.6, 25) },
  { ...roast, name: "green beans", query: "green beans raw", methods: inOven(0.8, 20) },
  { ...roast, name: "beets", query: "beets raw", methods: inOven(0.8, 50) },
  { ...roast, name: "parsnips", query: "parsnips raw", methods: inOven(0.75, 35) },
  { ...roast, name: "asparagus", query: "asparagus raw", methods: inOven(0.8, 15) },

  { ...pickle, name: "red onion", also: ["onion", "onions"], makes: "pickled red onion", covers: ["pickled onion"], query: "onions red raw", vinegar: 0.8, methods: noCooking(0.4, 1, 20) },
  { ...pickle, name: "cucumbers", also: ["pickling cucumbers", "persian cucumbers"], makes: "pickled cucumbers", query: "cucumber with peel raw", vinegar: 0.5, methods: noCooking(0.5, 1, 20) },
  { ...pickle, name: "carrots", makes: "pickled carrots", query: "carrots raw", vinegar: 0.5, methods: noCooking(0.5, 1, 20) },
  { ...pickle, name: "radishes", makes: "pickled radishes", query: "radishes raw", vinegar: 0.5, methods: noCooking(0.5, 1, 20) },
  { ...pickle, name: "jalapenos", makes: "pickled jalapenos", query: "peppers jalapeno raw", vinegar: 0.5, methods: noCooking(0.5, 1, 20) },

  { ...ferment, name: "cabbage", aliases: ["green cabbage", "white cabbage"], makes: "sauerkraut", covers: ["kraut"], query: "cabbage raw" },
  { ...ferment, name: "red cabbage", makes: "red sauerkraut", query: "cabbage red raw" },
  { ...ferment, name: "napa cabbage", query: "cabbage napa raw" },
  { ...ferment, name: "carrots", query: "carrots raw" },
  { ...ferment, name: "radishes", also: ["daikon"], query: "radishes raw" },
  { ...ferment, name: "turnips", query: "turnips raw" },
];

/** For a main ingredient not in the table, and for kinds that have no main ingredient. */
export const KIND_DEFAULTS: Record<PrepKind, Defaults> = {
  grain: { methods: grainMethods([2.5, 2.8, 30], [1.8, 2.7, 35], [1.6, 2.6, 25]), gramsPerCup: 180, fridgeDays: 3, freezerDays: MONTHS_3 },
  legume: { methods: potMethods([4, 2.3, 90], [3, 2.2, 60]), gramsPerCup: 190, fridgeDays: 3, freezerDays: MONTHS_3 },
  stock: { methods: potMethods([2.5, 2, 120], [2, 1.9, 60]), gramsPerCup: 150, fridgeDays: 3, freezerDays: MONTHS_3 },
  dressing: { methods: noCooking(0, null, 10), gramsPerCup: 240, fridgeDays: 3, freezerDays: null },
  sauce: { methods: { stovetop: figure([0, null, 30]), ...noCooking(0, null, 15) }, gramsPerCup: 240, fridgeDays: 3, freezerDays: MONTHS_3 },
  protein: { methods: { oven: figure([0, 0.72, 35]), stovetop: figure([0, 0.72, 25]), pressure_cooker: figure([0.5, 0.7, 30]) }, gramsPerCup: 140, fridgeDays: 3, freezerDays: MONTHS_3 },
  roasted_veg: { methods: inOven(0.75, 35), gramsPerCup: 120, fridgeDays: 3, freezerDays: MONTHS_3 },
  pickle: { methods: noCooking(0.5, 1, 20), gramsPerCup: 120, fridgeDays: 14, freezerDays: null, vinegar: 0.5 },
  ferment: { methods: noCooking(0, 0.9, 0), gramsPerCup: 90, fridgeDays: 60, freezerDays: null, readyDays: 21, salt: 0.0225 },
  other: {
    methods: {
      stovetop: figure([0, null, 30]),
      oven: figure([0, null, 30]),
      pressure_cooker: figure([0, null, 30]),
      rice_cooker: figure([0, null, 30]),
      ...noCooking(0, null, 15),
    },
    gramsPerCup: 200,
    fridgeDays: 3,
    freezerDays: MONTHS_3,
  },
};

/**
 * What one person gets of each kind of prep in a lunch bowl, in grams. These are rough figures
 * for putting a bowl together; a template can say otherwise.
 */
export const BOWL_GRAMS: Record<PrepKind, number> = {
  grain: 180,
  roasted_veg: 150,
  legume: 150,
  protein: 120,
  pickle: 40,
  ferment: 40,
  dressing: 30,
  sauce: 40,
  stock: 0,
  other: 100,
};

export const UNKNOWN_PROTEIN_SAFETY = ANY_PROTEIN;

/** What one counted thing weighs, for inputs given as "2 carrots". */
export const ITEM_GRAMS: [RegExp, number][] = [
  [/\bgarlic\b/, 5],
  [/\bbell pepper\b/, 150],
  [/\bjalapeno\b/, 15],
  [/\bsweet potato\b/, 200],
  [/\bpotato\b/, 170],
  [/\bcucumber\b/, 300],
  [/\bonion\b/, 150],
  [/\bcarrot\b/, 60],
  [/\bcelery\b/, 40],
  [/\bleek\b/, 150],
  [/\btomato\b/, 120],
  [/\blemon\b/, 85],
  [/\blime\b/, 65],
  [/\begg\b/, 50],
  [/\bbay leaf\b/, 0.2],
];

/** Grams per millilitre, where it is far from water's 1. */
export const DENSITIES: [RegExp, number][] = [
  [/\boil\b/, 0.91],
  [/\b(?:honey|syrup|molasses)\b/, 1.4],
  [/\bsalt\b/, 1.2],
  [/\bsugar\b/, 0.85],
  [/\b(?:parsley|dill|basil|cilantro|mint|chive|herb)\b/, 0.25],
];

/** Shown wherever dry kidney beans are an ingredient (FDA, "Natural Toxins in Food"). */
export const KIDNEY_BEAN_WARNING =
  "Dry kidney beans must be fully boiled: soak them at least 5 hours, then boil them in fresh water for at least 30 minutes. Undercooked beans can make you ill.";

type Line = [name: string, qty: number, unit: NonNullable<PrepInput["unit"]>, grams: number];

export interface Starter {
  name: string;
  kind: PrepKind;
  /** Empty for a mix that is built around nothing in particular. */
  mainInput: string;
  /** Beside it, water, vinegar and a ferment's salt come from the table. */
  main?: Line;
  others: Line[];
  note?: string;
  /** Which wave of starters it came in. Each wave is added to a household once. */
  wave?: 2 | 3;
  /** Made to be eaten at breakfast, and how many servings one batch makes. */
  breakfast?: { portions: number; method: Method; minutes: number; fridgeDays: number; freezerDays: number };
}

const SALT: Line = ["salt", 0.5, "tsp", 3];
const cooked = (name: string, kind: "grain" | "legume", main: string, grams: number): Starter => ({
  name,
  kind,
  mainInput: main,
  main: [main, 1, "cup", grams],
  others: [SALT],
});
const AROMATICS: Line[] = [
  ["onion", 1, "item", 150],
  ["carrots", 2, "item", 120],
  ["celery", 2, "item", 80],
];
const SEASONED: Line[] = [
  ["olive oil", 1, "tbsp", 13.5],
  ["salt", 1, "tsp", 6],
];
const chicken = (name: string, main: string): Starter => ({
  name,
  kind: "protein",
  mainInput: main,
  main: [main, 2, "lb", 907],
  others: SEASONED,
  wave: 2,
});
const mix = (name: string, vegetables: Line[]): Starter => ({
  name,
  kind: "roasted_veg",
  mainInput: "",
  others: [...vegetables, ["olive oil", 2, "tbsp", 27], ["salt", 1, "tsp", 6]],
  wave: 2,
});
const quick = (name: string, main: Line): Starter => ({
  name,
  kind: "pickle",
  mainInput: main[0],
  main,
  others: [["sugar", 1, "tbsp", 12.5], ["salt", 1, "tsp", 6]],
  wave: 2,
});

export const STARTERS: Starter[] = [
  cooked("White rice", "grain", "white rice", 185),
  cooked("Brown rice", "grain", "brown rice", 190),
  cooked("Farro", "grain", "farro", 180),
  cooked("Quinoa", "grain", "quinoa", 170),
  cooked("Barley", "grain", "barley", 200),
  cooked("Black beans", "legume", "black beans", 195),
  cooked("Chickpeas", "legume", "chickpeas", 200),
  cooked("Lentils", "legume", "lentils", 190),
  cooked("White beans", "legume", "white beans", 200),
  { name: "Chicken stock", kind: "stock", mainInput: "chicken bones", main: ["chicken bones", 2, "lb", 907], others: AROMATICS },
  { name: "Vegetable stock", kind: "stock", mainInput: "mixed vegetables", main: ["mixed vegetables", 2, "lb", 907], others: [] },
  { name: "Beef stock", kind: "stock", mainInput: "beef bones", main: ["beef bones", 3, "lb", 1361], others: AROMATICS },
  {
    name: "Vinaigrette",
    kind: "dressing",
    mainInput: "olive oil",
    main: ["olive oil", 6, "tbsp", 81],
    others: [["red wine vinegar", 2, "tbsp", 30], ["dijon mustard", 1, "tsp", 5], SALT],
  },
  {
    name: "Lemon tahini dressing",
    kind: "dressing",
    mainInput: "tahini",
    main: ["tahini", 0.25, "cup", 60],
    others: [["lemon juice", 3, "tbsp", 45], ["garlic", 1, "clove", 5], ["water", 3, "tbsp", 45], SALT],
  },
  {
    name: "Yogurt herb dressing",
    kind: "dressing",
    mainInput: "plain yogurt",
    main: ["plain yogurt", 1, "cup", 245],
    others: [["parsley", 0.25, "cup", 15], ["lemon juice", 1, "tbsp", 15], ["garlic", 1, "clove", 5], SALT],
  },
  chicken("Chicken thighs", "chicken thighs"),
  chicken("Chicken breast", "chicken breast"),
  { name: "Baked tofu", kind: "protein", mainInput: "tofu", main: ["tofu", 14, "oz", 396.9], others: SEASONED, wave: 2 },
  { name: "Hard-boiled eggs", kind: "protein", mainInput: "eggs", main: ["eggs", 6, "item", 300], others: [], wave: 2 },
  mix("Sheet-pan vegetables", [
    ["broccoli", 1, "lb", 453.6],
    ["bell pepper", 2, "item", 300],
    ["red onion", 1, "item", 150],
  ]),
  mix("Roasted root vegetables", [
    ["sweet potato", 1, "lb", 453.6],
    ["carrots", 1, "lb", 453.6],
    ["red onion", 1, "item", 150],
  ]),
  quick("Pickled red onion", ["red onion", 2, "item", 300]),
  quick("Pickled cucumbers", ["cucumbers", 1, "lb", 453.6]),
  { name: "Sauerkraut", kind: "ferment", mainInput: "cabbage", main: ["cabbage", 2, "lb", 907.2], others: [], wave: 2 },
  // Breakfasts made ahead (wave 3). Cooked egg and grain dishes keep 3 to 4 days (USDA leftovers
  // guidance), and are frozen for the shorter of the quality figures.
  {
    name: "Baked oatmeal",
    kind: "other",
    mainInput: "",
    others: [
      ["rolled oats", 3, "cup", 240],
      ["milk", 2, "cup", 488],
      ["eggs", 2, "item", 100],
      ["banana", 2, "item", 240],
      ["maple syrup", 3, "tbsp", 60],
      ["baking powder", 1, "tsp", 4],
      ["cinnamon", 1, "tsp", 2.6],
      ["salt", 0.25, "tsp", 1.5],
    ],
    wave: 3,
    breakfast: { portions: 6, method: "oven", minutes: 45, fridgeDays: 4, freezerDays: 60 },
  },
  {
    name: "Egg muffins",
    kind: "other",
    mainInput: "",
    others: [
      ["eggs", 8, "item", 400],
      ["spinach", 1, "cup", 30],
      ["bell pepper", 1, "item", 150],
      ["onion", 0.5, "item", 75],
      ["olive oil", 1, "tbsp", 13.5],
      ["salt", 0.5, "tsp", 3],
    ],
    wave: 3,
    breakfast: { portions: 4, method: "oven", minutes: 30, fridgeDays: 4, freezerDays: 60 },
  },
];

/** Shown for any batch made with eggs that isn't a plain hard-boiled egg (USDA FSIS, egg products). */
export const EGG_DISH_SAFETY = "Cook egg dishes until the center reaches 160°F (71°C).";
