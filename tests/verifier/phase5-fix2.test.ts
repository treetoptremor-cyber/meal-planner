// Verifier (phase 5, fix round 2): the new look-alike clearing ("beef meatballs" for pork-free)
// and the "&" / long-dash changes in match.ts. Checks both directions: the cleared foods stay
// allowed, and the clearing never lets a forbidden food through that was blocked before
// (every "was blocked" case below was blocked at f352766 and is checked here against HEAD).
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
import { findViolations } from "@/lib/household/match";
import { newRule, parseRuleInput } from "@/lib/household/rules";
import { addPerson, addRules, listPeople } from "@/lib/household/store";
import { generatePlan } from "@/lib/plan/store";
import type { PlanState } from "@/lib/plan/types";

const WEEK = "2027-03-01";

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

// ---------------------------------------------------------------------------------------------
describe("round 2 clears: these stay allowed", () => {
  it.each([
    ["beef meatballs", "pork"], ["Swedish beef meatballs", "pork"], ["2 lb lean beef meatballs", "pork"],
    ["Spaghetti with beef meatballs", "pork"], ["chicken frankfurters", "pork"], ["turkey deli meat", "pork"],
    ["chicken bulgogi", "beef"], ["pork barbacoa", "beef"], ["chicken birria", "beef"], ["chicken merguez", "red meat"],
    ["vermicelli rice noodles", "gluten-free"], ["corn tortilla wrap", "wheat"], ["cornmeal porridge", "gluten-free"],
    ["cauliflower wings", "vegetarian"], ["vegetable mince", "vegetarian"], ["moringa drumsticks", "vegan"],
    ["crema de coco", "milk"], ["cow's milk", "beef"], ["cowpeas", "beef"],
  ])("%s for %s", (food, rule) => {
    expect(blocked(food, rule)).toBe(false);
  });
});

describe("round 2 clears: listed foods beside a cleared phrase stay blocked", () => {
  it.each([
    ["meatballs", "pork"], ["pork meatballs", "pork"], ["beef bulgogi", "beef"], ["non-beef meatballs", "pork"],
    ["no beef meatballs", "pork"], ["beef-free meatballs", "pork"], ["beef and pork meatballs", "pork"],
    ["pork & beef meatballs", "pork"], ["beef + pork meatballs", "pork"], ["beefless meatballs", "pork"],
    ["beef-style meatballs", "pork"], ["chicken & meatballs", "pork"], ["chicken + frankfurters", "pork"],
    ["wild boar and beef meatballs", "pork"], ["venison and chicken meatballs", "red meat"],
    ["boar and moringa drumsticks", "vegetarian"], ["chicken and cauliflower wings", "vegetarian"],
  ])("%s for %s", (food, rule) => {
    expect(blocked(food, rule)).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------
// FAIL at 656283f. Each was BLOCKED at f352766: the dish word was the only thing that caught
// an unlisted meat, and the new clearing removes it.
describe("clearing must not let an unnamed forbidden meat through (regression from round 2)", () => {
  it.each([
    ["boar and beef meatballs", "pork"], ["boar-beef meatballs", "pork"], ["boar beef meatballs", "pork"],
    ["piglet and chicken frankfurters", "pork"], ["cow and pork meatballs", "beef"], ["ox and chicken bulgogi", "beef"],
    ["deer and chicken meatballs", "red meat"], ["piglet and cauliflower wings", "vegetarian"],
    ["deer and vegetable mince", "vegetarian"],
  ])("%s for %s", (food, rule) => {
    expect(blocked(food, rule)).toBe(true);
  });
});

// FAIL at 656283f. Each was BLOCKED at f352766: a bare long dash now splits a listed phrase.
describe("a long dash with no spaces must not split a listed food (regression from round 2)", () => {
  it.each([
    ["hot—dog", "pork"], ["head—cheese", "pork"], ["baby—back rib", "pork"], ["bone—broth", "beef"],
    ["demi—glace", "beef"], ["everything—bagel", "sesame"],
  ])("%s for %s", (food, rule) => {
    expect(blocked(food, rule)).toBe(true);
  });
});

// FAIL at 656283f (and before): plain names of the forbidden animal, missing from the lists.
describe("plain names of the animal a rule forbids", () => {
  it.each([
    ...["boar ragu", "piglet roast", "kurobuta chops", "mangalitsa", "siu yuk", "schweinefleisch", "javelina", "peccary"].flatMap(
      (food) => [[food, "pork"], [food, "red meat"], [food, "vegetarian"]],
    ),
    ...["ox stew", "oxen", "cow heel soup", "cattle", "steer", "heifer", "kobe steakhouse cut", "picanha", "bavette", "ossobuco", "osso buco", "rindfleisch", "carne de res"].flatMap(
      (food) => [[food, "beef"], [food, "red meat"], [food, "vegetarian"]],
    ),
    ...["deer stew", "yak", "camel"].flatMap((food) => [[food, "red meat"], [food, "vegetarian"]]),
  ])("%s for %s", (food, rule) => {
    expect(blocked(food, rule)).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------
describe("end to end: the hole reaches the week view", () => {
  const ing = (name: string) => ({ name, qty: 100, unit: "g", grams: 100, query: name });

  it("pork-free eater, mock AI answers 'Boar and beef meatballs' in every option: nothing about boar is shown", async () => {
    await addPerson("Ana");
    await addRules((await listPeople())[0].id, "pork-free", "diet");
    mockAi.setResponse("plan-meals", (prompt: AiPrompt) => {
      const { slots } = JSON.parse(prompt.input) as { slots: { index: number; day: string; meal: string }[]; rejected?: string[] };
      return {
        slots: slots.map(({ index, day, meal }) => ({
          index,
          options: [0, 1, 2].map((n) => ({
            title: `Boar and beef meatballs ${day} ${meal} ${prompt.input.includes("\"rejected\":[\"") ? "b" : "a"}${n}`,
            summary: "A dish.",
            cuisine: null,
            cook_minutes: 20,
            ingredients: [ing("boar and beef meatballs"), ing("spaghetti")],
          })),
        })),
      };
    });
    const state = await generatePlan(WEEK);
    expect(callCounters.ai.count()).toBeLessThanOrEqual(2);
    expect(JSON.stringify(meals(state))).not.toMatch(/boar/i);
  });

  it("pork-free eater, 8 library cards 'Boar and beef meatballs': none is planned", async () => {
    await addPerson("Ana");
    await addRules((await listPeople())[0].id, "pork-free", "diet");
    const db = await getDb();
    for (let i = 0; i < 8; i++) {
      await db.insert(libraryCards).values({
        title: `Boar and beef meatballs ${i}`,
        summary: "",
        sourceUrl: `https://verifier.example.com/fix2-${i}`,
        sourceType: "blog",
        ingredients: [{ ...ing("boar and beef meatballs"), unit: "g" as const }, { ...ing("spaghetti"), unit: "g" as const }],
        tags: [],
        cuisine: null,
        cookMinutes: 25,
        mealTypes: ["dinner"],
        sourceLines: [],
        partial: false,
      });
    }
    const state = await generatePlan(WEEK);
    expect(JSON.stringify(meals(state))).not.toMatch(/boar/i);
  });
});
