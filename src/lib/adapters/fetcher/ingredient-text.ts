// Full recipe instructions are never stored (plan §3.6), and no list of cooking words can
// recognise every way of writing them. So text from a page or a video description is never
// kept as written: only lines shaped like an ingredient or a recipe detail are picked out,
// and everything else is dropped. A sentence is dropped whatever its wording.
import { isInstructionHeading, isSectionEnd, isStepLike, startsWithDirection } from "./instructions";

/** Marks an HTML heading in extracted text: this character, then the level (1-6). */
export const HEADING_MARK = "﷐";

export interface IngredientText {
  /** The kept lines. */
  text: string;
  /** True when the ingredient list may not be whole. */
  partial: boolean;
}

const NUMBER = "(?:\\d+(?:[.,/]\\d+)?(?:\\s*[¼-¾⅐-⅞])?|[¼-¾⅐-⅞])";
const UNIT =
  "(?:g|kg|mg|ml|l|oz|ounces?|lbs?|pounds?|cups?|c|tbsps?|tablespoons?|tsps?|teaspoons?|cloves?|cans?|bunch(?:es)?|heads?|slices?|jars?|packages?|pkgs?|packets?|pinch(?:es)?|handfuls?|sprigs?|sticks?|pints?|quarts?|lit(?:er|re)s?|grams?|dash(?:es)?)";
const MEASURE = "(?:few|little|couple|pinch|handful|dash|splash|squeeze|knob|drizzle|sprig|clove|can|cup|jar|pack|packet|bunch|head)";
/** The start of a line that gives an amount. */
const AMOUNT = new RegExp(
  `^(?:(?:about|approx\\.?|roughly|~)\\s*)?(?:${NUMBER}|(?:one|two|three|four|five|six|seven|eight|nine|ten|twelve|half|quarter)\\b|an?\\s+(?=${MEASURE}\\b)|(?:juice|zest|rind|pinch|handful|dash|splash|squeeze|knob|drizzle|sprig|bunch)\\b(?=(?:\\s+and\\s+\\w+)?\\s+of\\b))`,
  "i",
);
/** "Potatoes - 2 lb", "Flour (200 g)", "Eggs x 2". */
const TRAILING_AMOUNT = new RegExp(`(?:${NUMBER}\\s*${UNIT}\\b\\.?\\)?|[-–:x×]\\s*${NUMBER})$`, "i");
const LEADING_UNIT = new RegExp(`^${UNIT}\\b\\.?\\s*(?:of\\s+)?`, "i");

const ABBREVIATION = /\b(tbsps?|tsps?|oz|lbs?|pkg|approx|fl|pt|qt|med|lg|sm|c)\./gi;
const SENTENCE_END = /[.!?…。！？][^\p{L}\p{N}]*$/u;
const SECOND_SENTENCE = /[.!?…。！？]["'”’)\]]*\s+\S/u;
/** Words that ingredient lines don't use but steps do. */
const STEP_WORDS = /\b(?:until|then|them|it|preheat|seconds?|minutes?|mins?|hours?|hrs?|degrees)\b|°/i;
/** Words that mark a line with no amount as prose. */
const PROSE_WORDS = /\b(?:the|you|we|i|is|are|be|will|should|this|these)\b/i;

const TIME_DETAIL =
  /^(?:prep|preparation|cook|cooking|total|active|bake|baking|chill|chilling|rest|resting)(?:\s*time)?\s*[:\-–]?\s*(?=\D*\d)(?:\d+|h|hrs?|hours?|m|mins?|minutes?|and|[\s.,–-])+$/i;
const YIELD_DETAIL = /^(?:serves|servings?|yields?|makes)\s*[:\-–]?\s*\d+(?:\s*(?:-|–|to)\s*\d+)?(?:\s+\p{L}+){0,2}$/iu;
const FIELD_DETAIL = /^(?:cuisine|course|category)\s*[:\-–]\s*\p{L}[\p{L} ,&'/-]{0,40}$/iu;

const INGREDIENT_HEADING = /^[\p{L}'’ ]{0,20}\bingredients?\b[^.!?]{0,40}$|^(?:what )?you(?:['’]ll| will)? need\b[^.!?]{0,20}$|^shopping list\b[^.!?]{0,20}$/iu;
/** "For the sauce", "Dressing:". */
const SUBHEADING = /^(?:(?:for|to)(?:\s+the)?(?:\s+[\p{L}'’-]+){1,3}\s*:?|(?:[\p{L}'’&-]+\s*){1,4}:)$/iu;

const wordCount = (text: string) => text.split(/\s+/).filter(Boolean).length;
// "Oil for the pan" and "zest of the lime" are ingredients, so those phrases don't count.
const readsAsProse = (text: string) =>
  PROSE_WORDS.test(text.replace(/\([^)]*\)/g, " ").replace(/\b(?:for|of) (?:the )?[\p{L}-]+/giu, " "));

