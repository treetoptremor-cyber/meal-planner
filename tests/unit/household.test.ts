import { beforeEach, describe, expect, it, vi } from "vitest";
import { AiError, mockAi } from "@/lib/adapters/ai";
import { callCounters, resetCallCounters } from "@/lib/adapters/counter";
import { getDb } from "@/lib/db";
import { aiCalls, apiCache, people, settings } from "@/lib/db/schema";
import { expandPendingRules, RULE_TERMS_PURPOSE } from "@/lib/household/expand";
import { addTerms, hardRulesForEaters, newRule, parseRuleInput, starterTerms } from "@/lib/household/rules";
import {
  addPerson,
  addRules,
  completeOnboarding,
  editRuleTerms,
  getHousehold,
  listPeople,
  removePerson,
  removeRule,
  updatePerson,
  updateSettings,
} from "@/lib/household/store";
import { ALLERGEN_PICKS, DIET_PICKS, LIMITS } from "@/lib/household/types";
import { personPatchBody, settingsBody } from "@/lib/household/validation";

beforeEach(async () => {
  resetCallCounters();
  mockAi.reset();
  const db = await getDb();
  for (const table of [people, settings, apiCache, aiCalls]) await db.delete(table);
});

async function household(...names: string[]) {
  for (const name of names) await addPerson(name);
  return (await listPeople()).map((person) => person.id);
}

const rulesOf = async (id: number) => (await listPeople()).find((person) => person.id === id)!.hardRules;
const ruleOf = async (id: number, key: string) => (await rulesOf(id)).find((rule) => rule.key === key)!;

describe("built-in term lists", () => {
  it("cover the 9 major allergens and the diet picks", () => {
    expect(ALLERGEN_PICKS).toHaveLength(9);
    for (const pick of [...ALLERGEN_PICKS, ...DIET_PICKS]) {
      expect(starterTerms(pick.key).length, pick.key).toBeGreaterThan(10);
    }
  });

  it.each([
    ["sesame", ["sesame", "tahini", "hummus"]],
    ["milk", ["ghee", "butter", "whey", "pesto"]],
    ["peanut", ["peanut", "satay"]],
    ["shellfish", ["shrimp", "oyster sauce", "mussel"]],
    ["fish", ["fish sauce", "worcestershire", "anchovy"]],
    ["vegetarian", ["fish sauce", "worcestershire", "pesto", "gelatin", "chicken stock"]],
    ["vegan", ["ghee", "egg", "honey", "fish sauce"]],
    ["gluten-free", ["soy sauce", "barley", "seitan"]],
  ])("%s blocks its hidden sources", (key, expected) => {
    expect(starterTerms(key)).toEqual(expect.arrayContaining(expected));
  });

  it("keeps pescatarians eating fish", () => {
    expect(starterTerms("pescatarian")).toContain("chicken");
    expect(starterTerms("pescatarian")).not.toContain("salmon");
  });
});

describe("reading what the user types", () => {
  const keys = (text: string) => parseRuleInput(text).map((rule) => rule.key);

  it.each(["sesame", "Sesame ", "sesame allergy", "no sesame", "allergic to sesame", "Sesame seeds", "sesame-free"])(
    "%j is the built-in sesame rule",
    (text) => {
      expect(parseRuleInput(text)).toEqual([{ key: "sesame", label: "Sesame", kind: "allergy" }]);
    },
  );

  it("understands other names and lists", () => {
    expect(keys("Dairy-free")).toEqual(["milk"]);
    expect(keys("nuts")).toEqual(["tree nut", "peanut"]);
    expect(keys("celiac")).toEqual(["gluten-free"]);
    expect(keys("peanuts, shellfish and eggs")).toEqual(["peanut", "shellfish", "egg"]);
    expect(keys("half and half")).toEqual(["half and half"]);
    expect(keys("  ,  ")).toEqual([]);
  });

  it.each([
    ["sesame.", ["sesame"]],
    ["Sesame!", ["sesame"]],
    ["severe peanut allergy", ["peanut"]],
    ["allergy to shellfish", ["shellfish"]],
    ["I can't eat gluten", ["gluten-free"]],
    ["I\u2019m allergic to eggs", ["egg"]],
    ["no pork or beef", ["pork-free", "beef-free"]],
    ["nuts (all kinds)", ["tree nut", "peanut"]],
    ["pork products", ["pork-free"]],
    ["seafood", ["fish", "shellfish"]],
    ["kiwi and mango allergy", ["kiwi", "mango"]],
    ["peanut butter allergy", ["peanut", "peanut butter"]],
  ])("does not lose the food in %j", (text, expected) => {
    expect(keys(text)).toEqual(expected);
  });

  it("keeps unknown foods as their own rule", () => {
    expect(parseRuleInput("Kiwi allergy")).toEqual([{ key: "kiwi", label: "Kiwi", kind: "allergy" }]);
    expect(parseRuleInput("corn-free", "diet")).toEqual([{ key: "corn", label: "Corn", kind: "avoid" }]);
  });
});

