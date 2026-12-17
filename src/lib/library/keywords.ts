// What a recipe's own keywords and category say it is. One table serves imported lines, saved
// pages and pasted links alike. To teach it a new word, add a row.
// Shared by server and browser code, so this file must not import anything server-only.
import { MEAL_TYPES, type CardCheck, type Course, type MealType, type Sorting } from "./types";

interface Meaning {
  meals?: MealType[];
  course?: Course;
}

/** Keywords and category values, in any case, with or without hyphens or a plural "s". */
const TABLE: Record<string, Meaning> = {
  // Which meal.
  dinner: { meals: ["dinner"] },
  supper: { meals: ["dinner"] },
  main: { meals: ["dinner"], course: "main" },
  "main course": { meals: ["dinner"], course: "main" },
  "main dish": { meals: ["dinner"], course: "main" },
  "main meal": { meals: ["dinner"], course: "main" },
  entree: { meals: ["dinner"], course: "main" },
  "weeknight meal": { meals: ["dinner"] },
  "weeknight dinner": { meals: ["dinner"] },
  "sheet pan dinner": { meals: ["dinner"] },
  "one pot meal": { meals: ["dinner"] },
  lunch: { meals: ["lunch"] },
  sandwich: { meals: ["lunch"] },
  salad: { meals: ["lunch", "dinner"] },
  breakfast: { meals: ["breakfast"] },
  brunch: { meals: ["breakfast"] },
  // Extras.
  side: { course: "side" },
  "side dish": { course: "side" },
  starter: { course: "side" },
  appetizer: { course: "side" },
  sauce: { course: "sauce" },
  condiment: { course: "condiment" },
  dressing: { course: "dressing" },
  "salad dressing": { course: "dressing" },
  vinaigrette: { course: "dressing" },
  bread: { course: "bread" },
  baking: { course: "baked" },
  "baked good": { course: "baked" },
  dessert: { course: "dessert" },
  snack: { course: "snack" },
  drink: { course: "drink" },
  cocktail: { course: "drink" },
  beverage: { course: "drink" },
};

/** Cuisine keywords, as they are shown on a card. */
const CUISINES = [
  "African", "American", "Asian", "Australian", "Brazilian", "British", "Cajun", "Caribbean", "Chinese", "Creole",
  "Cuban", "Eastern European", "Ethiopian", "European", "Filipino", "French", "German", "Greek", "Hawaiian", "Indian",
  "Indonesian", "Irish", "Israeli", "Italian", "Jamaican", "Japanese", "Jewish", "Korean", "Latin American", "Lebanese",
  "Malaysian", "Mediterranean", "Mexican", "Middle Eastern", "Moroccan", "North African", "Persian", "Peruvian", "Polish",
  "Portuguese", "Russian", "Scandinavian", "South American", "Southeast Asian", "Southern", "Southwestern", "Spanish",
  "Swedish", "Tex-Mex", "Thai", "Turkish", "Vietnamese",
];

/** Keywords that promise a dish takes 30 minutes or less. */
const QUICK = ["quick", "30 minutes or less", "30 minute meal", "30 minute meals", "under 30 minutes"];

const singular = (word: string) =>
  /(?:ch|sh)es$/.test(word) ? word.slice(0, -2) : word.length > 3 && /[^s]s$/.test(word) ? word.slice(0, -1) : word;

/** One spelling for matching: no case, accents, hyphens or plural. */
export const keywordKey = (value: string): string =>
  value
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .map(singular)
    .join(" ");

const MEANINGS = new Map(Object.entries(TABLE).map(([word, meaning]) => [keywordKey(word), meaning]));
const CUISINE_NAMES = new Map(CUISINES.map((name) => [keywordKey(name), name]));
const QUICK_KEYS = new Set(QUICK.map(keywordKey));

/**
 * True if the tables above know this keyword. Such a keyword is kept as it is, even where it
 * would otherwise look like part of a cooking step ("Under 30 Minutes").
 */
export const isSortingWord = (value: string): boolean => {
  const key = keywordKey(value);
  return MEANINGS.has(key) || CUISINE_NAMES.has(key) || QUICK_KEYS.has(key);
};

/** A value and its parts: "Lunch / Dinner" says both. */
const pieces = (value: string): string[] => {
  const parts = value.split(/[,;|/&]|\band\b/i);
  return parts.length > 1 ? [value, ...parts] : [value];
};

/** Which of several extra kinds wins, most telling first: "Baking, Bread" is a bread. */
const EXTRA_ORDER: Course[] = ["dressing", "sauce", "condiment", "bread", "dessert", "drink", "snack", "baked", "side"];

const ordered = (types: Set<MealType>) => MEAL_TYPES.filter((type) => types.has(type));

/**
 * The meal types and course that keywords and category values give. "Main" makes a main;
 * otherwise any extra word makes that extra, even beside "Dinner"; otherwise a meal makes a
 * main. An empty list and a null course mean they leave it open.
 */
export function sortByKeywords(values: readonly string[]): Sorting {
  const meals = new Set<MealType>();
  const courses = new Set<Course>();
  for (const piece of values.flatMap(pieces)) {
    const meaning = MEANINGS.get(keywordKey(piece));
    for (const meal of meaning?.meals ?? []) meals.add(meal);
    if (meaning?.course) courses.add(meaning.course);
  }
  const extra = EXTRA_ORDER.find((course) => courses.has(course));
  return { mealTypes: ordered(meals), course: courses.has("main") ? "main" : (extra ?? (meals.size ? "main" : null)) };
}

/** The first keyword that names a cuisine, or null. */
export function cuisineByKeywords(values: readonly string[]): string | null {
  for (const piece of values.flatMap(pieces)) {
    const name = CUISINE_NAMES.get(keywordKey(piece));
    if (name) return name;
  }
  return null;
}

export const saysQuick = (values: readonly string[]): boolean =>
  values.some((value) => [value, ...pieces(value)].some((piece) => QUICK_KEYS.has(keywordKey(piece))));

const isMeal = (type: MealType) => type === "breakfast" || type === "lunch" || type === "dinner";

/** An AI answer as a sorting. An answer that only says "dessert" is saying what course it is. */
export function aiSorting(mealTypes: readonly MealType[], course: Course | null): Sorting {
  const meals = mealTypes.filter(isMeal);
  const said = (["dessert", "snack", "side"] as const).find((type) => mealTypes.includes(type));
  return { mealTypes: meals, course: course ?? (meals.length ? null : (said ?? null)) };
}

/**
 * Puts the two opinions together. The keywords are kept wherever they say anything, and the AI
 * fills in the rest. A disagreement, a recipe that came with no keywords or category at all, and
 * a main with no meal type go on the Check these list.
 */
export function reconcile(
  keywords: Sorting,
  ai: Sorting,
  options: { unsorted: boolean },
): { mealTypes: MealType[]; course: Course; check: CardCheck | null } {
  const course = keywords.course ?? ai.course ?? "main";
  const mealTypes = keywords.mealTypes.length ? keywords.mealTypes : ai.mealTypes;
  const courseClash = keywords.course !== null && ai.course !== null && keywords.course !== ai.course;
  const mealClash =
    keywords.mealTypes.length > 0 && ai.mealTypes.length > 0 && !ai.mealTypes.some((type) => keywords.mealTypes.includes(type));
  const reason: CardCheck["reason"] | null =
    courseClash || mealClash
      ? "disagree"
      : options.unsorted
        ? "unsorted"
        : course === "main" && !mealTypes.length
          ? "no-meal-type"
          : null;
  return { mealTypes, course, check: reason ? { reason, keywords, ai } : null };
}
