// The mock's "library-extract" answer: reads simple ingredient lines and writes a plain
// summary. The weights are round example numbers.
import { gramsFor, isWeightUnit } from "@/lib/pantry/amounts";
import { UNITS, type Unit } from "@/lib/pantry/types";
import { GRAMS_PER_UNIT } from "./mock-ingredients";
import type { AiPrompt } from "./types";

interface MockLink {
  index: number;
  kind: string;
  title: string;
  ingredientLines?: string[];
  text?: string;
  cuisine?: string[];
}

const UNIT_WORDS = new Map<string, Unit>([
  ...UNITS.map((unit): [string, Unit] => [unit, unit]),
  ...Object.entries({
    cans: "can",
    cloves: "clove",
    cups: "cup",
    heads: "head",
    bunches: "bunch",
    slices: "slice",
    jars: "jar",
    lbs: "lb",
    pounds: "lb",
    pound: "lb",
    ounces: "oz",
    grams: "g",
    tablespoons: "tbsp",
    tablespoon: "tbsp",
    teaspoons: "tsp",
    teaspoon: "tsp",
    packages: "package",
  } satisfies Record<string, Unit>),
]);

const numberOf = (text: string) =>
  text.split(/\s+/).reduce((sum, part) => {
    const [top, bottom] = part.split("/").map(Number);
    return sum + (bottom ? top / bottom : top);
  }, 0);

function ingredient(line: string) {
  const match = /^\W*(\d+\/\d+|\d+(?:\.\d+)?(?:\s+\d+\/\d+)?)?\s*(.*)$/.exec(line)!;
  let rest = match[2].split(/[,(]/)[0].trim().toLowerCase();
  const qty = match[1] ? numberOf(match[1]) : null;
  const first = rest.split(/\s+/)[0];
  const unit = qty === null ? null : (UNIT_WORDS.get(first) ?? "item");
  if (qty !== null && UNIT_WORDS.has(first)) rest = rest.slice(first.length).replace(/^\s*(of\s+)?/, "");
  const each = GRAMS_PER_UNIT[unit ?? "item"];
  const grams = qty === null ? null : isWeightUnit(unit) ? gramsFor({ qty, unit }) : each ? qty * each : null;
  return { name: rest, qty, unit, grams, query: rest };
}

/** The lines under an "Ingredients" heading, until the next heading or prose. */
function ingredientLines(text: string): string[] {
  const lines = text.split("\n").map((line) => line.trim()).filter(Boolean);
  const start = lines.findIndex((line) => /^ingredients\b/i.test(line));
  if (start < 0) return [];
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => /^(notes?|nutrition|equipment)\b/i.test(line) || /[.!?:]$/.test(line));
  return end < 0 ? rest : rest.slice(0, end);
}

function listed(names: string[]): string {
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : (names[0] ?? "");
}

export function mockLibraryExtract(prompt: AiPrompt) {
  const { links } = JSON.parse(prompt.input) as { links: MockLink[] };
  return {
    links: links.map(({ index, kind, title, ingredientLines: lines, text, cuisine }) => {
      const found = lines ?? ingredientLines(text ?? "");
      const ingredients = found.map(ingredient).filter((item) => item.name);
      const names = ingredients.slice(0, 3).map((item) => item.name);
      return {
        index,
        is_recipe: kind.startsWith("video") || ingredients.length > 0,
        title,
        summary: names.length ? `A dish built around ${listed(names)}.` : "A recipe idea saved from a video.",
        servings: 4,
        ingredients,
        complete_list: ingredients.length > 0,
        cuisine: cuisine?.[0] ?? null,
        meal_types: ["dinner"],
        tags: [],
        cook_minutes: null,
      };
    }),
  };
}
