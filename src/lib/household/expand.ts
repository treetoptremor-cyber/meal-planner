import { RULE_TERMS_PURPOSE } from "./expand-purpose";
export { RULE_TERMS_PURPOSE };
import { z } from "zod";
import { getAi } from "@/lib/adapters/ai";
import { TTL } from "@/lib/cache";
import { mergeSuggestions, needsSuggestions, normalizeTerm } from "./rules";
import { changeRules, HouseholdError, listPeople } from "./store";

const PROMPT_VERSION = "1";

const INSTRUCTIONS = `You help a meal planner enforce strict food rules (allergies, never-eat foods and strict diets).
For each rule label, list the ingredient names that break the rule: the food itself, its common varieties,
and sauces, condiments and packaged foods that usually contain it or are made from it.
Use short ingredient names in lowercase. Do not list foods that are normally safe, and do not explain.
Return one entry for every label, repeating the label exactly as given.`;

/** Compares labels loosely, so "gluten free" still answers "gluten-free". */
const sameLabel = (label: string) => normalizeTerm(label).replace(/-/g, " ");

/** Every requested label must be answered, or the whole response is invalid and retried. */
function responseSchema(labels: string[]) {
  return z
    .object({ rules: z.array(z.object({ label: z.string(), terms: z.array(z.string()) })) })
    .refine(
      (output) => {
        const answered = new Set(output.rules.map((rule) => sameLabel(rule.label)));
        return labels.every((label) => answered.has(sameLabel(label)));
      },
      { message: "Some rules were not answered" },
    );
}

/**
 * Asks the AI for extra terms for every rule in the household that has none yet:
 * one call for all labels not already cached, and no call if all are cached.
 * Throws `AiError`; the built-in terms stay in force either way.
 */
export async function expandPendingRules(): Promise<void> {
  const ai = getAi();
  const pending = (await listPeople()).flatMap((person) =>
    person.hardRules.filter((rule) => needsSuggestions(rule, ai.mode)).map((rule) => ({ personId: person.id, rule })),
  );
  const keys = [...new Set(pending.map((entry) => entry.rule.key))].sort();
  if (!keys.length) return;

  const suggestions = await ai.generatePerItem({
    purpose: RULE_TERMS_PURPOSE,
    promptVersion: PROMPT_VERSION,
    ttlMs: TTL.ruleTerms,
    items: keys,
    inputOf: (key) => key,
    prompt: (missing) => ({
      instructions: INSTRUCTIONS,
      input: JSON.stringify({ labels: missing }),
      schema: responseSchema(missing),
    }),
    resultsOf: (output, missing) =>
      missing.map((key) =>
        output.rules.filter((rule) => sameLabel(rule.label) === sameLabel(key)).flatMap((rule) => rule.terms).slice(0, 80),
      ),
  });
  const byKey = new Map(keys.map((key, index) => [key, suggestions[index]]));

  for (const personId of new Set(pending.map((entry) => entry.personId))) {
    try {
      // Merge into what is stored now, in case rules were edited while the AI was working.
      await changeRules(personId, (rules) =>
        rules.map((rule) => {
          const found = byKey.get(rule.key);
          return found && needsSuggestions(rule, ai.mode) ? mergeSuggestions(rule, found, ai.mode) : rule;
        }),
      );
    } catch (error) {
      // The person was removed meanwhile.
      if (!(error instanceof HouseholdError && error.status === 404)) throw error;
    }
  }
}
