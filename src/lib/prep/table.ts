// The one table of what batch prep knows. To add a grain, legume or stock, add a row; to
// add a starter template, add a line to STARTERS. Nothing else needs to change.
// Shared by server and browser code.
//
// Water, yields, weights per cup and times are the build agent's own rough figures, not from
// a published source, and every one can be edited on a template.
//
// Keeping times follow US food-safety guidance (checked while building phase 9):
// - cooked leftovers: 3 to 4 days in the fridge, 3 to 4 months in the freezer
//   (USDA FSIS, "Leftovers and Food Safety")
// - soups and stews: 3 to 4 days in the fridge, 2 to 3 months in the freezer
//   (FoodSafety.gov, "Cold Food Storage Chart")
// - homemade oils with garlic or herbs: refrigerate and discard after 4 days
//   (CDC, "Botulism Prevention")
// Freezer times are about quality. Anything uncertain takes the shorter figure.
import type { PrepKind, PrepRecipe } from "./types";

export interface Figures {
  /** Grams of water for one gram of the main ingredient. */
  water: number;
  /** Grams made from one gram of the main ingredient. Null: the weight of everything in it. */
  yield: number | null;
  /** What a cup of the main ingredient weighs. */
  gramsPerCup: number;
  minutes: number;
  fridgeDays: number;
  freezerDays: number | null;
}

export interface PrepRow extends Figures {
  /** The main ingredient, as typed on a shopping list. */
  name: string;
  kind: PrepKind;
  /** Other names for the very same food. These also count when matching pantry and meals. */
  aliases?: string[];
  /** Other ingredients that take these figures, but are not the same food. */
  also?: string[];
  /** What to search FoodData Central for, dry or raw. */
  query: string;
  /** For stocks: what it makes. */
  makes?: string;
}

const MONTHS_3 = 90;

const grain = { kind: "grain", fridgeDays: 4, freezerDays: MONTHS_3 } as const;
const legume = { kind: "legume", water: 4, fridgeDays: 4, freezerDays: MONTHS_3 } as const;
const stock = { kind: "stock", gramsPerCup: 150, fridgeDays: 3, freezerDays: MONTHS_3 } as const;
const dressing = { kind: "dressing", water: 0, yield: null, minutes: 10, freezerDays: null } as const;

