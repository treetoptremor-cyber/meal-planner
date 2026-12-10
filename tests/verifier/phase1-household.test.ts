// Verifier (phase 1): hard-rule term lists, adversarial AI suggestions, call budgets
// measured with the mock AI call counter, and household invariants.
import { beforeEach, describe, expect, it } from "vitest";
import { AiError, mockAi } from "@/lib/adapters/ai";
import { callCounters, resetCallCounters } from "@/lib/adapters/counter";
import { getDb } from "@/lib/db";
import { aiCalls, apiCache, people, settings } from "@/lib/db/schema";
import { expandPendingRules, RULE_TERMS_PURPOSE } from "@/lib/household/expand";
import { hardRulesForEaters, parseRuleInput } from "@/lib/household/rules";
import {
  addPerson,
  addRules,
  editRuleTerms,
  getHousehold,
  listPeople,
  removePerson,
  updatePerson,
} from "@/lib/household/store";
import { LIMITS } from "@/lib/household/types";
import { personPatchBody, settingsBody } from "@/lib/household/validation";

beforeEach(async () => {
  resetCallCounters();
  mockAi.reset();
  const db = await getDb();
  for (const table of [people, settings, apiCache, aiCalls]) await db.delete(table);
});

async function person(name: string, rules?: string, kind: "allergy" | "diet" | "avoid" = "avoid") {
  await addPerson(name);
  const id = (await listPeople()).at(-1)!.id;
  if (rules) await addRules(id, rules, kind);
  return id;
}
const rule = async (id: number, key: string) =>
  (await listPeople()).find((p) => p.id === id)!.hardRules.find((r) => r.key === key);
const termsFor = async (id: number) =>
  new Set(hardRulesForEaters(await listPeople(), [id]).flatMap((r) => r.terms));

describe("hard rules block compound ingredients without any AI", () => {
  // Every case is the rule as a user would add it, and a sneaky ingredient it must block.
  it.each([
    ["sesame", "allergy", ["tahini", "sesame oil", "hummus", "halva"]],
    ["Allergic to sesame seeds", "avoid", ["tahini"]],
    ["severe sesame allergy", "avoid", ["tahini"]],
    ["SESAME!", "avoid", ["tahini"]],
    ["sesame-free", "diet", ["tahini"]],
    ["vegetarian", "diet", ["fish sauce", "worcestershire", "pesto", "anchovy", "chicken stock", "gelatin"]],
    ["vegan", "diet", ["ghee", "fish sauce", "worcestershire", "pesto", "honey", "mayonnaise", "butter"]],
    ["dairy", "allergy", ["ghee", "pesto", "butter", "parmesan"]],
    ["fish", "allergy", ["fish sauce", "worcestershire", "anchovy", "dashi"]],
    ["shellfish", "allergy", ["oyster sauce", "shrimp paste", "prawn"]],
    ["peanuts", "allergy", ["peanut butter", "satay", "groundnut"]],
    ["nuts", "allergy", ["pesto", "almond", "peanut butter"]],
    ["gluten free", "diet", ["worcestershire", "soy sauce", "barley", "pasta"]],
    ["no pork", "diet", ["bacon", "lard", "prosciutto"]],
  ] as const)('"%s" (%s) blocks %j', async (text, kind, sneaky) => {
    const id = await person("Sam", text, kind);
    const terms = await termsFor(id);
    for (const term of sneaky) expect(terms, `${text} must block ${term}`).toContain(term);
    expect(callCounters.ai.count()).toBe(0);
  });

  it("splits a typed list into separate rules", () => {
    expect(parseRuleInput("peanuts, shellfish and eggs", "allergy").map((r) => r.key)).toEqual([
      "peanut",
      "shellfish",
      "egg",
    ]);
  });

  it("an allergy typed as a dish still blocks the major allergen inside it", () => {
    expect(parseRuleInput("peanut butter allergy").map((r) => r.key)).toContain("peanut");
    expect(parseRuleInput("sesame oil allergy").map((r) => r.key)).toContain("sesame");
  });
});

