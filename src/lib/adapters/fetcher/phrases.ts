// Judging the parts of an ingredient line: the food itself, and the notes after it.
import {
  ADVERB_WORDS,
  CONNECTOR_WORDS,
  isFoodWord,
  isParticiple,
  isTagWord,
  namesFood,
  readsAsOrder,
} from "./food-words";
import { startsWithDirection } from "./instructions";

/** Words that ingredient lines don't use but steps do. */
export const STEP_WORDS = /\b(?:until|till|then|them|it|preheat|secs?|seconds?|minutes?|mins?|hours?|hrs?|degrees)\b|°/i;
/** Words that mark a food phrase as prose. */
const PROSE_WORDS = /\b(?:the|you|we|i|is|are|be|will|should|this|these)\b/;
/** Prepositions that say where something goes, once the ingredient phrases are set aside. */
const PLACES = /\b(?:in|into|inside|on|onto|over|under|with|from|off|through|at|by|after|before|until|till)\b/;

const CUT = "(?:cut|sliced|chopped|torn|broken|divided|separated|shaped|diced|split)";
const SHAPE = "(?:pieces?|cubes?|chunks?|wedges?|rounds?|strips?|slices?|halves|half|quarters?|thirds?|florets?|batons?|matchsticks?|rings?|portions?)";
/** Phrases with prepositions or "the" that belong to ingredients: "oil for the pan". */
const ASIDES = [
  "\\b(?:to|for) (?:taste|serve|serving|garnish(?:ing)?|finish(?:ing)?)(?: with)?\\b",
  "\\bfor (?:topping|sprinkling|grating|drizzling|dusting|frying|greasing|brushing|rolling|dipping|dredging|coating|cooking|the table)(?: (?:over|on)(?: the)? top)?\\b",
  "\\bfor (?:the|a|an|your) [a-z]+\\b",
  "\\bto (?:fry|drizzle|grease|dust|coat|brush|sprinkle|season|cover|thin|thicken)(?: (?:the|your) [a-z]+)?\\b",
  "\\b(?:if|as) (?:desired|needed|required|necessary|using|you (?:like|wish|prefer|want))\\b",
  "\\bof your (?:choice|liking)\\b",
  "\\bat room temp(?:erature)?\\b",
  `\\b${CUT} (?:in|into) [0-9a-z¼-¾⅐-⅞/. -]{0,24}?${SHAPE}\\b`,
  "\\b(?:packed|marinated|canned|jarred|preserved|stored) in [a-z -]{0,20}?(?:oil|water|brine|juices?|syrup|sauce|vinegar)\\b",
  "\\bin (?:(?:extra virgin )?olive oil|oil|water|brine|adobo(?: sauce)?|syrup|(?:its |their |tomato )?juices?)\\b",
  "\\bwith (?:basil|garlic|green chil[a-z]+|italian (?:herbs|seasoning)|(?:the |their |its )?(?:juices?|liquid|skins?|bones?|stems?|tails?|shells?|seeds?)(?: on)?)\\b",
  "\\b(?:skin|bone|tail|shell)[ -](?:on|in|off)\\b",
  "\\bon the (?:vine|bone|cob|side|diagonal|bias)\\b",
  "\\bin(?:to)? (?:half|halves|quarters|thirds)\\b",
  "\\bremoved from (?:the )?(?:stems?|cob|bones?|shells?|skins?)\\b",
  "\\bfrom (?:frozen|a (?:can|jar|tube)|(?:about |approx )?[0-9¼-¾⅐-⅞/. -]+ ?[a-z]+)\\b",
  "\\b(?:juice|zest|rind|peel) (?:and (?:juice|zest|rind|peel) )?of (?:the|a|an)\\b",
  // What is left of "Juice of the lemon" once the amount ("juice") is taken off.
  "^\\s*of (?:the|a|an)\\b",
  "\\bstir[ -]fry (?:sauce|vegetables?|mix|noodles?)\\b",
  "\\bor use\\b",
  "\\bhalf and half\\b",
  "\\boven[ -](?:dried|roasted|ready)\\b",
  "\\b(?:store[ -]bought|day[ -]old)\\b",
].map((source) => new RegExp(source, "g"));