export const PREP_TABLE: PrepRow[] = [
  // Rice takes the short end of the guidance: it spoils the least visibly.
  { ...grain, name: "white rice", aliases: ["long grain white rice", "long grain rice"], query: "rice white raw", water: 2.5, yield: 3, gramsPerCup: 185, minutes: 25, fridgeDays: 3 },
  { ...grain, name: "brown rice", aliases: ["long grain brown rice"], query: "rice brown raw", water: 2.8, yield: 2.7, gramsPerCup: 190, minutes: 50, fridgeDays: 3 },
  { ...grain, name: "farro", aliases: ["pearled farro"], query: "farro raw", water: 4, yield: 2.4, gramsPerCup: 180, minutes: 35 },
  { ...grain, name: "quinoa", aliases: ["white quinoa"], query: "quinoa raw", water: 2.5, yield: 3, gramsPerCup: 170, minutes: 20 },
  { ...grain, name: "barley", aliases: ["pearl barley", "pearled barley"], query: "barley pearled raw", water: 3.5, yield: 3.2, gramsPerCup: 200, minutes: 45 },
  { ...grain, name: "bulgur", query: "bulgur raw", water: 2, yield: 2.8, gramsPerCup: 140, minutes: 20 },
  { ...grain, name: "millet", query: "millet raw", water: 2.4, yield: 3, gramsPerCup: 200, minutes: 30 },
  { ...grain, name: "wild rice", query: "wild rice raw", water: 4, yield: 3, gramsPerCup: 160, minutes: 55, fridgeDays: 3 },

  { ...legume, name: "black beans", query: "beans black raw", yield: 2.3, gramsPerCup: 195, minutes: 90 },
  { ...legume, name: "chickpeas", aliases: ["garbanzo beans"], query: "chickpeas raw", yield: 2.2, gramsPerCup: 200, minutes: 120 },
  { ...legume, name: "lentils", aliases: ["green lentils", "brown lentils"], query: "lentils raw", water: 3, yield: 2.5, gramsPerCup: 190, minutes: 30 },
  { ...legume, name: "red lentils", query: "lentils red raw", water: 3, yield: 2.5, gramsPerCup: 190, minutes: 20 },
  { ...legume, name: "white beans", aliases: ["cannellini beans", "cannellini", "great northern beans", "navy beans"], query: "beans white raw", yield: 2.4, gramsPerCup: 200, minutes: 90 },
  { ...legume, name: "pinto beans", query: "beans pinto raw", yield: 2.4, gramsPerCup: 195, minutes: 90 },
  { ...legume, name: "kidney beans", aliases: ["red kidney beans"], query: "beans kidney raw", yield: 2.3, gramsPerCup: 185, minutes: 90 },

  { ...stock, name: "chicken bones", also: ["chicken carcass", "chicken wings", "chicken backs", "chicken frames"], makes: "chicken stock", query: "chicken stock", water: 3, yield: 2.2, minutes: 240 },
  { ...stock, name: "beef bones", also: ["beef shank", "oxtail"], makes: "beef stock", query: "beef stock", water: 3, yield: 2, minutes: 360 },
  { ...stock, name: "mixed vegetables", also: ["vegetable scraps", "vegetable trimmings", "vegetables"], makes: "vegetable stock", query: "vegetable stock", water: 2.5, yield: 2, minutes: 60 },
  { ...stock, name: "turkey carcass", also: ["turkey bones"], makes: "turkey stock", query: "turkey stock", water: 3, yield: 2.2, minutes: 240 },
  { ...stock, name: "fish bones", also: ["fish frames", "fish heads"], makes: "fish stock", query: "fish stock", water: 2.5, yield: 2, minutes: 45, freezerDays: 60 },

  { ...dressing, name: "olive oil", query: "olive oil", gramsPerCup: 216, fridgeDays: 4 },
  { ...dressing, name: "tahini", query: "tahini", gramsPerCup: 240, fridgeDays: 4 },
  { ...dressing, name: "plain yogurt", also: ["yogurt", "greek yogurt"], query: "yogurt plain", gramsPerCup: 245, fridgeDays: 3 },
];

/** For a main ingredient not in the table, and for kinds that have no main ingredient. */
export const KIND_DEFAULTS: Record<PrepKind, Figures> = {
  grain: { water: 2.5, yield: 2.8, gramsPerCup: 180, minutes: 30, fridgeDays: 3, freezerDays: MONTHS_3 },
  legume: { water: 4, yield: 2.3, gramsPerCup: 190, minutes: 90, fridgeDays: 3, freezerDays: MONTHS_3 },
  stock: { water: 2.5, yield: 2, gramsPerCup: 150, minutes: 120, fridgeDays: 3, freezerDays: MONTHS_3 },
  dressing: { water: 0, yield: null, gramsPerCup: 240, minutes: 10, fridgeDays: 3, freezerDays: null },
  sauce: { water: 0, yield: null, gramsPerCup: 240, minutes: 30, fridgeDays: 3, freezerDays: MONTHS_3 },
  other: { water: 0, yield: null, gramsPerCup: 200, minutes: 30, fridgeDays: 3, freezerDays: MONTHS_3 },
};

/** What one counted thing weighs, for inputs given as "2 carrots". */
export const ITEM_GRAMS: [RegExp, number][] = [
  [/\bgarlic\b/, 5],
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
  [/\b(?:parsley|dill|basil|cilantro|mint|chive|herb)\b/, 0.25],
];

/** Shown wherever dry kidney beans are an ingredient (FDA, "Natural Toxins in Food"). */
export const KIDNEY_BEAN_WARNING =
  "Dry kidney beans must be fully boiled: soak them at least 5 hours, then boil them in fresh water for at least 30 minutes. Undercooked beans can make you ill.";

type Line = [name: string, qty: number, unit: PrepRecipe["inputs"][number]["unit"], grams: number];

export interface Starter {
  name: string;
  kind: PrepKind;
  mainInput: string;
  /** Beside the main ingredient and water, which come from the table. */
  main: Line;
  others: Line[];
  note?: string;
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
];
