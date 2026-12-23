// The mock's "plan-meals" answer. Where the question lists saved recipes it picks the
// top-scored ones, as ranked in each slot's "suggested". Where a meal has to be written it
// gives simple example meals written for this app, which respect the rules in the prompt and
// use the foods it asks for first.
import { findViolations } from "@/lib/household/match";
import type { HardRule } from "@/lib/household/types";
import type { AiPrompt } from "./types";

type Line = [name: string, grams: number, query: string];

const LINES = {
  rice: ["rice", 80, "rice white raw"],
  pasta: ["pasta", 90, "pasta dry"],
  potato: ["potatoes", 200, "potatoes raw"],
  tomato: ["tomatoes", 120, "tomatoes raw"],
  onion: ["onions", 60, "onions raw"],
  garlic: ["garlic", 5, "garlic raw"],
  carrot: ["carrots", 60, "carrots raw"],
  spinach: ["spinach", 60, "spinach raw"],
  pepper: ["bell pepper", 80, "peppers bell red raw"],
  oil: ["olive oil", 10, "olive oil"],
  blackBeans: ["black beans", 130, "beans black canned"],
  chickpeas: ["chickpeas", 130, "chickpeas canned"],
  lentils: ["lentils", 80, "lentils dry"],
  egg: ["eggs", 100, "egg whole raw"],
  chicken: ["chicken thighs", 160, "chicken thigh meat raw"],
  turkey: ["ground turkey", 150, "turkey ground raw"],
  beef: ["ground beef", 140, "beef ground raw"],
  salmon: ["salmon", 150, "salmon raw"],
  oats: ["rolled oats", 50, "oats raw"],
  banana: ["banana", 100, "banana raw"],
  bread: ["whole wheat bread", 60, "bread whole wheat"],
  yogurt: ["greek yogurt", 170, "yogurt greek plain"],
  berries: ["blueberries", 80, "blueberries raw"],
  avocado: ["avocado", 70, "avocados raw"],
  peanutButter: ["peanut butter", 20, "peanut butter smooth"],
  tofu: ["tofu", 120, "tofu raw firm"],
  apple: ["apple", 150, "apples raw with skin"],
  honey: ["honey", 10, "honey"],
} satisfies Record<string, Line>;

type Template = [title: string, cuisine: string, minutes: number, ...lines: (keyof typeof LINES)[]];

const TEMPLATES: Template[] = [
  ["Black bean rice bowl", "Mexican", 25, "blackBeans", "rice", "tomato", "onion", "oil"],
  ["Chicken and potato tray", "American", 40, "chicken", "potato", "carrot", "oil"],
  ["Chickpea tomato stew", "Mediterranean", 30, "chickpeas", "tomato", "onion", "garlic", "oil"],
  ["Salmon with rice and greens", "Japanese", 25, "salmon", "rice", "spinach"],
  ["Lentil spinach curry", "Indian", 30, "lentils", "spinach", "tomato", "onion", "oil"],
  ["Turkey tomato pasta", "Italian", 30, "turkey", "pasta", "tomato", "garlic", "oil"],
  ["Egg vegetable fried rice", "Chinese", 25, "egg", "rice", "pepper", "carrot", "oil"],
  ["Beef and pepper rice", "Korean", 25, "beef", "rice", "pepper", "onion", "oil"],
  ["Potato and spinach eggs", "French", 25, "egg", "potato", "spinach", "oil"],
  ["Tomato garlic pasta", "Italian", 20, "pasta", "tomato", "garlic", "oil"],
  ["Chickpea pepper salad", "Greek", 15, "chickpeas", "pepper", "tomato", "oil"],
  ["Smoky black bean potatoes", "American", 35, "blackBeans", "potato", "onion", "oil"],
  ["Lemony lentil and carrot soup", "Middle Eastern", 35, "lentils", "carrot", "onion", "garlic", "oil"],
  ["Garlic chickpea stir rice", "Thai", 25, "chickpeas", "pepper", "rice", "garlic", "oil"],
  ["Chicken rice soup", "Vietnamese", 40, "chicken", "rice", "carrot", "onion"],
  ["Vegetable rice pilaf", "Middle Eastern", 30, "rice", "carrot", "onion", "pepper", "oil"],
  ["Roasted vegetable potatoes", "Mediterranean", 40, "potato", "pepper", "carrot", "onion", "oil"],
  ["Spinach tomato rice", "Greek", 25, "rice", "spinach", "tomato", "onion", "oil"],
];