export const plain = (text: string) =>
  text.normalize("NFD").replace(/\p{M}+/gu, "").replace(/['’]/g, "").toLowerCase();

const withoutAsides = (text: string) => ASIDES.reduce((rest, aside) => rest.replace(aside, " "), plain(text));

const tokens = (text: string): string[] => text.match(/[\p{L}\p{N}]+(?:[./][\p{N}]+)*/gu) ?? [];

/** Lone words that open a step or a chapter list rather than name a food. */
const NOT_A_FOOD = /^(?:next|now|first|then|last|after|once|intro|outro|done|prep|assembly|method|subscribe|follow|[a-z]+(?:ly|ing|while|wards?))$/;

/**
 * How much the line itself says that it is an ingredient.
 * - "measured": it gives an amount and a unit, so a food we don't know is fine.
 * - "listed": the page's data calls it an ingredient.
 * - "free": loose text with no unit, where every word must be a known one.
 */
export type Standing = "measured" | "listed" | "free";

/** True if this can be the name of a food, with its amount already removed or not. */
export function isFoodPhrase(phrase: string, standing: Standing): boolean {
  const rest = withoutAsides(phrase);
  const found = tokens(rest);
  if (!found.length) return true;
  const unknown = found.filter((token) => !isFoodWord(token));
  if (standing === "measured") {
    if (!unknown.length) return true;
    // A brand or an unusual food comes before the food's name ("Kewpie mayonnaise") or
    // stands alone. A word we don't know after it is likely a verb: "rice cooks covered".
    const named = found.findIndex(namesFood);
    const trailing = named >= 0 && found.slice(named + 1).some((token) => !isFoodWord(token));
    return unknown.length <= 2 && !trailing && !PLACES.test(rest) && !PROSE_WORDS.test(rest) && !unknown.some(startsWithDirection);
  }
  if (PLACES.test(rest) || PROSE_WORDS.test(rest) || readsAsOrder(found)) return false;
  // One word alone, such as "Gochujang", says nothing about how to cook.
  if (found.length === 1) return unknown.length === 0 || (!startsWithDirection(found[0]) && !NOT_A_FOOD.test(found[0]));
  if (standing === "free") return unknown.length === 0;
  const first = found.find((token) => !ADVERB_WORDS.has(token) && !CONNECTOR_WORDS.has(token) && !isParticiple(token));
  return !first || isFoodWord(first);
}

/** True if a note after a comma, or in brackets, describes the food: "finely chopped". */
export function isFoodNote(note: string): boolean {
  if (STEP_WORDS.test(note)) return false;
  const rest = withoutAsides(note);
  const found = tokens(rest);
  if (found.length > 12 || readsAsOrder(found)) return false;
  // "chopped and fry" is an order tacked on to a description.
  if (found.some((token, index) => found[index - 1] === "and" && !isFoodWord(token) && startsWithDirection(token))) return false;
  // A description may use a word we don't know ("pounded to an even thickness"), but not
  // while also saying where something goes: "chopped, sweat slowly in butter".
  const unknown = found.filter((token) => !isFoodWord(token) && !PLACES.test(token) && token !== "the");
  if (unknown.length > 3 || (unknown.length && PLACES.test(rest))) return false;
  const first = found.find((token) => !ADVERB_WORDS.has(token) && !CONNECTOR_WORDS.has(token));
  return !first || isFoodWord(first);
}

/** True if a tag, cuisine or category can't be a step: one word, or words tags are made of. */
export function isTagPhrase(phrase: string): boolean {
  const found = tokens(plain(phrase).replace(/\bstir[ -]fry\b|\bmake[ -]ahead\b|\bmeal[ -]prep\b|\bno[ -](?:bake|cook)\b|\bone[ -]pan\b/g, " "));
  return found.length <= 1 || (found.every(isTagWord) && !readsAsOrder(found));
}

/**
 * Cuts a line into the food and the notes after it. Brackets are set aside first, so a
 * comma inside them doesn't split the line.
 */
export function partsOf(line: string) {
  const brackets: string[] = [];
  const masked = line.replace(/\([^()]*\)?|\[[^[\]]*\]?/g, (found) => `\u0000${brackets.push(found) - 1}\u0000`);
  const pieces = masked.split(/(\s*(?:;|,(?!\d{3})|\s[-–—|]\s(?=\D))\s*)/);
  const restore = (text: string) => text.replace(/\u0000(\d+)\u0000/g, (_, index) => brackets[Number(index)]);
  return { pieces, brackets, restore };
}

/**
 * The line with any note or bracket that isn't a description removed, keeping the food.
 * `trimmed` says that something was removed.
 */
export function cleanNotes(line: string): { food: string; text: string; trimmed: boolean } {
  const { pieces, brackets, restore } = partsOf(line);
  let trimmed = false;
  const bracket = (text: string) =>
    text.replace(/\u0000(\d+)\u0000/g, (_, index) => {
      const found = brackets[Number(index)];
      if (isFoodNote(found.replace(/^[([]|[)\]]$/g, "").replace(/[,;]/g, " "))) return found;
      trimmed = true;
      return "";
    });
  let text = bracket(pieces[0]);
  for (let index = 1; index < pieces.length; index += 2) {
    // Everything after a note that reads as a step goes with it.
    if (!isFoodNote(restore(pieces[index + 1]).replace(/\([^()]*\)/g, " "))) {
      trimmed = true;
      break;
    }
    text += pieces[index] + bracket(pieces[index + 1]);
  }
  return {
    food: pieces[0].replace(/\u0000\d+\u0000/g, " ").replace(/\s+/g, " ").trim(),
    text: text.replace(/\s+/g, " ").replace(/ ([,;.])/g, "$1").trim(),
    trimmed,
  };
}
