import { normalizeIngredientName } from "@/lib/cache/normalize";
import { LIST_VERSION, RULE_ALIASES, STARTER_TERMS, termsAddedSince } from "./starter-terms";
import { ALLERGEN_PICKS, DIET_PICKS, LIMITS, lockedTerm, type HardRule, type Person, type QuickPick, type RuleKind } from "./types";

const PICKS = new Map<string, QuickPick>([...ALLERGEN_PICKS, ...DIET_PICKS].map((pick) => [pick.key, pick]));

/**
 * The one spelling of an ingredient term: lowercase, singular, no accents.
 * Anything compared against a rule's terms must go through this too.
 */
export function normalizeTerm(term: string): string {
  const plain = term.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[\u2018\u2019]/g, "'");
  // Stray punctuation ("sesame." or "Sesame!") must not make a different food.
  const trimmed = normalizeIngredientName(plain).replace(/^[^\p{L}\p{N}(]+|[^\p{L}\p{N})]+$/gu, "");
  return trimmed.slice(0, LIMITS.labelLength).trim();
}

export function cleanTerms(terms: readonly string[]): string[] {
  const cleaned = terms.map(normalizeTerm).filter((term) => /\p{L}/u.test(term) && term.length > 1);
  return [...new Set(cleaned)];
}

export const starterTerms = (key: string): string[] =>
  Object.hasOwn(STARTER_TERMS, key) ? cleanTerms(STARTER_TERMS[key]) : [];

function builtInKeys(name: string): string[] | null {
  if (PICKS.has(name)) return [name];
  return Object.hasOwn(RULE_ALIASES, name) ? RULE_ALIASES[name] : null;
}

