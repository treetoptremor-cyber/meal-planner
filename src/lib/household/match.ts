// The hard-rule check: does any of this wording name a food a rule forbids? It runs in
// code on everything the planner shows, whatever the AI was told (plan §1).
// It errs on the side of blocking: whole words and phrases, plurals, hyphen and space
// variants, and glued compounds, less the few exceptions in safe-foods.ts. An exception
// fails closed: it applies only when the words around it are ones known not to change it.

import { singularize } from "@/lib/cache/normalize";
import {
  ALSO_KNOWN,
  BETWEEN_WORDS,
  COMPOUND_ROOTS,
  CONTEXT,
  NOT_COMPOUNDS,
  QUALIFIERS,
  SAFE_PHRASES,
  type SafePhrase,
} from "./safe-foods";
import { STARTER_TERMS } from "./starter-terms";
import { isBuiltInRule, type HardRule } from "./types";

const tokensOf = (text: string): string[] => (text.match(/[\p{L}\p{N}]+/gu) ?? []).map(singularize);

const PLAIN_LETTERS: Record<string, string> = { œ: "oe", æ: "ae", ł: "l", ø: "o" };

interface Words {
  tokens: string[];
  /** Places where a long dash joins two words. A safe phrase can't reach across one. */
  dashes: Set<number>;
}

/**
 * Lowercase words, without accents or apostrophes, split where punctuation separates
 * phrases so that "gluten-free" never reaches across a comma.
 */
