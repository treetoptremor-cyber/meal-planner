// Verifier (phase 5, fix round 1): the longer built-in lists and the refresh of saved rules.
// Checks over-blocking of ordinary safe foods, that foods a user removed stay removed, that
// phase 1's rule budgets and the phase 5 "Done when" items still hold with the long lists.
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { mockAi, type AiPrompt } from "@/lib/adapters/ai";
import { callCounters, resetCallCounters } from "@/lib/adapters/counter";
import { getDb } from "@/lib/db";
import {
  aiCalls,
  apiCache,
  ingredientFoods,
  libraryCards,
  pantryItems,
  people,
  planMeals,
  plans,
  settings,
  shoppingItems,
} from "@/lib/db/schema";
import { expandPendingRules } from "@/lib/household/expand";
import { findViolations } from "@/lib/household/match";
import { newRule, parseRuleInput, starterTerms } from "@/lib/household/rules";
import { STARTER_TERMS, termsAddedSince } from "@/lib/household/starter-terms";
import { addPerson, addRules, editRuleTerms, listPeople } from "@/lib/household/store";
import { ALLERGEN_PICKS, DIET_PICKS, LIMITS, type HardRule } from "@/lib/household/types";
import { generatePlan } from "@/lib/plan/store";
import type { PlanState } from "@/lib/plan/types";

const WEEK = "2027-02-01";

beforeEach(async () => {
  resetCallCounters();
  mockAi.reset();
  const db = await getDb();
  for (const table of [shoppingItems, planMeals, plans, apiCache, aiCalls, ingredientFoods, libraryCards, pantryItems, people, settings]) {
    await db.delete(table);
  }
});

const rulesFor = (text: string) => parseRuleInput(text, "allergy").map(newRule);
const blocked = (food: string, rule: string) => findViolations([food], rulesFor(rule)).length > 0;
const meals = (state: PlanState) => state.days.flatMap((day) => day.meals);

let serial = 0;
async function card(
  title: string,
  ingredients: string[],
  cuisine: string | null = null,
  mealTypes: ("breakfast" | "lunch" | "dinner")[] = ["dinner"],
) {
  serial++;
  await (await getDb()).insert(libraryCards).values({
    title,
    summary: "",
    sourceUrl: `https://verifier.example.com/fix1-${serial}`,
    sourceType: "blog",
    ingredients: ingredients.map((name) => ({ name, qty: 100, unit: "g" as const, grams: 100, query: name })),
    tags: [],
    cuisine,
    cookMinutes: 25,
    mealTypes,
    sourceLines: [],
    partial: false,
  });
}

