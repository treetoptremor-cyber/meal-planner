// "Noodle bowl without peanuts": what a household says it leaves out of a dish it types in.
// Only the words typed are read this way, never a recipe's lines or anything the AI wrote. It
// fails closed: unless the phrase is a plain one and nothing around it casts doubt, the food
// stays in the text and hard rules find it.
import { STARTER_TERMS } from "@/lib/household/starter-terms";

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Foods of more than one word that rules know. Others can't be told from "no salt peanuts". */
const LONG_FOODS = [...new Set(Object.values(STARTER_TERMS).flat())]
  .filter((term) => /^[\p{L}]+(?: [\p{L}]+)+$/u.test(term))
  .sort((a, b) => b.length - a.length)
  .map((term) => `${escaped(term)}s?`)
  .join("|");

const WORD = "(?!(?:the|any|all|added|with|and|or)\\b)\\p{L}+";
/** Within a line: a phrase never runs on into the next one. */
const GAP = "[ \\t\\u00a0]+";
const listOf = (food: string) => `(?:${food})(?:${GAP}or${GAP}(?:${food}))*`;
/** The food ends its phrase, or something else on the dish follows, which is checked as usual. */
const END = `(?:${GAP}please)?(?=\\s*(?:$|[,;:.!)\\]\\n])|${GAP}(?:with|and)\\s)`;
const START = "(?<![\\p{L}\\p{N}'’/-])";
const PHRASE = new RegExp(
  `${START}(?:(?:without|w/o|minus|omit|leave out|leaving out|hold the)${GAP}(?:(?:the|any|all)${GAP})?${listOf(`${LONG_FOODS}|${WORD}`)}` +
    // "No egg noodles" is noodles, so after "no" only a single word is sure to be what's left out.
    `|no${GAP}${listOf(WORD)})${END}`,
  "giu",
);

/** Words that can take it back, or keep it to one person's plate: "no peanuts, just a few". */
const DOUBT = new RegExp(
  "\\b(?:but|except|unless|only|just|few|some|bit|little|handful|pinch|sprinkle|optional|maybe|half|side|portions?|separate(?:ly)?" +
    "|kids?|child(?:ren)?|adults?|everyone|one|his|hers?|their|theirs|mine|if|when|until|otherwise|than|not|never|cannot|nothing|nor|neither|forget)\\b" +
    "|n['’]t\\b|\\b(?:do|does|did|ca|wo|is|are|should|could|would|must)nt\\b" +
    "|[,;:.!?(\\n]\\s*(?:for|on|in|from|at)\\b",
  "iu",
);

/** The text less the foods it plainly leaves out. `people` are the household's names. */
export function withoutLeftOut(text: string, people: readonly string[] = []): string {
  if (DOUBT.test(text)) return text;
  const named = people.some((name) => name.trim() && new RegExp(`(?<!\\p{L})${escaped(name.trim())}(?!\\p{L})`, "iu").test(text));
  if (named) return text;
  const rest = text.replace(PHRASE, "");
  // "No peanuts" alone names no dish, so it is left as it was typed.
  if (!/\p{L}/u.test(rest)) return text;
  // The punctuation it leaves behind.
  return rest
    .replace(/[([]\s*[)\]]/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/ ?([,;:])(?: ?[,;:])+/g, "$1")
    .replace(/ ([,;:.!)])/g, "$1")
    .replace(/^[\s,;:]+|[\s,;:]+$/g, "");
}
