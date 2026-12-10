// The mock's "quick-log" answer: a few plain foods it knows, and a round example for the rest.
import type { AiPrompt } from "./types";

type Macros = [kcal: number, protein: number, carbs: number, fat: number, fiber: number];

/** Our own round numbers: grams in one, and rough values per 100 g. */
const KNOWN: Record<string, { name: string; query: string; each: number; per100: Macros }> = {
  egg: { name: "egg", query: "egg whole raw", each: 50, per100: [145, 13, 1, 10, 0] },
  toast: { name: "whole wheat bread", query: "bread whole wheat", each: 30, per100: [250, 12, 43, 4, 6] },
  banana: { name: "banana", query: "banana raw", each: 120, per100: [90, 1, 23, 0.3, 2.5] },
  apple: { name: "apple", query: "apples raw with skin", each: 180, per100: [50, 0.3, 14, 0.2, 2.4] },
  carrot: { name: "carrot", query: "carrots raw", each: 60, per100: [40, 1, 10, 0.2, 3] },
  milk: { name: "whole milk", query: "milk whole", each: 240, per100: [60, 3, 5, 3, 0] },
  yogurt: { name: "greek yogurt", query: "yogurt greek plain", each: 170, per100: [95, 9, 4, 5, 0] },
};

const NUMBERS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4 };

const round = (value: number) => Math.round(value * 10) / 10;

function dishFor(segment: string) {
  const words = segment.toLowerCase().split(/\s+/);
  const stated = NUMBERS[words[0]] ?? Number(words[0]);
  const qty = stated > 0 && stated <= 20 ? stated : 1;
  const rest = (stated > 0 ? words.slice(1) : words).join(" ").replace(/(?<!s)s$/, "");
  const food = Object.hasOwn(KNOWN, rest) ? KNOWN[rest] : null;
  const grams = food ? food.each * qty : 400;
  const [kcal, protein, carbs, fat, fiber] = food
    ? food.per100.map((value) => round((value * grams) / 100))
    : [600, 25, 70, 22, 6];
  return {
    name: segment,
    ingredients: [{ name: food?.name ?? segment.toLowerCase(), grams, query: food?.query ?? segment }],
    estimate: { kcal, protein, carbs, fat, fiber },
  };
}

export function mockQuickLog(prompt: AiPrompt) {
  const { eaten } = JSON.parse(prompt.input) as { eaten: string };
  const segments = eaten
    .split(/\s*(?:[,;+&]|\band\b|\bwith\b)\s*/i)
    .map((segment) => segment.trim().slice(0, 60))
    .filter(Boolean);
  return { dishes: segments.slice(0, 10).map(dishFor) };
}
