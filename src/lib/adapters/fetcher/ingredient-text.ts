// Full recipe instructions are never stored (plan §3.6), and no list of cooking words can
// recognise every way of writing them. So text from a page or a video description is never
// kept as written: only lines shaped like an ingredient or a recipe detail are picked out,
// and everything else is dropped. Without a clear amount and unit, a line is kept only if
// it is made of words ingredient lines use (food-words.ts), whatever the verb in a step.
import { isInstructionHeading, isSectionEnd, isStepLike, startsWithDirection } from "./instructions";
import { isFoodWord } from "./food-words";
import { cleanNotes, isFoodPhrase, isTagPhrase, plain, STEP_WORDS } from "./phrases";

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
  "(?:g|kg|mg|ml|l|oz|ounces?|lbs?|pounds?|cups?|c|tbsps?|tablespoons?|tbs|tsps?|teaspoons?|cloves?|cans?|tins?|bunch(?:es)?|heads?|slices?|jars?|packages?|packs?|pkgs?|packets?|sachets?|pinch(?:es)?|handfuls?|sprigs?|sticks?|stalks?|ribs?|sheets?|bags?|box(?:es)?|bottles?|cartons?|containers?|tubs?|blocks?|ears?|pieces?|fillets?|rashers?|knobs?|splash(?:es)?|drops?|pints?|quarts?|lit(?:er|re)s?|grams?|dash(?:es)?)";
const MEASURE = "(?:few|little|couple|pinch|handful|dash|splash|squeeze|knob|drizzle|sprig|clove|can|cup|jar|pack|packet|bunch|head)";
/** The start of a line that gives an amount. */
const AMOUNT = new RegExp(
  `^(?:(?:about|approx\\.?|roughly|~)\\s*)?(?:${NUMBER}|(?:one|two|three|four|five|six|seven|eight|nine|ten|twelve|half|quarter)\\b|an?\\s+(?=${MEASURE}\\b)|(?:juice|zest|rind|pinch|handful|dash|splash|squeeze|knob|drizzle|sprig|bunch)\\b(?=(?:\\s+and\\s+\\w+)?\\s+of\\b))`,
  "i",
);
/** "Potatoes - 2 lb", "Flour (200 g)", "Eggs x 2". */
const TRAILING_AMOUNT = new RegExp(`(?:${NUMBER}\\s*${UNIT}\\b\\.?\\)?|[-–:x×]\\s*${NUMBER})$`, "i");
/** A video chapter's time, such as "0:20" or "1:02:30". */
const TIMESTAMP = /(?<![\d:])(?:\d{1,2}:)?\d{1,2}:[0-5]\d(?![\d:])/;
/** The heading of a list of video chapters, which outlines the steps. */
const CHAPTER_HEADING = /^[^\p{L}\p{N}]*(?:(?:video )?chapters?|time ?stamps?|time ?codes?|jump to|in this video)\b[^.!?]{0,20}$/iu;
const LEADING_UNIT = new RegExp(`^${UNIT}\\b\\.?\\s*(?:of\\s+)?`, "i");

const ABBREVIATION = /\b(tbsps?|tsps?|oz|lbs?|pkg|approx|fl|pt|qt|med|lg|sm|c)\./gi;
const SENTENCE_END = /[.!?…。！？][^\p{L}\p{N}]*$/u;
const SECOND_SENTENCE = /[.!?…。！？]["'”’)\]]*\s+\S/u;
const TIME_DETAIL =
  /^(?:prep|preparation|cook|cooking|total|active|bake|baking|chill|chilling|rest|resting)(?:\s*time)?\s*[:\-–]?\s*(?=\D*\d)(?:\d+|h|hrs?|hours?|m|mins?|minutes?|and|[\s.,–-])+$/i;
const YIELD_DETAIL = /^(?:serves|servings?|yields?|makes)\s*[:\-–]?\s*\d+(?:\s*(?:-|–|to)\s*\d+)?(?:\s+\p{L}+){0,2}$/iu;
const FIELD_DETAIL = /^(?:cuisine|course|category)\s*[:\-–]\s*\p{L}[\p{L} ,&'/-]{0,40}$/iu;

const INGREDIENT_HEADING = /^[\p{L}'’ ]{0,20}\bingredients?\b[^.!?]{0,40}$|^(?:what )?you(?:['’]ll| will)? need\b[^.!?]{0,20}$|^shopping list\b[^.!?]{0,20}$/iu;
/** "For the sauce", "Dressing:". */
const SUBHEADING = /^(?:(?:for|to)(?:\s+the)?(?:\s+[\p{L}'’-]+){1,3}\s*:?|(?:[\p{L}'’&-]+\s*){1,4}:)$/iu;

const wordCount = (text: string) => text.split(/\s+/).filter(Boolean).length;
/** Splits a line into its amount, if it starts with one, and what follows. */
function measure(line: string) {
  const amount = AMOUNT.exec(line);
  const rest = amount
    ? line.slice(amount[0].length).replace(/^[\s\d./–x×-]*(?:to\s+\d+\s*)?(?:\([^)]*\)\s*)?/i, "")
    : line;
  const unit = amount ? LEADING_UNIT.exec(rest) : null;
  return { amount, unit, food: unit ? rest.slice(unit[0].length) : rest };
}
const isDetail = (line: string) =>
  TIME_DETAIL.test(line) ||
  (YIELD_DETAIL.test(line) && isYield(line)) ||
  (FIELD_DETAIL.test(line) && line.replace(/^[^:\-–]*[:\-–]/, "").split(/[,&/]/).every(isTagPhrase));