function segmentsOf(text: string): Words[] {
  return (
    text
      .normalize("NFKD")
      // Accents and invisible characters must not hide a word.
      .replace(/[\p{M}\p{Cf}]+/gu, "")
      .toLowerCase()
      // Letters that don't come apart into a letter and an accent: "œuf", "kiełbasa".
      .replace(/[œæłø]/g, (letter) => PLAIN_LETTERS[letter])
      .replace(/['’‘`ʼ]/g, "")
      // "chicken & meatballs" is two foods, not "chicken meatballs".
      .replace(/[&+]/g, " and ")
      // A dash separates phrases only with spaces around it: "hot—dog" is one food.
      .split(/[,;()[\]{}:.!?•\n\r\t]+| [-–—―] /)
      .map((segment) => {
        const tokens: string[] = [];
        const dashes = new Set<number>();
        segment.split(/[—―]+/).forEach((part, index) => {
          if (index) dashes.add(tokens.length);
          tokens.push(...tokensOf(part));
        });
        return { tokens, dashes };
      })
      .filter(({ tokens }) => tokens.length)
  );
}

/**
 * A slash in a food's wording offers a choice ("boar/beef meatballs"), so the words stay
 * together with "or" between them. In a rule's term it separates two foods.
 */
const spellOutSlashes = (text: string) =>
  text
    .replace(/\bw\/(?!o\b)/gi, "with ")
    .replace(/\band\s*\/\s*or\b/gi, " or ")
    .replace(/(\d)\s*[/⁄]\s*(?=\d)/g, "$1 ")
    .replace(/[/|\\]/g, " or ");
const splitSlashes = (term: string) => term.replace(/[/|\\]/g, ",");

const memo = new Map<string, string[]>();
function words(term: string): string[] {
  let found = memo.get(term);
  if (!found) memo.set(term, (found = segmentsOf(splitSlashes(term)).flatMap((segment) => segment.tokens)));
  return found;
}
const squashed = new Map<string, string>();
function squash(term: string): string {
  let found = squashed.get(term);
  if (found === undefined) squashed.set(term, (found = words(term).join("")));
  return found;
}

const alsoKnown = new Map(Object.entries(ALSO_KNOWN).map(([term, others]) => [squash(term), others.map(squash)]));
const families = new Map(QUALIFIERS.map((qualifier) => [qualifier, new Set(qualifier.family.map(squash))]));

// The word lists, written the way the text being checked is: singular, one word at a time.
// Longest first, so that "stir fried" is read whole and not as "fried".
const phraseList = (list: readonly string[]) => list.map(words).sort((a, b) => b.length - a.length);
const wordSet = (list: readonly string[]) => new Set(list.flatMap(words));
const BEFORE = {
  measure: phraseList(CONTEXT.measures),
  plain: phraseList([...CONTEXT.measures, ...CONTEXT.plain]),
  meat: phraseList([...CONTEXT.measures, ...CONTEXT.meat]),
  food: phraseList([...CONTEXT.measures, ...CONTEXT.plain, ...CONTEXT.meat, ...CONTEXT.food]),
};
const NEUTRAL = wordSet(CONTEXT.neutral);
const HEADS = wordSet(CONTEXT.heads);
const ALLERGEN_WORDS = wordSet(CONTEXT.allergens);
const MOCK_FLAVOURS = wordSet(CONTEXT.mockFlavours);
const PASSTHROUGH = wordSet(CONTEXT.passthrough);
const FLESH = new Set([...STARTER_TERMS.pescatarian, ...STARTER_TERMS.fish, ...STARTER_TERMS.shellfish].map(squash));

/** The start of a word that every form `samePlural` accepts still has. */
const stemOf = (wanted: string) => (wanted.endsWith("ie") ? wanted.slice(0, -2) : wanted.replace(/(?<=ss|zz|ch)e$/, ""));

const samePlural = (found: string, wanted: string) =>
  found === wanted ||
  found === `${wanted}s` ||
  found === `${wanted}es` ||
  // What singularizing leaves of some plurals: "merguezes", "saucisses", "weenies".
  (wanted.endsWith("z") && found === `${wanted}e`) ||
  (/(sse|zze|che)$/.test(wanted) && `${found}e` === wanted) ||
  (wanted.endsWith("ie") && found === `${wanted.slice(0, -2)}y`);

type Span = [start: number, end: number];

/** Where a run of whole words spells the term, however it is spaced. */
function runsOf(tokens: string[], wanted: string): Span[] {
  const spans: Span[] = [];
  for (let start = 0; start < tokens.length; start++) {
    let run = "";
    for (let end = start; end < tokens.length; end++) {
      run += tokens[end];
      if (samePlural(run, wanted)) spans.push([start, end + 1]);
      if (run.length >= wanted.length) break;
    }
  }
  return spans;
}

function compoundsOf(tokens: string[], root: string): Span[] {
  const safe = NOT_COMPOUNDS[root] ?? [];
  return tokens.flatMap((token, index): Span[] => {
    if (samePlural(token, root) || safe.some((word) => samePlural(token, word))) return [];
    const glued = token.startsWith(root) || token.endsWith(root) || token.endsWith(`${root}s`);
    return glued ? [[index, index + 1]] : [];
  });
}

const startsAt = (tokens: string[], phrase: string[], at: number) =>
  at >= 0 && phrase.every((word, index) => tokens[at + index] === word);

const isNumber = (token: string) => /^\d+(g|kg|mg|ml|cl|l|oz|lb|cm|mm|in|inch|x)?$/.test(token);
const isJoin = (token: string) => token === "and" || token === "or";

/**
 * True if the words before a safe phrase leave it meaning what it says. Anything not known
 * to be harmless could be part of the food: "boar and beef meatballs", "plain rice flour".
 */
function startsClean(tokens: string[], at: number, entry: SafePhrase): boolean {
  if (entry.before === "any") return true;
  const allowed = BEFORE[entry.before ?? "food"];
  for (let index = at; index > 0; ) {
    const described = allowed.find((phrase) => startsAt(tokens, phrase, index - phrase.length));
    if (described) {
      index -= described.length;
      continue;
    }
    const before = tokens[index - 1];
    if (isNumber(before)) index--;
    else if (CONTEXT.connectors.includes(before)) return true;
    else if (!entry.mixes) return false;
    // Other foods can't turn this one into a forbidden kind: "chickpea coconut milk curry".
    else if (NEUTRAL.has(before) && entry.before !== "plain") index--;
    // Nor can one joined to it: "tomatoes and coconut milk". An adjective could ("whole and
    // coconut milk"), so only a food will do. A second milk or flour is judged by itself.
    else return isJoin(before) && (NEUTRAL.has(tokens[index - 2]) || HEADS.has(tokens[index - 2]));
  }
  return true;
}

/** True if a safe phrase covers the words found and nothing around it changes its meaning. */
function inSafePhrase({ tokens, dashes }: Segment, [start, end]: Span, entry: SafePhrase): boolean {
  return entry.phrases.some((phrase) => {
    const parts = words(phrase);
    return tokens.some((_, at) => {
      const after = at + parts.length;
      if (at > start || after < end || !startsAt(tokens, parts, at)) return false;
      if ([...dashes].some((dash) => dash > at && dash < after)) return false;
      const next = tokens[after];
      if (next !== undefined && (entry.then && !entry.then.includes(next))) return false;
      if (entry.notThen?.includes(next) || entry.notAfter?.includes(tokens[at - 1])) return false;
      return startsClean(tokens, at, entry);
    });
  });
}

/** True if the words found are part of a food that doesn't contain them. */
function cleared(segment: Segment, span: Span, rule: string, term: string, spelled: string): boolean {
  const { tokens, dashes } = segment;
  const [start, end] = span;
  // "peanut-free", "egg free". Not "chicken free range" or "not gluten free".
  if (
    tokens[end] === "free" &&
    !dashes.has(end) &&
    !CONTEXT.notFree.includes(tokens[end + 1]) &&
    !["not", "non"].includes(tokens[start - 1])
  ) {
    return true;
  }

  const wanted = squash(term);
  const safe = SAFE_PHRASES.some(
    (entry) =>
      entry.rules.includes(rule) &&
      entry.clears.some((word) => squash(word) === wanted || squash(word) === spelled) &&
      inSafePhrase(segment, span, entry),
  );
  if (safe) return true;

  return QUALIFIERS.some((qualifier) => {
    if (!qualifier.rules.includes(rule)) return false;
    const family = families.get(qualifier)!;
    if (!family.has(wanted)) return false;
    const phrases = qualifier.phrases.map(words);
    const flesh = FLESH.has(wanted);
    // Walk back over words that belong to the same food.
    for (let at = start; at > 0; at--) {
      if (dashes.has(at)) return false;
      const found = phrases.find((phrase) => startsAt(tokens, phrase, at - phrase.length));
      if (found) return appliesFrom(tokens, at - found.length, family, found.at(-1) === "free");
      const before = tokens[at - 1];
      // "vegan mayo chicken" is chicken, and a "vegan sour cream omelette" is an omelette.
      const same = flesh
        ? MOCK_FLAVOURS.has(before) || CONTEXT.fleshBetween.includes(before)
        : CONTEXT.dairyBetween.includes(before)
          ? CONTEXT.dairyFoods.includes(wanted)
          : BETWEEN_WORDS.includes(before) || (family.has(before) && PASSTHROUGH.has(before));
      if (!same) return false;
    }
    return false;
  });
}

/** Not "non-vegetarian", and not one of two versions: "regular or vegan cheese". */
function appliesFrom(tokens: string[], at: number, family: Set<string>, isFree: boolean): boolean {
  const before = tokens[at - 1];
  if (CONTEXT.negations.includes(before)) return false;
  if (at < 2 || !isJoin(before)) return true;
  const other = tokens[at - 2];
  // "egg and dairy free" is one label.
  return NEUTRAL.has(other) || HEADS.has(other) || family.has(other) || (isFree && ALLERGEN_WORDS.has(other));
}

interface Spelling {
  word: string;
  stem: string;
}

const spellings = new Map<string, Spelling[]>();
/** Every way a term may be written, worked out once: the lists are long. */
function spellingsOf(term: string): Spelling[] {
  let found = spellings.get(term);
  if (!found) {
    const wanted = squash(term);
    const all = wanted ? [wanted, ...(alsoKnown.get(wanted) ?? [])] : [];
    spellings.set(term, (found = all.map((word) => ({ word, stem: stemOf(word) }))));
  }
  return found;
}

interface Segment extends Words {
  /** The words run together, for a quick first look. */
  joined: string;
}

const prepare = (texts: readonly string[]): Segment[] =>
  texts
    .flatMap((text) => segmentsOf(spellOutSlashes(text)))
    .map((segment) => ({ ...segment, joined: segment.tokens.join("") }));

/** True if the segment names the term, for this rule. */
function names(segment: Segment, rule: string, term: string): boolean {
  const { tokens, joined } = segment;
  // Most terms are nowhere in the text at all.
  const present = spellingsOf(term).filter(({ stem }) => joined.includes(stem));
  if (!present.length) return false;
  const wanted = squash(term);
  const found = present.flatMap(({ word }) => runsOf(tokens, word).map((span) => ({ span, word })));
  // A typed food is also looked for inside longer words ("kiwi" in "kiwifruit").
  const typed = !isBuiltInRule(rule) && term === rule && wanted.length >= 4;
  if (words(term).length === 1 && (typed || COMPOUND_ROOTS.includes(wanted))) {
    found.push(...compoundsOf(tokens, wanted).map((span) => ({ span, word: wanted })));
  }
  return found.some(({ span, word }) => !cleared(segment, span, rule, term, word));
}

export interface Violation {
  rule: HardRule;
  term: string;
}

/** The first forbidden word each rule finds in any of the texts. */
export function findViolations(texts: readonly string[], rules: readonly HardRule[]): Violation[] {
  const segments = prepare(texts);
  return rules.flatMap((rule) => {
    const term = rule.terms.find((candidate) => segments.some((segment) => names(segment, rule.key, candidate)));
    return term === undefined ? [] : [{ rule, term }];
  });
}

/**
 * True if any of the texts names any of the foods. For soft preferences such as dislikes.
 * Naming a built-in rule allows its safe look-alikes ("kidney beans" for vegetarians).
 */
export function mentions(texts: readonly string[], terms: readonly string[], rule = ""): boolean {
  const segments = prepare(texts);
  return terms.some((term) => segments.some((segment) => names(segment, rule, term)));
}