describe("people", () => {
  it("always has exactly one primary person", async () => {
    const [sam, alex, kim] = await household("Sam", "Alex", "Kim");
    const primary = async () => (await listPeople()).filter((person) => person.isPrimary).map((person) => person.id);
    expect(await primary()).toEqual([sam]);
    await updatePerson(kim, { isPrimary: true });
    expect(await primary()).toEqual([kim]);
    await removePerson(kim);
    expect(await primary()).toEqual([sam]);
    await removePerson(sam);
    expect(await primary()).toEqual([alex]);
    await expect(removePerson(alex)).rejects.toThrow("at least one person");
    await expect(updatePerson(999_999, { isPrimary: true })).rejects.toMatchObject({ status: 404 });
    expect(await primary()).toEqual([alex]);
  });

  it("saves every value and lets it be changed", async () => {
    const [sam] = await household("Sam");
    await updatePerson(sam, {
      name: "Samira",
      preferences: { diet: "mostly vegetarian", dislikes: ["olive"], cuisines: ["Thai", "Ethiopian"] },
      macroTargets: { kcal: 2000, protein: 90 },
    });
    await updateSettings({
      units: "metric",
      maxCookMinutesWeekday: 25,
      maxCookMinutesWeekend: 90,
      equipment: ["Oven", "Wok"],
      leftoversDefault: false,
    });
    await completeOnboarding();
    const saved = await getHousehold();
    expect(saved.onboarded).toBe(true);
    expect(saved.people[0]).toMatchObject({
      name: "Samira",
      preferences: { diet: "mostly vegetarian", dislikes: ["olive"], cuisines: ["Thai", "Ethiopian"] },
      macroTargets: { kcal: 2000, protein: 90 },
    });
    expect(saved.settings).toEqual({
      units: "metric",
      weekStart: "monday",
      maxCookMinutesWeekday: 25,
      maxCookMinutesWeekend: 90,
      equipment: ["Oven", "Wok"],
      leftoversDefault: false,
      myBreakfasts: [],
      packedLunchDays: [],
    });
    await updatePerson(sam, { macroTargets: null });
    expect((await listPeople())[0].macroTargets).toBeNull();
  });

  it("starts with the planned defaults", async () => {
    expect((await getHousehold()).settings).toMatchObject({
      units: "us",
      weekStart: "monday",
      leftoversDefault: true,
    });
    await expect(completeOnboarding()).rejects.toThrow("at least one person");
  });

  it("rejects values that make no sense", () => {
    expect(personPatchBody.safeParse({ name: "   " }).success).toBe(false);
    expect(personPatchBody.safeParse({ isPrimary: false }).success).toBe(false);
    expect(personPatchBody.safeParse({ macroTargets: { kcal: -1 } }).success).toBe(false);
    expect(personPatchBody.safeParse({ hardRules: [] }).success).toBe(false);
    expect(personPatchBody.parse({ macroTargets: {} }).macroTargets).toBeNull();
    expect(settingsBody.safeParse({ maxCookMinutesWeekday: 0 }).success).toBe(false);
    expect(settingsBody.safeParse({ units: "imperial" }).success).toBe(false);
  });
});