// Words around a food that don't change which food is meant.
const FILLER = [
  /\s*\([^)]*\)/g,
  /^(?:(?:i am|i'm|im|he is|she is|is)\s+)?(?:(?:severely|deathly|highly|very)\s+)?(?:allergic to|intolerant (?:to|of))\s+/,
  /^(?:i\s+)?(?:can't|cant|cannot|can not|don't|dont|do not|doesn't|won't|will not) (?:eat|have)\s+/,
  /^(?:allergy to|no|avoid|never|without|any|all|severe|serious|mild|bad|deadly|strict)\s+/,
  / (?:allergy|intolerance|intolerant|allergic|product|of any kind|at all)$/,
  /[- ]free$/,
];

/** "No peanuts", "allergic to peanut", "peanut-free" and "Severe peanut allergy" all mean "peanut". */
function stripPhrasing(text: string): string {
  let current = text;
  for (;;) {
    const next = FILLER.reduce((value, filler) => value.replace(filler, ""), current).trim();
    if (next === current) return current;
    current = next;
  }
}

const resolves = (text: string) => builtInKeys(normalizeTerm(text)) ?? builtInKeys(stripPhrasing(normalizeTerm(text)));

const saysAllergy = (text: string) => /\b(allergy|allergies|allergic|intolerance|intolerant)\b/i.test(text);

// Foods with "and" in their name. Anything else joined by "and" is two rules.
const AND_FOODS = /\b(half and half|mac(aroni)? and cheese|sweet and sour|sweet and low)\b/i;

/** Splits "peanuts, shellfish and eggs" or "pork or beef" into one chunk per food. */
function splitRules(text: string): { part: string; allergy: boolean }[] {
  return text.split(/[,;\n/|]|\.(?=\s|$)|\s[&+]\s/).flatMap((chunk) => {
    const parts = chunk
      .split(/\s+(?:or|nor)\s+/i)
      .flatMap((piece) => (AND_FOODS.test(piece) ? [piece] : piece.split(/\s+and\s+/i)));
    return parts.map((part) => ({ part, allergy: saysAllergy(chunk) }));
  });
}

/** Major allergens named inside a longer phrase, so "peanut butter allergy" still blocks peanuts. */
function allergensWithin(text: string): string[] {
  const words = text.split(/\s+/);
  const phrases = [...words, ...words.slice(1).map((word, index) => `${words[index]} ${word}`)];
  return phrases.flatMap((phrase) => builtInKeys(phrase) ?? []).filter((key) => PICKS.get(key)!.kind === "allergy");
}

export interface RuleSpec {
  key: string;
  label: string;
  kind: RuleKind;
}

/** Turns what the user typed or tapped into rules, preferring the built-in lists. */
export function parseRuleInput(text: string, kind: RuleKind = "avoid"): RuleSpec[] {
  const specs = splitRules(text).flatMap(({ part, allergy }): RuleSpec[] => {
    const typed = normalizeTerm(part);
    if (!typed) return [];
    const keys = resolves(part);
    if (keys) return keys.map((key) => ({ ...PICKS.get(key)! }));
    const stripped = stripPhrasing(typed);
    if (!/\p{L}/u.test(stripped) || stripped.length < 2) return [];
    // "corn-free" and "no corn" name the excluded food, even when picked as a diet.
    const namesFood = stripped !== typed;
    const custom: RuleSpec = {
      key: stripped,
      label: stripped.charAt(0).toUpperCase() + stripped.slice(1),
      kind: allergy ? "allergy" : namesFood && kind === "diet" ? "avoid" : kind,
    };
    const within = custom.kind === "allergy" ? allergensWithin(stripped) : [];
    return [...within.map((key) => ({ ...PICKS.get(key)! })), custom];
  });
  return [...new Map(specs.map((spec) => [spec.key, spec])).values()];
}

export function newRule(spec: RuleSpec): HardRule {
  const own = lockedTerm(spec);
  return {
    ...spec,
    terms: cleanTerms([...(own ? [own] : []), ...starterTerms(spec.key)]),
    aiTerms: [],
    suggested: null,
    listVersion: LIST_VERSION,
  };
}

/**
 * Gives a saved rule the foods its built-in list has gained since it was saved. Only those:
 * a food the user took off the list stays off. No size limit applies, so none can be lost.
 */
export function upgradeRule(rule: HardRule): HardRule {
  const version = rule.listVersion ?? 1;
  if (version >= LIST_VERSION) return rule;
  const have = new Set(rule.terms);
  const added = cleanTerms(termsAddedSince(rule.key, version)).filter((term) => !have.has(term));
  return { ...rule, terms: [...rule.terms, ...added], listVersion: LIST_VERSION };
}

/** The size limit only ever turns away new terms; nothing already listed is dropped. */
export function addTerms(rule: HardRule, terms: readonly string[]): HardRule {
  const added = cleanTerms(terms).filter((term) => !rule.terms.includes(term));
  return { ...rule, terms: [...rule.terms, ...added.slice(0, Math.max(0, LIMITS.termsPerRule - rule.terms.length))] };
}

export function removeTerms(rule: HardRule, terms: readonly string[]): HardRule {
  const drop = new Set(cleanTerms(terms));
  const locked = lockedTerm(rule);
  if (locked) drop.delete(locked);
  return {
    ...rule,
    terms: rule.terms.filter((term) => !drop.has(term)),
    aiTerms: rule.aiTerms.filter((term) => !drop.has(term)),
  };
}

/** Adds AI suggestions. It only ever widens a rule: nothing already listed is removed. */
export function mergeSuggestions(rule: HardRule, suggestions: readonly string[], source: "live" | "mock"): HardRule {
  const merged = addTerms(rule, suggestions);
  const known = new Set(rule.terms);
  return {
    ...merged,
    aiTerms: [...new Set([...rule.aiTerms, ...merged.terms.filter((term) => !known.has(term))])],
    suggested: source,
  };
}

/** Mock suggestions are redone once the real AI is available. */
export const needsSuggestions = (rule: HardRule, mode: "live" | "mock") =>
  rule.suggested === null || (mode === "live" && rule.suggested === "mock");

/**
 * The hard rules a meal must respect: those of everyone eating it, combined per rule.
 * Ids that no longer match a person are ignored, so deleting someone removes their rules.
 * The planner (phase 5) must get rules from here, from the current household.
 */
export function hardRulesForEaters(people: readonly Person[], eaterIds: readonly number[]): HardRule[] {
  const eating = new Set(eaterIds);
  const combined = new Map<string, HardRule>();
  for (const person of people.filter((candidate) => eating.has(candidate.id))) {
    for (const rule of person.hardRules) {
      const seen = combined.get(rule.key);
      combined.set(
        rule.key,
        seen
          ? {
              ...seen,
              kind: seen.kind === "allergy" || rule.kind === "allergy" ? "allergy" : seen.kind,
              terms: [...new Set([...seen.terms, ...rule.terms])],
              aiTerms: [...new Set([...seen.aiTerms, ...rule.aiTerms])],
            }
          : structuredClone(rule),
      );
    }
  }
  return [...combined.values()];
}
