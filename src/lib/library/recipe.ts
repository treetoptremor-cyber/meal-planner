// Turning what a recipe source said, and what the AI read of it, into a card's values. Pasted
// links with recipe data, the save button and imported files all come through here.
import { gramsFor, isWeightUnit } from "@/lib/pantry/amounts";
import { shortValue, type Extraction, type LinkContent } from "./extract";
import { aiSorting, cuisineByKeywords, isSortingWord, reconcile, saysQuick, sortByKeywords } from "./keywords";
import {
  LIBRARY_LIMITS,
  MEAL_TYPES,
  type CardCheck,
  type Course,
  type MealType,
  type RecipeData,
  type StoredIngredient,
} from "./types";

type Times = NonNullable<RecipeData["times"]>;

/** A recipe as a page or a file gave it, already cut down to the fields the app keeps. */
export interface RecipeSource {
  title: string;
  author: string | null;
  lines: string[];
  yield?: string;
  cuisine: string[];
  category: string[];
  keywords: string[];
  times: Times;
  /** Some line, or part of one, read as a cooking step and was left out. */
  dropped: boolean;
}

export const DOESNT_KEEP = "doesn't keep";
/** A tag the user retyped may have a curly apostrophe or other case. */
export const hasTag = (tags: readonly string[], tag: string) =>
  tags.some((value) => value.trim().toLowerCase().replace(/’/g, "'") === tag);
export const PACKS_WELL = "packs well";

const within = (minutes: number) => (minutes > 0 && minutes <= LIBRARY_LIMITS.cookMinutes ? minutes : null);

/** Minutes from an ISO 8601 duration such as "PT1H30M", or null. */
export function minutesOf(duration: string | undefined): number | null {
  const match = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:\d+(?:\.\d+)?S)?)?$/i.exec(duration?.trim() ?? "");
  if (!match) return null;
  const [, days, hours, minutes] = match.map((part) => Number(part ?? 0));
  return within(days * 1440 + hours * 60 + minutes);
}

/** Minutes from a time as a file may give it: "PT45M", "1 hr 15 min", "45 minutes" or "45". */
export function timeOf(time: string | undefined): number | null {
  const iso = minutesOf(time);
  if (iso !== null) return iso;
  const match =
    /^(?:about\s+)?(?:(\d+)\s*(?:days?|d)\b[\s,]*)?(?:(\d+(?:\.\d+)?)\s*(?:hours?|hrs?|h)\b\.?[\s,]*(?:and\s+)?)?(?:(\d+)\s*(?:minutes?|mins?|m)?\.?)?$/i.exec(
      time?.trim() || "-",
    );
  if (!match) return null;
  const [, days, hours, minutes] = match.map((part) => Number(part ?? 0));
  return within(Math.round(days * 1440 + hours * 60 + minutes));
}

/** The total time, or its parts added up. */
export function recipeMinutes(times: Times): number | null {
  const parts = (timeOf(times.prep) ?? 0) + (timeOf(times.cook) ?? 0);
  return timeOf(times.total) ?? within(parts);
}

/** "4", "4 servings", "Serves 4-6". Yields like "24 cookies" say nothing about servings. */
export function servingsOf(text: string | undefined): number | null {
  const match = /^\s*(?:serves|servings?:?|makes|yield:?)?\s*(\d{1,3})(?:\s*(?:-|–|to)\s*\d{1,3})?\s*(servings?|portions?|people|persons?)?\s*$/i.exec(
    text ?? "",
  );
  if (!match || (/^\s*makes\b/i.test(text!) && !match[2])) return null;
  const servings = Number(match[1]);
  return servings >= 1 && servings <= 100 ? servings : null;
}

/** What the AI is sent for a recipe. The same recipe gives the same content however it arrived. */
export function recipeContent(source: Omit<RecipeSource, "author" | "dropped">): LinkContent {
  const times = Object.fromEntries(
    (["prep", "cook", "total"] as const).flatMap((part) => (source.times[part] ? [[part, source.times[part]]] : [])),
  ) as Times;
  return {
    kind: "recipe-data",
    title: source.title,
    servings: source.yield || undefined,
    cuisine: source.cuisine.length ? source.cuisine.slice(0, 5) : undefined,
    category: source.category.length ? source.category.slice(0, 5) : undefined,
    keywords: source.keywords.length ? source.keywords.slice(0, 20) : undefined,
    times: Object.keys(times).length ? times : undefined,
    ingredientLines: source.lines,
  };
}

/** What is kept of a source so the card can be read, or read again, without it. */
export function recipeData(source: RecipeSource): RecipeData {
  const times = recipeContent(source).times;
  return {
    title: source.title,
    ...(source.yield ? { servings: source.yield } : {}),
    ...(source.cuisine.length ? { cuisine: source.cuisine.slice(0, 5) } : {}),
    ...(times ? { times } : {}),
  };
}