describe("editing a rule's terms", () => {
  it("adds, removes and restores", async () => {
    const [sam] = await household("Sam");
    await addRules(sam, "sesame", "avoid");
    expect((await ruleOf(sam, "sesame")).terms).toContain("tahini");
    await editRuleTerms(sam, "sesame", { add: ["Gomashio Blends"], remove: ["Tahini"] });
    let { terms } = await ruleOf(sam, "sesame");
    expect(terms).toContain("gomashio blend");
    expect(terms).not.toContain("tahini");
    await editRuleTerms(sam, "sesame", { restore: true });
    ({ terms } = await ruleOf(sam, "sesame"));
    expect(terms).toContain("tahini");
    expect(terms).toContain("gomashio blend");
    await expect(editRuleTerms(sam, "sesame", { remove: terms })).rejects.toThrow("at least one food");
  });

  it("stops accepting new terms at the limit without dropping any", () => {
    const [spec] = parseRuleInput("sesame");
    const full = addTerms(newRule(spec), Array.from({ length: LIMITS.termsPerRule + 100 }, (_, index) => `food number ${index}`));
    expect(full.terms).toHaveLength(LIMITS.termsPerRule);
    expect(full.terms).toEqual(expect.arrayContaining(newRule(spec).terms));
    expect(addTerms(full, ["one more food"]).terms).toEqual(full.terms);
  });

  it("never drops a typed-in food from its own rule", async () => {
    const [sam] = await household("Sam");
    await addRules(sam, "Cilantro", "avoid");
    await editRuleTerms(sam, "cilantro", { remove: ["cilantro"] });
    expect((await ruleOf(sam, "cilantro")).terms).toEqual(["cilantro"]);
  });

  it("does not duplicate a rule, and keeps edits when it is added again", async () => {
    const [sam] = await household("Sam");
    await addRules(sam, "sesame", "avoid");
    await editRuleTerms(sam, "sesame", { add: ["benne wafer"] });
    await addRules(sam, "Sesame allergy", "avoid");
    expect(await rulesOf(sam)).toHaveLength(1);
    expect((await ruleOf(sam, "sesame")).terms).toContain("benne wafer");
    await removeRule(sam, "sesame");
    expect(await rulesOf(sam)).toEqual([]);
  });
});

describe("AI term suggestions and call budgets", () => {
  async function threePeopleSixRules() {
    const [sam, alex, kim] = await household("Sam", "Alex", "Kim");
    await addRules(sam, "sesame, peanut", "avoid");
    await addRules(alex, "vegetarian, cilantro", "avoid");
    await addRules(kim, "milk, shellfish", "avoid");
    return { sam, alex, kim };
  }

  it("makes 1 call for 3 people with 6 rules, and 0 for cached rules", async () => {
    const { sam, alex } = await threePeopleSixRules();
    expect((await getHousehold()).pendingSuggestions).toBe(6);
    expect(callCounters.ai.count()).toBe(0);

    await expandPendingRules();
    expect(callCounters.ai.count()).toBe(1);
    expect((await getHousehold()).pendingSuggestions).toBe(0);
    const sesame = await ruleOf(sam, "sesame");
    expect(sesame.terms).toEqual(expect.arrayContaining(["tahini", "sesame ginger dressing"]));
    expect(sesame.aiTerms).toEqual(["sesame ginger dressing"]);
    expect((await ruleOf(alex, "cilantro")).terms).toEqual(["cilantro", "coriander leaf"]);

    await expandPendingRules();
    await addPerson("Jo");
    const jo = (await listPeople()).at(-1)!.id;
    await addRules(jo, "Sesame, Peanuts, dairy", "avoid");
    await expandPendingRules();
    expect(callCounters.ai.count()).toBe(1);
    expect((await ruleOf(jo, "sesame")).aiTerms).toEqual(["sesame ginger dressing"]);

    const log = await (await getDb()).select().from(aiCalls).orderBy(aiCalls.id);
    expect(log.map((row) => [row.purpose, row.cached])).toEqual([
      [RULE_TERMS_PURPOSE, false],
      [RULE_TERMS_PURPOSE, true],
    ]);
  });

  it("asks only about rules that are not cached, shared across people by label", async () => {
    const [sam, alex] = await household("Sam", "Alex");
    await addRules(sam, "sesame", "avoid");
    await expandPendingRules();
    await addRules(alex, "sesame, egg, soy", "avoid");
    await expandPendingRules();
    expect(callCounters.ai.count()).toBe(2);
    expect(JSON.parse(mockAi.prompts[1].input)).toEqual({ labels: ["egg", "soy"] });
    const cached = await (await getDb()).select().from(apiCache);
    expect(cached.every((row) => row.expiresAt === null)).toBe(true);
  });

  it("shares one call between overlapping requests", async () => {
    await threePeopleSixRules();
    await Promise.all([expandPendingRules(), expandPendingRules(), expandPendingRules()]);
    expect(callCounters.ai.count()).toBe(1);
  });

  it("keeps the user's edits, and only ever widens a rule", async () => {
    const [sam] = await household("Sam");
    await addRules(sam, "sesame", "avoid");
    await editRuleTerms(sam, "sesame", { add: ["benne wafer"] });
    mockAi.setResponse(RULE_TERMS_PURPOSE, { rules: [{ label: "Sesame", terms: [] }] });
    const before = (await ruleOf(sam, "sesame")).terms;
    await expandPendingRules();
    expect((await ruleOf(sam, "sesame")).terms).toEqual(before);
  });

  it("accepts terms carrying characters the database refuses, with them removed", async () => {
    const [sam] = await household("Sam");
    await addRules(sam, "sesame", "avoid");
    mockAi.setResponse(RULE_TERMS_PURPOSE, { rules: [{ label: "sesame", terms: ["black seed crunch\u0000", "\ud800"] }] });
    await expandPendingRules();
    expect(callCounters.ai.count()).toBe(1);
    expect((await ruleOf(sam, "sesame")).aiTerms).toEqual(["black seed crunch"]);
  });

  it.each([
    ["the wrong shape", { nope: true }],
    ["a missing rule", { rules: [{ label: "sesame", terms: ["x"] }] }],
  ])("retries once on %s, then fails without losing the built-in terms", async (_name, bad) => {
    const [sam] = await household("Sam");
    await addRules(sam, "sesame, peanut", "avoid");
    mockAi.setResponse(RULE_TERMS_PURPOSE, bad);
    await expect(expandPendingRules()).rejects.toThrow(AiError);
    expect(callCounters.ai.count()).toBe(2);
    expect((await ruleOf(sam, "sesame")).terms).toContain("tahini");
    expect((await getHousehold()).pendingSuggestions).toBe(2);
    expect(await (await getDb()).select().from(apiCache)).toHaveLength(0);

    mockAi.reset();
    await expandPendingRules();
    expect((await getHousehold()).pendingSuggestions).toBe(0);
  });
});

