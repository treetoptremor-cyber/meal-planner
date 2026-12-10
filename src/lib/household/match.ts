// The hard-rule check: does any of this wording name a food a rule forbids? It runs in
// code on everything the planner shows, whatever the AI was told (plan §1).
// It errs on the side of blocking: whole words and phrases, plurals, hyphen and space
// variants, and glued compounds, less the few exceptions in safe-foods.ts.

import { singularize } from "@/lib/cache/normalize";
import { ALSO_KNOWN, BETWEEN_WORDS, COMPOUND_ROOTS, NOT_COMPOUNDS, QUALIFIERS, SAFE_PHRASES } from "./safe-foods";
import { isBuiltInRule, type HardRule } from "./types";

const tokensOf = (text: string): string[] => (text.match(/[\p{L}\p{N}]+/gu) ?? []).map(singularize);

const PLAIN_LETTERS: Record<string, string> = { œ: "oe", æ: "ae", ł: "l", ø: "o" };

/**
 * Lowercase words, without accents or apostrophes, split where punctuation separates
 * phrases so that "gluten-free" never reaches across a comma.
 */
function segmentsOf(text: string): string[][] {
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
      .split(/[,;()[\]{}|/\\:.!?•—\n\r\t]+| [-–] /)
      .map(tokensOf)
      .filter((tokens) => tokens.length)
  );
}

const memo = new Map<string, string[]>();
function words(term: string): string[] {
  let found = memo.get(term);
  if (!found) memo.set(term, (found = segmentsOf(term).flat()));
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

/** True if the words found are part of a food that doesn't contain them. */
function cleared(tokens: string[], [start, end]: Span, rule: string, term: string): boolean {
  // "peanut-free", "egg free". Not "chicken free range".
  if (tokens[end] === "free" && tokens[end + 1] !== "range") return true;

  const wanted = squash(term);
  const safe = SAFE_PHRASES.some(
    (entry) =>
      entry.rules.includes(rule) &&
      entry.clears.some((word) => squash(word) === wanted) &&
      entry.phrases.some((phrase) => {
        const parts = words(phrase);
        return tokens.some(
          (_, at) =>
            at <= start && at + parts.length >= end && startsAt(tokens, parts, at) && !entry.notAfter?.includes(tokens[at - 1]),
        );
      }),
  );
  if (safe) return true;

  return QUALIFIERS.some((qualifier) => {
    if (!qualifier.rules.includes(rule)) return false;
    const family = families.get(qualifier)!;
    if (!family.has(wanted)) return false;
    const phrases = qualifier.phrases.map(words);
    // Walk back over words that belong to the same food.
    for (let at = start; at > 0; at--) {
      if (phrases.some((phrase) => startsAt(tokens, phrase, at - phrase.length))) return true;
      const before = tokens[at - 1];
      if (!family.has(before) && !BETWEEN_WORDS.includes(before)) return false;
    }
    return false;
  });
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

interface Segment {
  tokens: string[];
  /** The words run together, for a quick first look. */
  joined: string;
}

const prepare = (texts: readonly string[]): Segment[] =>
  texts.flatMap(segmentsOf).map((tokens) => ({ tokens, joined: tokens.join("") }));

/** True if the segment names the term, for this rule. */
function names({ tokens, joined }: Segment, rule: string, term: string): boolean {
  // Most terms are nowhere in the text at all.
  const present = spellingsOf(term).filter(({ stem }) => joined.includes(stem));
  if (!present.length) return false;
  const wanted = squash(term);
  const spans = present.flatMap(({ word }) => runsOf(tokens, word));
  // A typed food is also looked for inside longer words ("kiwi" in "kiwifruit").
  const typed = !isBuiltInRule(rule) && term === rule && wanted.length >= 4;
  if (words(term).length === 1 && (typed || COMPOUND_ROOTS.includes(wanted))) spans.push(...compoundsOf(tokens, wanted));
  return spans.some((span) => !cleared(tokens, span, rule, term));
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