/** Splits a line into its amount, if it starts with one, and what follows. */
function measure(line: string) {
  const amount = AMOUNT.exec(line);
  const rest = amount
    ? line.slice(amount[0].length).replace(/^[\s\d./–x×-]*(?:to\s+\d+\s*)?(?:\([^)]*\)\s*)?/i, "")
    : line;
  const unit = amount ? LEADING_UNIT.exec(rest) : null;
  return { amount, unit, food: unit ? rest.slice(unit[0].length) : rest };
}
const isDetail = (line: string) => TIME_DETAIL.test(line) || YIELD_DETAIL.test(line) || FIELD_DETAIL.test(line);

/** The line if it is shaped like an ingredient, otherwise null. */
function ingredientLine(line: string, inList: boolean): string | null {
  const numbered = /^\d{1,2}[.)]\s+/.exec(line);
  const body = numbered ? line.slice(numbered[0].length) : line;
  const { amount, unit, food } = measure(body);

  let text = body;
  const bare = body.replace(ABBREVIATION, "$1");
  if (SENTENCE_END.test(bare)) {
    // "2 cups flour." is still an ingredient; a longer line ending like a sentence is not.
    if (!unit || !body.endsWith(".") || wordCount(body) > 7) return null;
    text = body.slice(0, -1);
  }
  if (SECOND_SENTENCE.test(bare) || STEP_WORDS.test(body) || body.length > 140) return null;

  if (amount) {
    // "1 Peel and dice the potatoes" is a numbered step; "1 roast chicken" is a food.
    // A number with no unit may be a step number, so prose after it is refused too.
    const step =
      (startsWithDirection(food) && (wordCount(body) > 4 || /\b(?:the|an?)\b/i.test(food))) ||
      (!unit && (readsAsProse(body) || /^step\b/i.test(food)));
    return step || wordCount(body) > 20 ? null : text;
  }
  if (numbered) return null;
  if (TRAILING_AMOUNT.test(body)) {
    return wordCount(body) <= 8 && !startsWithDirection(body) && !readsAsProse(body) ? text : null;
  }
  // No amount at all: only a short name inside the ingredient list.
  if (!inList || wordCount(body) > 7 || startsWithDirection(body)) return null;
  return readsAsProse(body) ? null : text;
}

/** Reads extracted page text or a video description, one line at a time. */
export function ingredientText(source: string): IngredientText {
  const kept: string[] = [];
  /** The heading level of the ingredient list being read, or null outside one. */
  let list: number | null = null;
  let found = false;
  let partial = false;
  let skipping = false;
  let lastWasListed = false;
  const keep = (line: string, listed: boolean) => {
    // Marks where a list stopped, so later lines aren't read as part of it.
    if (lastWasListed && !listed) kept.push("Elsewhere on the page:");
    kept.push(line);
    lastWasListed = listed;
  };

  for (const raw of source.split(/\r?\n/)) {
    const marked = new RegExp(`${HEADING_MARK}([1-6])`).exec(raw);
    const level = marked ? Number(marked[1]) : null;
    const line = raw
      .replace(new RegExp(`${HEADING_MARK}[1-6]?`, "g"), "")
      .replace(/\s+/g, " ")
      .replace(/^[\s▢□☐▪◦•·*✓✔–—-]+/, "")
      .trim();
    if (!line) continue;

    if (isDetail(line)) {
      keep(line, list !== null);
    } else if (INGREDIENT_HEADING.test(line)) {
      keep("Ingredients", true);
      list = level ?? 6;
      found = true;
      skipping = false;
    } else if (isInstructionHeading(line)) {
      skipping = true;
      list = null;
    } else if (isSectionEnd(line) && wordCount(line) <= 5) {
      skipping = false;
      list = null;
    } else if (skipping) {
      continue;
    } else if (level !== null) {
      // Headings are never kept. One as high as the list's own ends the list.
      if (list !== null && level <= list) list = null;
    } else if (SUBHEADING.test(line)) {
      continue;
    } else {
      const ingredient = ingredientLine(line, list !== null);
      if (ingredient) {
        keep(ingredient, list !== null);
      } else if (list !== null) {
        partial = true;
        // Prose or a step: the list is over. An odd line with an amount doesn't end it.
        if (!AMOUNT.test(line)) list = null;
      }
    }
  }
  return { text: kept.join("\n"), partial: partial || !found };
}

/**
 * A line from a page's own ingredient list (schema.org data). These are already declared
 * to be ingredients, so wording is judged less strictly than in free text.
 */
export function isListedIngredient(line: string): boolean {
  const bare = line.replace(ABBREVIATION, "$1");
  if (isStepLike(line) || /[.!?…。！？]["'”’)\]]*\s+\p{Lu}/u.test(bare)) return false;
  const sentence = SENTENCE_END.test(bare);
  const words = wordCount(line);
  const { amount, unit } = measure(line);
  if (amount) return words <= 30 && !((sentence || !unit) && readsAsProse(line));
  if (words > 12 || /\b(?:until|then|them|it)\b/i.test(line) || readsAsProse(line)) return false;
  // "Salt to taste." is fine; "Give everything a good stir." is not.
  return !sentence || (words <= 6 && !/\b(?:an?|everything|each)\b/i.test(line));
}
