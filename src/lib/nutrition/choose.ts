// Picks the FDC food an ingredient search most likely means. FDC's own ranking matches any
// word, so its first hit for "olive oil" can be a blend, or an oil with no energy value.
import type { FoodSearchHit } from "@/lib/adapters/nutrition/types";
import { normalizeIngredientName } from "@/lib/cache/normalize";
import { per100gOf } from "./macros";
import { FOOD_QUERY_LENGTH } from "./types";

const words = (text: string): string[] => normalizeIngredientName(text).match(/[\p{L}\p{N}%]+/gu) ?? [];
const set = (list: string) => new Set(words(list));

/** Query words a food's description does not have to contain. */
const OPTIONAL = set(
  "a all and baby boneless chopped diced extra firm fresh grated large lean mature medium minced of or organic " +
    "peeled plain purpose raw ripe shredded skinless sliced small the to trimmed uncooked virgin whole with without",
);

/** Description words that do not make it a different food. */
const NEUTRAL = set(
  "a added all and average boneless classes commercial cooking drinking enriched fluid food grade grain " +
    "include includes long mature meat of only or purpose raw regular salad salt salted seeds skinless " +
    "tap the unenriched unprepared unsalted varieties with without year round",
);

/** Words that usually mean a quite different amount of food per gram, unless asked for. */
const PROCESSED = set(
  "baked boiled braised breaded broiled canned cooked dehydrated dried dry flour fried frozen grilled human " +
    "juice microwaved mix paste pickled powder roasted sauce sauteed smoked soup steamed stewed sweetened",
);

/** First words that only name a group, as in "Spices, cumin seed" or "Fish, salmon". */
const GROUPS = set("beverage cheese fish nut oil sauce seed soup spice sugar syrup vegetable wheat");

const SYNONYMS = new Map([
  ["dried", "dry"],
  ["dry", "dried"],
]);
const synonym = (word: string) => SYNONYMS.get(word) ?? word;

/** Text that is safe and useful to send to FDC's search, which treats some punctuation as commands. */
export function searchText(text: string): string {
  return text
    .replace(/[^\p{L}\p{N}%' -]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, FOOD_QUERY_LENGTH)
    .trim();
}

export interface RankedFood {
  hit: FoodSearchHit;
  /** Good enough to use without asking the user. */
  matches: boolean;
  score: number;
}

function rate(wanted: string[], hit: FoodSearchHit, position: number): RankedFood {
  const have = words(hit.description);
  const has = (word: string) => have.includes(word) || have.includes(synonym(word));
  const asked = new Set(wanted.flatMap((word) => [word, synonym(word)]));
  const required = wanted.filter((word) => !OPTIONAL.has(word));
  const head = words(hit.description.split(",")[0]);

  // A food without an energy value is no use (some Foundation foods report only fats).
  const macros = hit.nutrients && per100gOf(hit.nutrients);
  const hasEnergy = !macros || macros.kcal !== null;
  const matches =
    hasEnergy &&
    wanted.length > 0 &&
    (required.length ? required : wanted).every(has) &&
    head.some((word) => asked.has(word) || GROUPS.has(word));

  const lastAsked = have.reduce((last, word, index) => (asked.has(word) ? index : last), -1);
  let score = (100 * wanted.filter(has).length) / (wanted.length || 1);
  if (asked.has(head[0])) score += 10;
  have.forEach((word, index) => {
    if (asked.has(word)) return;
    // Another food named before the last word asked for is worse than a detail after it.
    if (!NEUTRAL.has(word)) score -= index < lastAsked ? 8 : 3;
    if (PROCESSED.has(word)) score -= 15;
  });
  if (have.includes("raw")) score += 5;
  if (macros && [macros.protein, macros.carbs, macros.fat].includes(null)) score -= 20;
  // FDC's order settles ties.
  return { hit, matches, score: score - position / 1000 };
}

const preferred = (food: RankedFood) => food.hit.dataType === "Foundation" || food.hit.dataType === "SR Legacy";

/** Usable matches first (Foundation and SR Legacy before others), then the rest. Best first. */
export function rankFoods(query: string, hits: readonly FoodSearchHit[]): RankedFood[] {
  const wanted = words(query);
  const tier = (food: RankedFood) => (food.matches ? (preferred(food) ? 0 : 1) : 2);
  return hits.map((hit, position) => rate(wanted, hit, position)).sort((a, b) => tier(a) - tier(b) || b.score - a.score);
}

/** The food to use for this search, or null when none is close enough. */
export function chooseFood(query: string, hits: readonly FoodSearchHit[]): FoodSearchHit | null {
  const [best] = rankFoods(query, hits);
  return best?.matches ? best.hit : null;
}
