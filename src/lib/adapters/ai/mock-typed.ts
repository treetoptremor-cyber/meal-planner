// The mock's "typed-dishes" answer. A dish is split like a typed breakfast ("with", "and", commas),
// and every part becomes an ingredient with a round example weight. It is for two servings.
import { withoutLeftOut } from "@/lib/plan/left-out";
import type { AiPrompt } from "./types";

const title = (text: string) => text.trim().replace(/^./, (letter) => letter.toUpperCase()).slice(0, 100);

function cardOf({ index, typed: words }: { index: number; typed: string }) {
  const typed = withoutLeftOut(words);
  const parts = typed
    .split(/\s*(?:[,:+&]|\bwith\b|\band\b)\s*/i)
    .map((part) => part.trim().toLowerCase())
    .filter((part) => /\p{L}/u.test(part));
  return {
    index,
    // Lets a test type something that isn't food.
    is_food: !/^(?:asdf|not food)\b/i.test(typed),
    title: title(typed.split(/[:,]/)[0]),
    summary: "A made-up example of the dish you typed.",
    method: "Cook everything together until done, then serve warm.",
    servings: 2,
    ingredients: parts.slice(0, 12).map((part) => ({ name: part.slice(0, 60), qty: 200, unit: "g", grams: 200, query: part })),
    cuisine: null,
    cook_minutes: 30,
    meal_types: ["dinner"],
    course: "main",
    // Lets a test type something that is no good the next day.
    keeps_well: !/\bsushi\b/i.test(typed),
    packs_well: true,
    tags: ["example"],
  };
}

export function mockTypedDishes(prompt: AiPrompt) {
  const { dishes } = JSON.parse(prompt.input) as { dishes: { index: number; typed: string }[] };
  return { dishes: dishes.map(cardOf) };
}
