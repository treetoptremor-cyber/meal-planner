// The mock's "breakfast-parse" answer: breakfasts typed one to a line (or split by ";"), with each
// part joined by "with", "and", "+" or a comma becoming an ingredient. The weights are round examples.
import type { AiPrompt } from "./types";

type Known = { name: string; grams: number; query: string };

/** Our own round numbers for foods people often type. */
const KNOWN: Record<string, Known> = {
  oatmeal: { name: "rolled oats", grams: 50, query: "oats raw" },
  oats: { name: "rolled oats", grams: 50, query: "oats raw" },
  egg: { name: "egg", grams: 100, query: "egg whole raw" },
  eggs: { name: "egg", grams: 100, query: "egg whole raw" },
  toast: { name: "whole wheat bread", grams: 60, query: "bread whole wheat" },
  banana: { name: "banana", grams: 100, query: "banana raw" },
  yogurt: { name: "greek yogurt", grams: 170, query: "yogurt greek plain" },
  berries: { name: "blueberries", grams: 80, query: "blueberries raw" },
  avocado: { name: "avocado", grams: 70, query: "avocados raw" },
  "peanut butter": { name: "peanut butter", grams: 20, query: "peanut butter smooth" },
  honey: { name: "honey", grams: 10, query: "honey" },
  milk: { name: "whole milk", grams: 120, query: "milk whole" },
};

const title = (text: string) => text.trim().replace(/^./, (letter) => letter.toUpperCase()).slice(0, 80);

function entryOf(line: string) {
  const parts = line
    .split(/\s*(?:[,+&]|\bwith\b|\band\b)\s*/i)
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean);
  const ingredients = parts.slice(0, 8).map((part) => {
    const food = Object.hasOwn(KNOWN, part) ? KNOWN[part] : null;
    return {
      name: (food?.name ?? part).slice(0, 40),
      qty: food?.grams ?? 100,
      unit: "g" as const,
      grams: food?.grams ?? 100,
      query: food?.query ?? part,
    };
  });
  return { title: title(line), cuisine: null, ingredients };
}

export function mockBreakfastParse(prompt: AiPrompt) {
  const { typed } = JSON.parse(prompt.input) as { typed: string };
  const lines = typed
    .split(/\s*(?:;|\n|\band also\b)\s*/i)
    .map((line) => line.trim())
    .filter((line) => /\p{L}/u.test(line));
  return { breakfasts: lines.slice(0, 10).map(entryOf) };
}