describe("with a real OpenAI key (HTTP stubbed)", () => {
  it("asks again for rules that only had mock suggestions, in one strict request", async () => {
    const [sam] = await household("Sam");
    await addRules(sam, "sesame, gluten-free", "avoid");
    await expandPendingRules();
    expect((await getHousehold()).pendingSuggestions).toBe(0);

    const bodies: { instructions: string; text: unknown; input: unknown }[] = [];
    const answer = {
      rules: [
        { label: "Gluten free", terms: ["spelt flour"] },
        { label: "sesame", terms: ["sesame brittle"] },
      ],
    };
    vi.stubEnv("MOCK_EXTERNAL", "");
    vi.stubEnv("AI_PROVIDER", "openai");
    vi.stubEnv("AI_API_KEY", "test-value");
    vi.stubEnv("AI_MODEL", "test-model");
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      bodies.push(JSON.parse(init.body as string));
      return Response.json({
        id: "resp_test",
        object: "response",
        status: "completed",
        output: [
          {
            type: "message",
            id: "msg_test",
            role: "assistant",
            status: "completed",
            content: [{ type: "output_text", text: JSON.stringify(answer), annotations: [] }],
          },
        ],
        usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 },
      });
    });
    try {
      expect((await getHousehold()).pendingSuggestions).toBe(2);
      await expandPendingRules();
      expect(bodies).toHaveLength(1);
      expect(bodies[0].text).toMatchObject({ format: { type: "json_schema", name: "rule-terms", strict: true } });
      expect(JSON.stringify(bodies[0].input)).not.toContain("Sam");
      expect((await ruleOf(sam, "sesame")).terms).toContain("sesame brittle");
      expect((await ruleOf(sam, "gluten-free")).terms).toContain("spelt flour");
      expect((await getHousehold()).pendingSuggestions).toBe(0);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe("deleting a person", () => {
  it("removes their rules from future plans", async () => {
    const [sam, alex] = await household("Sam", "Alex");
    await addRules(sam, "sesame", "avoid");
    await addRules(alex, "peanut", "avoid");
    const everyone = [sam, alex];
    const keys = async () => hardRulesForEaters(await listPeople(), everyone).map((rule) => rule.key);
    expect(await keys()).toEqual(["sesame", "peanut"]);
    await removePerson(alex);
    // Even a meal that still lists them as an eater no longer carries their rules.
    expect(await keys()).toEqual(["sesame"]);
    expect(JSON.stringify(await (await getDb()).select().from(people))).not.toContain("peanut");
  });

  it("combines the same rule across eaters, keeping every term", async () => {
    const [sam, alex] = await household("Sam", "Alex");
    await addRules(sam, "sesame", "avoid");
    await addRules(alex, "sesame", "avoid");
    await editRuleTerms(sam, "sesame", { remove: ["hummus"] });
    await editRuleTerms(alex, "sesame", { remove: ["tahini"] });
    const [rule] = hardRulesForEaters(await listPeople(), [sam, alex]);
    expect(rule.terms).toEqual(expect.arrayContaining(["hummus", "tahini"]));
    expect(hardRulesForEaters(await listPeople(), [sam])[0].terms).not.toContain("hummus");
  });
});