describe("adversarial AI suggestions can only widen a rule", () => {
  it("an AI answer that omits tahini or returns junk never removes built-in terms", async () => {
    const id = await person("Sam", "sesame, vegetarian");
    const before = await termsFor(id);
    mockAi.setResponse(RULE_TERMS_PURPOSE, {
      rules: [
        { label: "SESAME ", terms: ["", " ", "x", "42", "!!!", "a".repeat(500), "Sesame Brittle"] },
        { label: "vegetarian", terms: [] },
        // Not asked for: must not attach to anyone.
        { label: "peanut", terms: ["peanut"] },
      ],
    });
    await expandPendingRules();
    expect(callCounters.ai.count()).toBe(1);
    const after = await termsFor(id);
    for (const term of before) expect(after).toContain(term);
    expect(after).toContain("sesame brittle");
    for (const term of after) {
      expect(term.length).toBeLessThanOrEqual(LIMITS.labelLength);
      expect(term).toMatch(/\p{L}/u);
      expect(term.length).toBeGreaterThan(1);
    }
    expect((await rule(id, "peanut"))).toBeUndefined();
    expect((await getHousehold()).pendingSuggestions).toBe(0);
  });

  it("a flood of AI terms is capped and keeps every built-in term", async () => {
    const id = await person("Sam", "sesame");
    mockAi.setResponse(RULE_TERMS_PURPOSE, {
      rules: [{ label: "sesame", terms: Array.from({ length: 2000 }, (_, i) => `food number ${i}`) }],
    });
    await expandPendingRules();
    const sesame = (await rule(id, "sesame"))!;
    expect(sesame.terms).toContain("tahini");
    expect(sesame.terms.length).toBeLessThanOrEqual(LIMITS.termsPerRule);
  });

  it.each([
    ["null", null],
    ["a string", "tahini"],
    ["terms of the wrong type", { rules: [{ label: "sesame", terms: [1, 2] }] }],
    ["an extra-label-only answer", { rules: [{ label: "peanut", terms: ["x"] }] }],
  ])("%s: one retry, then a clear AiError, nothing cached, built-in terms kept", async (_name, bad) => {
    const id = await person("Sam", "sesame");
    mockAi.setResponse(RULE_TERMS_PURPOSE, bad);
    const error = await expandPendingRules().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AiError);
    expect((error as Error).message).toMatch(/try again/i);
    expect(callCounters.ai.count()).toBe(2);
    expect(await (await getDb()).select().from(apiCache)).toHaveLength(0);
    expect((await rule(id, "sesame"))!.terms).toContain("tahini");
  });
});

describe("call budgets (mock AI counter)", () => {
  it("3 people with 6 distinct rules (mixed kinds, typed variants) make exactly 1 call", async () => {
    await person("Ana", "Sesame allergy, no pork", "allergy");
    await person("Ben", "vegan, cilantro");
    await person("Cy", "shellfish", "allergy");
    await person("Cy2"); // a person with no rules
    const cy = (await listPeople())[2].id;
    await addRules(cy, "gluten-free", "diet");
    expect((await getHousehold()).pendingSuggestions).toBe(6);
    await expandPendingRules();
    expect(callCounters.ai.count()).toBe(1);
    expect(mockAi.prompts).toHaveLength(1);
    expect(JSON.parse(mockAi.prompts[0].input).labels).toHaveLength(6);
  });

  it("a person whose rules are all cached makes 0 calls, even after the original holder is deleted", async () => {
    const a = await person("Ana", "sesame, peanut, cilantro");
    await person("Ben", "vegan, soy, shellfish");
    await expandPendingRules();
    expect(callCounters.ai.count()).toBe(1);
    await removePerson(a);
    resetCallCounters();
    await person("Dee", "Sesame seeds, PEANUTS, Cilantro, vegan");
    await expandPendingRules();
    expect(callCounters.ai.count()).toBe(0);
    const dee = (await listPeople()).at(-1)!;
    expect(dee.hardRules.find((r) => r.key === "sesame")!.aiTerms).toEqual(["sesame ginger dressing"]);
    expect(dee.hardRules.every((r) => r.suggested === "mock")).toBe(true);
  });

  it("a mix of cached and new rules asks only for the new ones, in 1 call", async () => {
    await person("Ana", "sesame, peanut");
    await expandPendingRules();
    await person("Ben", "sesame, peanut, mustard, celery");
    await expandPendingRules();
    expect(callCounters.ai.count()).toBe(2);
    expect(JSON.parse(mockAi.prompts[1].input).labels).toEqual(["celery", "mustard"]);
  });

  it("repeating expansion with nothing new makes 0 calls; 5 concurrent expansions make 1", async () => {
    await person("Ana", "sesame, peanut");
    await person("Ben", "milk, egg");
    await Promise.all(Array.from({ length: 5 }, () => expandPendingRules()));
    expect(callCounters.ai.count()).toBe(1);
    await expandPendingRules();
    await expandPendingRules();
    expect(callCounters.ai.count()).toBe(1);
  });

  it("rule-term cache entries never expire", async () => {
    await person("Ana", "sesame, mustard");
    await expandPendingRules();
    const rows = await (await getDb()).select().from(apiCache);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((row) => row.expiresAt === null)).toBe(true);
  });
});