/** Quick breakfasts: the mock's own examples, in the order they are offered. */
const BREAKFASTS: Template[] = [
  ["Oatmeal with banana", "American", 10, "oats", "banana"],
  ["Scrambled eggs on toast", "American", 10, "egg", "bread", "oil"],
  ["Yogurt with berries and honey", "American", 5, "yogurt", "berries", "honey"],
  ["Avocado toast", "American", 5, "bread", "avocado", "oil"],
  ["Peanut butter banana toast", "American", 5, "bread", "peanutButter", "banana"],
  ["Tofu scramble with spinach", "American", 15, "tofu", "spinach", "oil"],
  ["Apple and oat bowl", "American", 5, "oats", "apple", "honey"],
];

interface Slot {
  index: number;
  day: string;
  meal: "breakfast" | "lunch" | "dinner";
  rules: string[];
  rejected: string[];
  write?: boolean;
  lunch?: "leftovers" | "own";
  suggested?: (number | null)[];
}

interface Request {
  use_first: string[];
  preps?: { name: string; slots: number[]; needed: boolean }[];
  planned: { title: string }[];
  avoid: string[];
  lunch_cards?: { id: number; tags: string[] }[];
  slots: Slot[];
}

interface Answer {
  index: number;
  pick: number | null;
  alternates: number[] | null;
  lunch_picks: { card: number | null; packs: boolean }[] | null;
  options: Option[] | null;
}

const line = ([name, grams, query]: Line) => ({ name, qty: grams, unit: "g", grams, query });

function option([title, cuisine, minutes, ...keys]: Template) {
  const ingredients = keys.map((key) => line(LINES[key]));
  const foods = ingredients.slice(0, 3).map((item) => item.name);
  return {
    title,
    summary: `A simple ${cuisine} dish of ${foods.slice(0, -1).join(", ")} and ${foods.at(-1)}.`,
    method: `Cook the ${foods[0]}, then bring it together with the ${foods.slice(1).join(" and ") || "rest"} and serve.`,
    cuisine,
    cook_minutes: minutes,
    ingredients,
  };
}

type Option = ReturnType<typeof option>;