// ---------------------------------------------------------------------------------------------
describe("over-blocking: ordinary safe foods stay allowed with the long lists", () => {
  // All of these were allowed at ca2c391 and are still allowed: guards against regressions.
  it.each([
    ["chickpeas", "vegetarian"], ["kidney beans", "vegan"], ["goat cheese", "vegetarian"], ["goat milk", "red meat"],
    ["chicken eggs", "vegetarian"], ["pigeon peas", "vegetarian"], ["lamb's lettuce", "vegan"], ["hen of the woods", "vegan"],
    ["beefsteak tomatoes", "vegetarian"], ["minced garlic", "vegetarian"], ["soy mince", "vegan"], ["hamburger buns", "vegetarian"],
    ["oyster mushrooms", "shellfish"], ["crab apple", "shellfish"], ["sea salt", "fish"], ["nori", "fish"], ["swiss chard", "fish"],
    ["coconut milk", "milk"], ["oat milk", "milk"], ["peanut butter", "milk"], ["butternut squash", "milk"], ["butter beans", "vegan"],
    ["cream of tartar", "milk"], ["romano beans", "milk"], ["leche de coco", "milk"], ["caramelized onions", "milk"],
    ["eggplant", "egg"], ["aubergine", "egg"], ["rice noodles", "egg"],
    ["nutmeg", "tree nut"], ["water chestnuts", "peanut"], ["nutritional yeast", "tree nut"], ["coconut macaroons", "tree nut"],
    ["rice noodles", "wheat"], ["rice vermicelli", "gluten-free"], ["buckwheat", "wheat"], ["corn tortillas", "wheat"],
    ["lettuce wraps", "gluten-free"], ["rice paper wraps", "wheat"], ["toasted sesame oil", "wheat"], ["rice porridge", "gluten-free"],
    ["congee", "gluten-free"], ["sunflower lecithin", "soy"], ["chickpeas", "soy"],
    ["sunflower seeds", "sesame"], ["tilapia", "sesame"], ["porcini mushrooms", "pork"], ["pigeon peas", "pork"],
    ["chicken meatballs", "pork"], ["turkey meatballs", "pork"], ["chicken mince", "beef"], ["madeira cake", "alcohol"],
    ["red wine vinegar", "alcohol"], ["ginger ale", "alcohol"], ["root beer", "alcohol"], ["tuna steak", "pescatarian"],
    ["chicken of the woods", "pescatarian"], ["honeydew melon", "vegan"], ["honeycrisp apples", "vegan"],
  ])("%s stays allowed for %s", (food, rule) => {
    expect(blocked(food, rule)).toBe(false);
  });

  // Allowed at ca2c391, blocked at f352766. Each names a food that plainly isn't the blocked one:
  // the other meat or the non-wheat grain is in the name, or it is a vegetable.
  it.each([
    ["beef meatballs", "pork"], // while chicken, turkey and lamb meatballs are allowed
    ["beef frankfurters", "pork"],
    ["chicken frankfurters", "pork"],
    ["turkey deli meat", "pork"],
    ["turkey cold cuts", "pork"],
    ["pork bulgogi", "beef"],
    ["chicken bulgogi", "beef"],
    ["chicken birria", "beef"],
    ["pork barbacoa", "beef"],
    ["pork frankfurters", "beef"],
    ["chicken merguez", "red meat"],
    ["chicken frankfurters", "red meat"],
    ["vermicelli rice noodles", "wheat"], // while "rice vermicelli" is allowed
    ["vermicelli rice noodles", "gluten-free"],
    ["corn tortilla wrap", "gluten-free"],
    ["cornmeal porridge", "gluten-free"], // while "corn porridge" is allowed
    ["cauliflower wings", "vegetarian"],
    ["vegetable mince", "vegetarian"], // while soy, lentil and quorn mince are allowed
    ["moringa drumsticks", "vegetarian"], // the Indian vegetable; "drumstick pod" is allowed
    ["crema de coco", "milk"], // while "leche de coco" is allowed
  ])("NEW over-block: %s must stay allowed for %s", (food, rule) => {
    expect(blocked(food, rule)).toBe(false);
  });

  // Phase 11: a library-covered week makes exactly 1 pick call that writes no new meals.
  it("end to end: a pork-free person and 8 'beef meatballs' cards: the plan shows the cards, 1 pick call", async () => {
    await addPerson("Ana");
    await addRules((await listPeople())[0].id, "pork-free", "diet");
    for (let i = 0; i < 8; i++) await card(`Beef meatballs ${i}`, ["beef meatballs", "spaghetti", "tomatoes"], ["Italian", "Greek"][i % 2]);
    // Phase 10: a week has breakfasts too. With no My breakfasts the rotation tops up to 3 options
    // from library cards tagged breakfast, so 3 such cards cover the mornings without the AI.
    await card("Oats and banana", ["rolled oats", "banana"], null, ["breakfast"]);
    await card("Eggs on toast", ["eggs", "bread"], null, ["breakfast"]);
    await card("Yogurt and berries", ["yogurt", "blueberries"], null, ["breakfast"]);
    resetCallCounters();
    const state = await generatePlan(WEEK);
    const fromCards = meals(state).filter((meal) => /Beef meatballs/.test(JSON.stringify(meal)));
    expect({ ai: callCounters.ai.count(), dinnersFromCards: fromCards.length > 0 }).toEqual({ ai: 1, dinnersFromCards: true });
    expect(meals(state).some((meal) => meal.source === "ai")).toBe(false);
  });

  // Phase 11: "0 AI calls" is now "exactly 1 call that writes no new meals".
  it("Done when (≥7 library dinners, 1 AI call writing nothing) still holds for a household with vegan, gluten-free, pork-free and nut rules", async () => {
    for (const name of ["Ana", "Bo", "Cy"]) await addPerson(name);
    const [ana, bo, cy] = await listPeople();
    await addRules(ana.id, "vegan", "diet");
    await addRules(bo.id, "gluten-free, pork-free", "diet");
    await addRules(cy.id, "peanut, tree nut, sesame", "allergy");
    const DISHES: [string, string[], string][] = [
      ["Chickpea curry", ["chickpeas", "coconut milk", "rice", "spinach"], "Indian"],
      ["Black bean tacos", ["black beans", "corn tortillas", "avocado", "lime"], "Mexican"],
      ["Tofu rice bowl", ["firm tofu", "rice", "broccoli", "tamari"], "Japanese"],
      ["Lentil stew", ["lentils", "carrots", "potatoes", "onions"], "French"],
      ["Rice noodle salad", ["rice noodles", "cucumber", "carrots", "mint"], "Vietnamese"],
      ["Stuffed peppers", ["bell peppers", "quinoa", "tomatoes", "kidney beans"], "American"],
      ["Mushroom risotto", ["arborio rice", "mushrooms", "vegetable broth", "olive oil"], "Italian"],
      ["Sweet potato chili", ["sweet potatoes", "pinto beans", "tomatoes", "cumin"], "Tex-Mex"],
    ];
    for (const [title, items, cuisine] of DISHES) await card(title, items, cuisine);
    // Phase 10: 3 breakfast cards (the rotation's top-up target), safe for all three people.
    await card("Rice porridge with banana", ["rice", "banana", "coconut milk"], null, ["breakfast"]);
    await card("Tofu scramble", ["firm tofu", "spinach", "potatoes"], null, ["breakfast"]);
    await card("Black bean breakfast bowl", ["black beans", "avocado", "corn tortillas"], null, ["breakfast"]);
    resetCallCounters();
    const state = await generatePlan(WEEK);
    const dinners = meals(state).filter((meal) => meal.slot === "dinner");
    expect(callCounters.ai.count()).toBe(1);
    expect(meals(state).some((meal) => meal.source === "ai")).toBe(false);
    expect(new Set(dinners.map((meal) => JSON.stringify(meal).match(/"title":"([^"]+)"/)?.[1])).size).toBeGreaterThanOrEqual(7);
  });
});

// ---------------------------------------------------------------------------------------------
describe("saved rules: foods the user removed stay removed", () => {
  /** The vegetarian list as the first version saved it, minus "bacon", which the user took off. */
  const v1 = () => STARTER_TERMS.vegetarian.filter((term) => !termsAddedSince("vegetarian", 1).includes(term));
  const savedV1 = (terms: string[]): HardRule => ({ key: "vegetarian", label: "Vegetarian", kind: "diet", terms, aiTerms: [], suggested: "mock" });

  async function personWith(rule: HardRule) {
    await addPerson("Ana");
    await (await getDb()).update(people).set({ hardRules: [rule] });
    return (await listPeople())[0].id;
  }
  const rule = async () => (await listPeople())[0].hardRules[0];
  const stored = async () => (await (await getDb()).select().from(people))[0].hardRules[0];

  it("a first-version food the user removed stays off after the upgrade; the new foods arrive", async () => {
    expect(v1()).toContain("bacon");
    await personWith(savedV1(v1().filter((term) => term !== "bacon")));
    const upgraded = await rule();
    expect(upgraded.terms).not.toContain("bacon");
    expect(upgraded.terms).toEqual(expect.arrayContaining(["goat", "merguez", "lardon"]));
    expect(findViolations(["smoked bacon"], [upgraded])).toEqual([]);
  });

  it("a new food removed after the upgrade stays off across reads, other edits and AI suggestions", async () => {
    const id = await personWith(savedV1(v1()));
    await editRuleTerms(id, "vegetarian", { remove: ["goat"] });
    expect((await stored()).listVersion).toBe(2);
    expect((await stored()).terms).not.toContain("goat");
    // Other edits and an AI suggestion round go through the same read-modify-write.
    await editRuleTerms(id, "vegetarian", { add: ["my own food"] });
    await addRules(id, "sesame", "allergy");
    await expandPendingRules();
    for (let read = 0; read < 3; read++) expect((await rule()).terms).not.toContain("goat");
    expect((await stored()).terms).not.toContain("goat");
    expect((await rule()).terms).toContain("my own food");
  });

  it("the planner respects the removal: 8 goat cards are planned for a vegetarian who took goat off", async () => {
    const id = await personWith(savedV1(v1()));
    await editRuleTerms(id, "vegetarian", { remove: ["goat"] });
    for (let i = 0; i < 8; i++) await card(`Goat stew ${i}`, ["goat", "potatoes"]);
    const state = await generatePlan(WEEK);
    expect(JSON.stringify(state.days)).toMatch(/Goat stew/);
  });

  it("removing a food also lets its other spellings through; 'Restore' brings both back", async () => {
    await addPerson("Ana");
    const id = (await listPeople())[0].id;
    await addRules(id, "sesame", "allergy");
    expect(findViolations(["houmous"], (await listPeople())[0].hardRules)).not.toEqual([]);
    await editRuleTerms(id, "sesame", { remove: ["hummus"] });
    expect(findViolations(["houmous"], (await listPeople())[0].hardRules)).toEqual([]);
    expect(findViolations(["tahini"], (await listPeople())[0].hardRules)).not.toEqual([]);
    await editRuleTerms(id, "sesame", { restore: true });
    expect(findViolations(["houmous"], (await listPeople())[0].hardRules)).not.toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------
describe("phase 1 rules with the long lists", () => {
  it("every built-in pick fits under the per-rule limit with room for 80 AI terms, and sesame still lists tahini", () => {
    for (const pick of [...ALLERGEN_PICKS, ...DIET_PICKS]) {
      const terms = newRule(pick).terms;
      expect(terms.length, pick.key).toBeGreaterThan(0);
      expect(terms.length + 80, pick.key).toBeLessThan(LIMITS.termsPerRule);
      expect(terms, pick.key).toEqual(starterTerms(pick.key).length ? expect.arrayContaining(starterTerms(pick.key)) : terms);
    }
    expect(newRule(parseRuleInput("sesame")[0]).terms).toContain("tahini");
  });

  it("3 people with 6 long-list rules: 1 AI call, AI terms merged in full; a 4th person with cached rules: 0 calls", async () => {
    for (const name of ["Ana", "Bo", "Cy"]) await addPerson(name);
    const [ana, bo, cy] = await listPeople();
    await addRules(ana.id, "vegan, sesame", "diet");
    await addRules(bo.id, "gluten-free, milk", "diet");
    await addRules(cy.id, "vegetarian, pork-free", "diet");
    mockAi.setResponse("rule-terms", (prompt: AiPrompt) => ({
      rules: (JSON.parse(prompt.input) as { labels: string[] }).labels.map((label) => ({
        label,
        terms: Array.from({ length: 80 }, (_, index) => `${label} extra food ${index}`),
      })),
    }));
    resetCallCounters();
    await expandPendingRules();
    expect(callCounters.ai.count()).toBe(1);
    const vegan = (await listPeople())[0].hardRules.find((rule) => rule.key === "vegan")!;
    expect(vegan.terms).toContain("vegan extra food 79");
    expect(vegan.terms.length).toBe(starterTerms("vegan").length + 80);

    await addPerson("Di");
    const di = (await listPeople()).find((person) => person.name === "Di")!;
    await addRules(di.id, "vegan, gluten-free, pork-free", "diet");
    resetCallCounters();
    await expandPendingRules();
    expect(callCounters.ai.count()).toBe(0);
    const diVegan = (await listPeople()).find((person) => person.name === "Di")!.hardRules.find((rule) => rule.key === "vegan")!;
    expect(diVegan.terms).toContain("vegan extra food 79");
  });

  it("deleting a person still removes their long-list rules from planning", async () => {
    for (const name of ["Ana", "Bo"]) await addPerson(name);
    const [, bo] = await listPeople();
    await addRules(bo.id, "vegetarian", "diet");
    const { removePerson } = await import("@/lib/household/store");
    await removePerson(bo.id);
    for (let i = 0; i < 8; i++) await card(`Merguez bake ${i}`, ["merguez", "potatoes"]);
    const state = await generatePlan(WEEK);
    expect(JSON.stringify(state.days)).toMatch(/Merguez bake/);
    expect((await (await getDb()).select().from(people).where(eq(people.id, bo.id))).length).toBe(0);
  });
});