describe("people", () => {
  const primaries = async () => (await listPeople()).filter((p) => p.isPrimary).length;

  it("exactly one primary through add, re-assign and delete", async () => {
    const a = await person("Ana");
    const b = await person("Ben");
    const c = await person("Cy");
    expect(await primaries()).toBe(1);
    await updatePerson(c, { isPrimary: true });
    expect(await primaries()).toBe(1);
    expect((await listPeople()).find((p) => p.isPrimary)!.id).toBe(c);
    await removePerson(c);
    expect(await primaries()).toBe(1);
    await removePerson(a);
    expect(await primaries()).toBe(1);
    await expect(removePerson(b)).rejects.toThrow(/at least one person/);
    expect(personPatchBody.safeParse({ isPrimary: false }).success).toBe(false);
  });

  it("deleting a person removes their rules from every future eater list", async () => {
    const a = await person("Ana", "sesame", "allergy");
    const b = await person("Ben", "vegetarian", "diet");
    await removePerson(b);
    const rules = hardRulesForEaters(await listPeople(), [a, b]);
    expect(rules.map((r) => r.key)).toEqual(["sesame"]);
    // Re-adding someone with the same name does not resurrect the old rules.
    const b2 = await person("Ben");
    expect(hardRulesForEaters(await listPeople(), [a, b2]).map((r) => r.key)).toEqual(["sesame"]);
  });

  it("a typed food cannot be removed from its own rule, and a rule cannot be emptied", async () => {
    const a = await person("Ana", "cilantro");
    await editRuleTerms(a, "cilantro", { remove: ["cilantro", "Cilantro "] });
    expect((await rule(a, "cilantro"))!.terms).toContain("cilantro");
    const sesame = await person("Ben", "sesame");
    const all = (await rule(sesame, "sesame"))!.terms;
    await expect(editRuleTerms(sesame, "sesame", { remove: all })).rejects.toThrow(/at least one food/);
    expect((await rule(sesame, "sesame"))!.terms).toContain("tahini");
  });

  it("rejects bad settings and macro values", () => {
    for (const body of [
      { maxCookMinutesWeekday: 4 },
      { maxCookMinutesWeekend: 481 },
      { maxCookMinutesWeekday: 20.5 },
      { units: "imperial" },
      { leftoversDefault: "yes" },
      { equipment: Array.from({ length: 41 }, (_, i) => `tool ${i}`) },
      { extra: 1 },
    ]) {
      expect(settingsBody.safeParse(body).success, JSON.stringify(body)).toBe(false);
    }
    for (const macroTargets of [{ kcal: -1 }, { kcal: "2000" }, { protein: 1e9 }, { sugar: 10 }]) {
      expect(personPatchBody.safeParse({ macroTargets }).success, JSON.stringify(macroTargets)).toBe(false);
    }
  });
});