/** "4 servings", "Makes about 24 cookies": a count and the words that go with one. */
export function isYield(text: string): boolean {
  const found: string[] = plain(text).match(/\p{L}+/gu) ?? [];
  return found.every((word) => /^(?:serves?|servings?|yields?|makes|people|persons?|portions?)$/.test(word) || isFoodWord(word));
}

/** What was kept of a line; `trimmed` says that part of it was left out. */
interface Kept {
  text: string;
  trimmed: boolean;
}

/** The line if it is shaped like an ingredient, otherwise null. */
function ingredientLine(line: string, inList: boolean): Kept | null {
  const numbered = /^\d{1,2}[.)]\s+/.exec(line);
  let body = numbered ? line.slice(numbered[0].length) : line;

  const bare = body.replace(ABBREVIATION, "$1");
  if (SENTENCE_END.test(bare)) {
    // "2 cups flour." is still an ingredient; a longer line ending like a sentence is not.
    if (!measure(body).unit || !body.endsWith(".") || wordCount(body) > 7) return null;
    body = body.slice(0, -1);
  }
  if (SECOND_SENTENCE.test(bare) || body.length > 140) return null;

  const notes = cleanNotes(body.replace(ABBREVIATION, "$1"));
  const { amount, unit, food } = measure(notes.food);
  // A number with no food after it, as left by "4 - Toss noodles", is nothing.
  if (STEP_WORDS.test(notes.food) || !/\p{L}/u.test(food)) return null;
  // Abbreviations keep their dots in what is stored, unless a note had to be cut.
  const kept = { text: notes.trimmed ? notes.text : body, trimmed: notes.trimmed };

  if (amount) {
    // "1 Peel and dice the potatoes" is a numbered step; "1 roast chicken" is a food.
    if (unit) {
      const order = startsWithDirection(food) && (wordCount(body) > 4 || /\b(?:the|an?)\b/i.test(food));
      return !order && wordCount(body) <= 20 && isFoodPhrase(food, "measured") ? kept : null;
    }
    // With no unit the number may be a step number, so every word has to be a known one.
    return wordCount(notes.food) <= 12 && isFoodPhrase(food, "free") ? kept : null;
  }
  if (numbered) return null;
  // No amount at the start: a short name, with its amount at the end or inside the list.
  const trailing = TRAILING_AMOUNT.exec(notes.food) ?? TRAILING_AMOUNT.exec(body);
  if ((!inList && !trailing) || wordCount(notes.food) > 12) return null;
  const name = trailing ? notes.food.replace(TRAILING_AMOUNT, "").replace(/[\s(:x×–-]+$/, "") : notes.food;
  return isFoodPhrase(name, "free") ? kept : null;
}

/** True if a refused line shows the ingredient list is over, rather than being an odd item. */
const endsList = (line: string) => {
  if (AMOUNT.test(line)) return false;
  return (
    SENTENCE_END.test(line) ||
    STEP_WORDS.test(line) ||
    startsWithDirection(line) ||
    /\b(?:the|you|we|i|is|are|will|should)\b/i.test(line) ||
    wordCount(line) > 12
  );
};

/** Reads extracted page text or a video description, one line at a time. */
export function ingredientText(source: string): IngredientText {
  const kept: string[] = [];
  /** The heading level of the ingredient list being read, or null outside one. */
  let list: number | null = null;
  let found = false;
  let partial = false;
  let skipping = false;
  let chapters = false;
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
      // Bullets, arrows and emoji in front of a line or a heading.
      .replace(/^(?:[\s*·–—-]|\p{So}|\p{Sm}(?<!~)|\p{Pd}|[•‣»›\p{M}\u200d])+/u, "")
      .trim();
    if (!line) continue;

    // Chapters outline the steps, so neither their times nor their titles are kept.
    if (TIMESTAMP.test(line)) continue;
    if (CHAPTER_HEADING.test(line)) {
      chapters = true;
      list = null;
      continue;
    }
    if (chapters) {
      // Untimed chapter titles are skipped too, up to a heading or a measured amount.
      if (!INGREDIENT_HEADING.test(line) && !isSectionEnd(line) && !measure(line).unit && level === null) continue;
      chapters = false;
    }

    if (isDetail(line)) {
      keep(line, list !== null);
    } else if (INGREDIENT_HEADING.test(line) && !startsWithDirection(line)) {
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
        keep(ingredient.text, list !== null);
        if (ingredient.trimmed) partial = true;
      } else if (list !== null) {
        partial = true;
        if (endsList(line)) list = null;
      }
    }
  }
  return { text: kept.join("\n"), partial: partial || !found };
}

/**
 * A line from a page's own ingredient list (schema.org data). These are already declared
 * to be ingredients, so wording is judged less strictly than in free text. Returns what
 * can be kept of the line, or null.
 */
export function listedIngredient(line: string): Kept | null {
  const bare = line.replace(ABBREVIATION, "$1");
  if (TIMESTAMP.test(line) || isStepLike(line) || /[.!?…。！？]["'”’)\]]*\s+\p{Lu}/u.test(bare)) return null;
  const sentence = SENTENCE_END.test(bare);
  const notes = cleanNotes(bare.replace(/[.!…]+$/, ""));
  const { amount, unit, food } = measure(notes.food);
  if (STEP_WORDS.test(notes.food) || !/\p{L}/u.test(food) || wordCount(line) > (amount ? 30 : 16)) return null;
  // "Salt to taste." is fine; "Give everything a good stir." is not.
  const standing = sentence || !amount ? "free" : unit ? "measured" : "listed";
  if (!isFoodPhrase(food, standing)) return null;
  return { text: notes.trimmed ? notes.text : line, trimmed: notes.trimmed };
}

export const isListedIngredient = (line: string) => listedIngredient(line) !== null;