/** The content to read for a card that kept its ingredient lines. */
export const storedContent = (card: {
  title: string;
  sourceLines: string[];
  keywords: string[];
  category: string[];
  recipeData: RecipeData | null;
}): LinkContent =>
  recipeContent({
    title: card.recipeData?.title ?? card.title,
    lines: card.sourceLines,
    yield: card.recipeData?.servings,
    cuisine: card.recipeData?.cuisine ?? [],
    category: card.category,
    keywords: card.keywords,
    times: card.recipeData?.times ?? {},
  });

/** Keywords, category values and the AI's labels as a card's searchable tags. */
export function tagsOf(
  words: readonly string[],
  found?: Pick<Extraction, "tags" | "keepsWell" | "packsWell">,
  cuisine?: string | null,
): string[] {
  const given = words
    .flatMap((word) => word.split(","))
    .map((word) => word.replace(/\s+/g, " ").trim())
    .map((word) => (isSortingWord(word) && word.length <= LIBRARY_LIMITS.tag ? word : shortValue(word, LIBRARY_LIMITS.tag)).toLowerCase());
  const written = (found?.tags ?? [])
    .map((tag) => shortValue(tag, LIBRARY_LIMITS.tag).toLowerCase())
    // Meal types and the cuisine have their own fields.
    .filter((tag) => !(MEAL_TYPES as readonly string[]).includes(tag) && tag !== cuisine?.toLowerCase());
  // The verdicts come first, so a long list of keywords can't push them out.
  const verdicts = [...(found?.keepsWell === false ? [DOESNT_KEEP] : []), ...(found?.packsWell ? [PACKS_WELL] : [])];
  return [...new Set([...verdicts, ...given, ...written].filter(Boolean))].slice(0, LIBRARY_LIMITS.tags);
}

/** The card fields that an AI read decides. */
export interface ReadFields {
  summary: string;
  method: string;
  ingredients: StoredIngredient[];
  servings: number;
  cookMinutes: number | null;
  mealTypes: MealType[];
  course: Course;
  check: CardCheck | null;
  cuisine: string | null;
  tags: string[];
}

const round = (value: number) => Math.round(value * 1000) / 1000;
/** Keeps very small amounts, such as a pinch shared between many, above zero. */
const share = (total: number, servings: number) => round(total / servings) || 0.001;

/**
 * A card's fields from the AI's answer and what the source said. The source's own yield, times,
 * cuisine and keywords win; the AI fills in what they leave open. `structured` says the source
 * came as recipe data, which is where keywords and a category would have been.
 */
export function readFields(
  found: Extraction,
  source: Pick<RecipeSource, "yield" | "cuisine" | "category" | "keywords" | "times"> & { structured: boolean },
): ReadFields {
  const words = [...source.keywords, ...source.category];
  const servings = servingsOf(source.yield) ?? found.servings;
  const cuisine = shortValue(source.cuisine[0] ?? "", LIBRARY_LIMITS.cuisine) || cuisineByKeywords(words) || found.cuisine;
  const given = recipeMinutes(source.times);
  const sorted = reconcile(sortByKeywords(words), aiSorting(found.mealTypes, found.course), {
    unsorted: source.structured && !words.length,
  });
  return {
    summary: found.summary,
    method: found.method,
    servings,
    ingredients: found.ingredients.map(({ name, qty, unit, grams, query, line }) => {
      const total = isWeightUnit(unit) && qty ? gramsFor({ qty, unit }) : grams;
      return {
        name,
        qty: qty === null ? null : share(qty, servings),
        unit,
        grams: total === null ? null : share(total, servings),
        query,
        ...(line ? { line } : {}),
      };
    }),
    cookMinutes: given ?? (saysQuick(words) ? Math.min(found.cookMinutes ?? 30, 30) : found.cookMinutes),
    ...sorted,
    cuisine,
    tags: tagsOf(words, found, cuisine),
  };
}

/** A card with its ingredient lines, waiting for the AI to read them. */
export function unreadFields(source: RecipeSource) {
  const words = [...source.keywords, ...source.category];
  const sorted = sortByKeywords(words);
  return {
    title: source.title.slice(0, LIBRARY_LIMITS.title).trim(),
    summary: "",
    creator: source.author?.slice(0, LIBRARY_LIMITS.creator) ?? null,
    ingredients: [] as StoredIngredient[],
    tags: tagsOf(words),
    cuisine: shortValue(source.cuisine[0] ?? "", LIBRARY_LIMITS.cuisine) || cuisineByKeywords(words),
    cookMinutes: recipeMinutes(source.times) ?? (saysQuick(words) ? 30 : null),
    mealTypes: sorted.mealTypes,
    course: sorted.course ?? ("main" as Course),
    check: null,
    sourceLines: source.lines,
    partial: source.dropped,
    keywords: source.keywords,
    category: source.category,
    servings: servingsOf(source.yield),
    recipeData: recipeData(source),
    aiRead: false,
  };
}
