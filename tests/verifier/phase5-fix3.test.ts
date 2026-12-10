// Verifier (phase 5, fix round 3): the safe-food exceptions must fail closed. Checked by
// property over the builder's own tables, so any later entry is covered too:
//  1. an unknown word before an exception, in any joining form, keeps the cleared word blocked;
//  2. a listed food blocked on its own stays blocked beside every exception of its rule;
//  3. targeted cases for slashes, long dashes, "free" labels and the new animal names.
import { describe, expect, it } from "vitest";
import { findViolations } from "@/lib/household/match";
import { newRule, parseRuleInput } from "@/lib/household/rules";
import { ALSO_KNOWN, SAFE_PHRASES } from "@/lib/household/safe-foods";
import { ALLERGEN_PICKS, DIET_PICKS } from "@/lib/household/types";

const PICKS = [...ALLERGEN_PICKS, ...DIET_PICKS];
const checker = (key: string, kind: "allergy" | "diet" | "avoid" = "allergy") => {
  const rules = parseRuleInput(key, kind).map(newRule);
  return { rules, blocked: (text: string) => findViolations([text], rules).length > 0 };
};
const hasWord = (phrase: string, word: string) =>
  new RegExp(`(^|[^a-z])${word.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(e?s)?($|[^a-z])`).test(phrase.toLowerCase());

describe("fail closed: an unknown word before an exception keeps the cleared word blocked", () => {
  it("holds for every exception of every built-in rule (except before: 'any')", () => {
    const leaks: string[] = [];
    let checked = 0;
    for (const pick of PICKS) {
      const { blocked } = checker(pick.key, pick.kind);
      for (const entry of SAFE_PHRASES.filter((e) => e.rules.includes(pick.key) && e.before !== "any")) {
        for (const phrase of entry.phrases) {
          if (blocked(phrase)) continue;
          if (!entry.clears.some((word) => blocked(word) && hasWord(phrase, word))) continue;
          for (const text of ["and", "or", "n", "&", "+"].map((j) => `zorbl ${j} ${phrase}`)
            .concat([`zorbl/${phrase}`, `zorbl-${phrase}`, `zorbl—${phrase}`, `zorbl ${phrase}`, `fresh zorbl ${phrase}`])) {
            checked++;
            if (!blocked(text)) leaks.push(`${pick.key}: ${text}`);
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(5000);
    expect(leaks).toEqual([]);
  }, 120_000);
});

describe("monotone: a listed food stays blocked beside every exception of its rule", () => {
  // Meat rules carry the dish exceptions of rounds 2 and 3.
  it.each(["pork-free", "beef-free", "red-meat-free", "vegetarian"])("%s", (key) => {
    const { rules, blocked } = checker(key, "diet");
    const terms = rules.flatMap((rule) => rule.terms);
    const subjects = [...new Set([...terms, ...terms.flatMap((term) => ALSO_KNOWN[term] ?? [])])].filter(blocked);
    const phrases = SAFE_PHRASES.filter((e) => e.rules.includes(key)).flatMap((e) => e.phrases);
    const leaks: string[] = [];
    for (const phrase of phrases) {
      for (const subject of subjects) {
        // A subject that is part of the exception itself ("oyster mushroom steak") isn't a leak.
        if (hasWord(phrase, subject)) continue;
        for (const text of [`${subject} and ${phrase}`, `${subject} ${phrase}`, `${subject}-${phrase}`, `${phrase} and ${subject}`]) {
          if (!blocked(text)) leaks.push(text);
        }
      }
    }
    expect(leaks).toEqual([]);
  }, 120_000);
});

describe("targeted cases (round 3)", () => {
  it.each([
    ["cow/chicken meatballs", "beef"], ["chicken/cow meatballs", "beef"], ["boar/beef meatballs", "pork"], ["beef/boar meatballs", "pork"],
    ["chicken w/ boar", "pork"], ["beef meatballs and/or pork sausage", "pork"],
    ["hot—dog", "pork"], ["pork—free sausage", "pork"], ["beef — pork meatballs", "pork"], ["beef ― pork", "pork"],
    ["not pork free sausages", "pork"], ["non pork-free sausage", "pork"], ["pork-free and beef sausages", "beef"],
    ["vegan pork and chicken", "vegetarian"], ["vegan bacon chicken", "vegetarian"],
    ["regular and dairy free cheese", "milk"], ["dairy-free and regular cheese", "milk"],
    ["cow tongue", "beef"], ["cow and cows milk", "beef"], ["yak stew", "red meat"], ["camel burger", "red meat"],
    ["Boar ragu", "pork"], ["kurobuta chops", "pork"], ["picanha", "beef"], ["osso buco", "beef"], ["deer stew", "vegetarian"],
    ["whole and coconut milk", "milk"], ["cow and coconut milk", "milk"], ["goat and coconut milk", "milk"],
    ["wheat and rice noodles", "wheat"], ["egg and rice noodles", "wheat"],
    ["king crab apple", "shellfish"], ["lump crab apple", "shellfish"], ["crab apple salad", "shellfish"],
    ["zorbl vegetable mince", "vegetarian"], ["zorbl and cauliflower wings", "vegetarian"], ["zorbl and beef meatballs", "pork"],
  ])("blocked: %s for %s", (food, rule) => {
    expect(checker(rule).blocked(food)).toBe(true);
  });

  it.each([
    ["cow's milk", "beef"], ["cows milk", "beef"], ["yak butter", "red meat"], ["camel milk", "red meat"],
    ["dairy free cheese", "milk"], ["tomatoes and coconut milk", "milk"], ["beef and rice noodles", "wheat"],
    ["beef meatballs", "pork"], ["Spaghetti with beef meatballs", "pork"], ["chicken bulgogi", "beef"],
  ])("allowed: %s for %s", (food, rule) => {
    expect(checker(rule).blocked(food)).toBe(false);
  });
});