export function mockPlanMeals(prompt: AiPrompt) {
  const request = JSON.parse(prompt.input) as Request;
  const { household_rules } = JSON.parse(prompt.context ?? "{}") as {
    household_rules: (Omit<HardRule, "terms"> & { forbidden: string[] })[];
  };
  const rulesFor = (keys: string[]): HardRule[] =>
    household_rules.filter((rule) => keys.includes(rule.key)).map((rule) => ({ ...rule, terms: rule.forbidden }));
  const allowed = (candidate: Option, rules: HardRule[]) =>
    !findViolations([candidate.title, candidate.summary, ...candidate.ingredients.map((item) => item.name)], rules).length;

  const taken = new Set([...request.planned.map((meal) => meal.title), ...request.avoid]);
  let next = 0;
  let nextBreakfast = 0;
  const written = (slot: Slot): Option[] => {
    const rules = rulesFor(slot.rules);
    const breakfast = slot.meal === "breakfast";
    const safe = (breakfast ? BREAKFASTS : TEMPLATES).map(option).filter((candidate) => allowed(candidate, rules));
    // Fresh titles first, going round the list so neighboring days differ. Each breakfast slot
    // is one option of the rotation, so those go round too.
    const start = (breakfast ? nextBreakfast : next) % (safe.length || 1);
    const rotated = [...safe.slice(start), ...safe.slice(0, start)];
    const fresh = rotated.filter((candidate) => !taken.has(candidate.title) && !slot.rejected.includes(candidate.title));
    const options = [...fresh, ...rotated.filter((candidate) => !fresh.includes(candidate))].slice(0, 3);
    if (breakfast) nextBreakfast += 3;
    else next += 3;
    if (options[0]) taken.add(options[0].title);
    return options;
  };

  const packs = new Set(
    (request.lunch_cards ?? []).filter((card) => card.tags.includes("packs well")).map((card) => card.id),
  );
  const picked = new Set<number>();
  const slots = request.slots.map((slot): Answer => {
    const answer: Answer = { index: slot.index, pick: null, alternates: null, lunch_picks: null, options: null };
    const suggested = slot.suggested ?? [];
    if (slot.meal === "lunch") {
      answer.lunch_picks = suggested
        .slice(0, 3)
        .map((card) => ({ card, packs: card === null || packs.has(card) }));
      if (slot.lunch === "leftovers" || (suggested.length && !slot.write)) return answer;
    }
    if (slot.meal === "dinner" && suggested.length && !slot.write) {
      const ids = suggested.filter((id): id is number => id !== null);
      const pick = ids.find((id) => !picked.has(id)) ?? ids[0];
      picked.add(pick);
      answer.pick = pick;
      answer.alternates = ids.filter((id) => id !== pick && !picked.has(id)).slice(0, 3);
      return answer;
    }
    answer.options = written(slot);
    return answer;
  });

  const added = new Map<number, number>();
  /** Adds the food to the first option of one of these slots, from `start` round. Returns the tries taken, or 0. */
  const addTo = (food: string, candidates: Slot[], start: number): number => {
    for (let tries = 0; tries < candidates.length; tries++) {
      const slot = candidates[(start + tries) % candidates.length];
      const answer = slots.find((entry) => entry.index === slot.index)!;
      const main = answer.options?.[0];
      if (!answer.options || !main || findViolations([food], rulesFor(slot.rules)).length) continue;
      answer.options[0] = {
        ...main,
        title: `${main.title} with ${food}`.slice(0, 120),
        ingredients: [...main.ingredients, line([food, 100, food])],
      };
      added.set(slot.index, (added.get(slot.index) ?? 0) + 1);
      return tries + 1;
    }
    return 0;
  };

  // Each prep still wanting a meal goes into one of the slots it is allowed in, the emptiest
  // first. Where none of those has a meal being written, one is written for it.
  const used = new Set<string>();
  for (const prep of request.preps ?? []) {
    if (!prep.needed) continue;
    const allowedSlots = request.slots
      .filter((slot) => prep.slots.includes(slot.index))
      .sort((a, b) => (added.get(a.index) ?? 0) - (added.get(b.index) ?? 0));
    if (!allowedSlots.some((slot) => slots[slot.index]?.options?.length)) {
      const room = [...allowedSlots].sort((a, b) => Number(a.meal === "dinner") - Number(b.meal === "dinner"))[0];
      if (room) slots.find((entry) => entry.index === room.index)!.options = written(room);
    }
    if (addTo(prep.name, allowedSlots, 0)) used.add(prep.name);
  }

  // Put each food to use first on an early day, dinners before lunches.
  const early = request.slots
    .filter((slot) => slot.meal !== "breakfast" && ["Monday", "Tuesday", "Wednesday"].includes(slot.day))
    .sort((a, b) => Number(a.meal === "lunch") - Number(b.meal === "lunch"));
  let turn = 0;
  for (const food of request.use_first) {
    // A prep goes only where it is allowed, which is done above.
    if (used.has(food) || request.preps?.some((prep) => prep.name === food)) continue;
    turn += addTo(food, early, turn);
  }
  return { slots };
}
