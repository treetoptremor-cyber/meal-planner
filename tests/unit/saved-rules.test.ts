// Rules saved before the built-in lists grew hold the old copy of their list.
import { beforeEach, describe, expect, it } from "vitest";
import { mockAi } from "@/lib/adapters/ai";
import { getDb } from "@/lib/db";
import { aiCalls, apiCache, ingredientFoods, libraryCards, pantryItems, people, planMeals, plans, settings, shoppingItems } from "@/lib/db/schema";
import { addTerms, newRule, parseRuleInput, upgradeRule } from "@/lib/household/rules";
import { LIST_VERSION, STARTER_TERMS } from "@/lib/household/starter-terms";
import { addPerson, editRuleTerms, listPeople } from "@/lib/household/store";
import { DIET_PICKS, ALLERGEN_PICKS, LIMITS, type HardRule } from "@/lib/household/types";
import { generatePlan, getPlanState } from "@/lib/plan/store";

beforeEach(async () => {
  mockAi.reset();
  const db = await getDb();
  for (const table of [shoppingItems, planMeals, plans, apiCache, aiCalls, ingredientFoods, libraryCards, pantryItems, people, settings]) {
    await db.delete(table);
  }
});

/** As the first version stored it: no list version, and "parmesan" taken off by the user. */
const OLD: HardRule = {
  key: "vegetarian",
  label: "Vegetarian",
  kind: "diet",
  terms: ["chicken", "pork", "beef", "fish", "my own food"],
  aiTerms: ["my own food"],
  suggested: "mock",
};

async function savedBefore(rule: HardRule = OLD): Promise<number> {
  await addPerson("Ana");
  await (await getDb()).update(people).set({ hardRules: [rule] });
  return (await listPeople())[0].id;
}
const ruleOf = async () => (await listPeople())[0].hardRules[0];

async function goatCards() {
  const db = await getDb();
  for (let i = 0; i < 8; i++) {
    await db.insert(libraryCards).values({
      title: `Stew ${i}`,
      summary: "",
      sourceUrl: `https://example.com/stew-${i}`,
      sourceType: "blog",
      ingredients: ["goat", "potatoes"].map((name) => ({ name, qty: 100, unit: "g" as const, grams: 100, query: name })),
      tags: [],
      cuisine: null,
      cookMinutes: 25,
      mealTypes: ["dinner"],
      sourceLines: [],
      partial: false,
    });
  }
}

describe("a rule saved before the lists grew", () => {
  it("gains the added foods, and keeps the user's own edits", async () => {
    await savedBefore();
    const rule = await ruleOf();
    expect(rule.terms).toEqual(expect.arrayContaining([...OLD.terms, "goat", "lardon", "merguez", "pigeon"]));
    // On the first list and not in the saved copy, so the user took it off.
    expect(rule.terms).not.toContain("parmesan");
    expect(rule.aiTerms).toEqual(["my own food"]);
    expect(rule.listVersion).toBe(LIST_VERSION);
  });

  it("lets an added food be taken off for good, and restored", async () => {
    const id = await savedBefore();
    await editRuleTerms(id, "vegetarian", { remove: ["goat"] });
    expect((await ruleOf()).terms).not.toContain("goat");
    expect((await ruleOf()).terms).toContain("merguez");
    await editRuleTerms(id, "vegetarian", { restore: true });
    expect((await ruleOf()).terms).toEqual(expect.arrayContaining(["goat", "parmesan", "my own food"]));
  });

  it("is never planned a food added since", async () => {
    await savedBefore();
    await goatCards();
    const state = await generatePlan("2027-01-04");
    expect(JSON.stringify([state.days, state.shopping])).not.toMatch(/goat/i);
  });

  it("hides such a meal planned before", async () => {
    await addPerson("Ana");
    await goatCards();
    expect(JSON.stringify((await generatePlan("2027-01-04")).days)).toMatch(/goat/);
    await (await getDb()).update(people).set({ hardRules: [OLD] });
    const state = await getPlanState("2027-01-04");
    expect(JSON.stringify([state.days, state.shopping])).not.toMatch(/goat/i);
  });

  it.each([
    ["celiac disease", "rye"],
    ["coeliac disease", "barley"],
    ["soja", "tofu"],
    ["sea food", "shrimp"],
    ["plant-based", "ghee"],
  ])("saved as %j before the name was known, now blocks %s", async (name, food) => {
    await savedBefore({ key: name, label: name, kind: "allergy", terms: [name], aiTerms: [], suggested: null });
    expect((await ruleOf()).terms).toEqual(expect.arrayContaining([name, food]));
    // Added now, the same words are the built-in rule.
    expect(parseRuleInput(name).flatMap((spec) => newRule(spec).terms)).toContain(food);
  });

  it("leaves a typed-in food rule as it was", () => {
    const typed: HardRule = { key: "kiwi", label: "Kiwi", kind: "allergy", terms: ["kiwi"], aiTerms: [], suggested: null };
    expect(upgradeRule(typed).terms).toEqual(["kiwi"]);
  });
});

describe("list sizes", () => {
  it("leaves room for the user's own foods on every built-in rule", () => {
    for (const pick of [...ALLERGEN_PICKS, ...DIET_PICKS]) {
      const rule = newRule(parseRuleInput(pick.key)[0]);
      expect(rule.terms.length, pick.key).toBeLessThan(LIMITS.termsPerRule / 2);
      expect(addTerms(rule, ["something of mine"]).terms).toContain("something of mine");
      expect(STARTER_TERMS[pick.key].length).toBeGreaterThan(0);
    }
  });
});
