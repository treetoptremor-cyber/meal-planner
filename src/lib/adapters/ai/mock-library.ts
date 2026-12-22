// The mock's "library-extract" answer: reads simple ingredient lines and writes a plain
// summary. The weights are round example numbers.
import { sortByKeywords } from "@/lib/library/keywords";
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
  category?: string[];
  keywords?: string[];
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

const FRACTIONS: Record<string, number> = { "¼": 0.25, "½": 0.5, "¾": 0.75, "⅓": 0.333, "⅔": 0.667, "⅛": 0.125 };
/** Words that describe a food without naming it, as a model would know to skip. */
const DESCRIBING = new Set(["skinless", "boneless"]);

/** The food in what follows the amount: "skinless, boneless chicken thighs" is chicken thighs. */
function foodIn(text: string): string {
  const parts = text.split(/[,(]/).map((part) => part.trim()).filter(Boolean);
  const part = parts.find((candidate) => !candidate.split(/\s+/).every((word) => DESCRIBING.has(word))) ?? parts[0] ?? "";
  return part
    .split(/\s+/)
    .filter((word) => !DESCRIBING.has(word))
    .join(" ")
    .replace(/^thai or sweet /, "");
}

function ingredient(line: string) {
  const decimal = line.replace(/(\d+)?\s*([¼½¾⅓⅔⅛])/g, (_, whole, part) => `${Number(whole ?? 0) + FRACTIONS[part]}`);
  const match = /^\W*(\d+\/\d+|\d+(?:\.\d+)?(?:\s+\d+\/\d+)?)?\s*(.*)$/.exec(decimal)!;
  const qty = match[1] ? numberOf(match[1]) : null;
  // "1 large bunch kale": the size belongs to the bunch.
  let rest = match[2].trim().toLowerCase().replace(/^(?:large|small|medium)\s+(?=(?:bunch|head|can|jar)\b)/, "");
  const first = rest.split(/\s+/)[0].replace(/\.$/, "");
  const unit = qty === null ? null : (UNIT_WORDS.get(first) ?? "item");
  if (qty !== null && UNIT_WORDS.has(first)) rest = rest.slice(first.length).replace(/^\.?\s*(of\s+)?/, "");
  rest = foodIn(rest);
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
    links: links.map(({ index, kind, title, ingredientLines: lines, text, cuisine, category, keywords }) => {
      const found = lines ?? ingredientLines(text ?? "");
      const ingredients = found.map((text, position) => ({ ...ingredient(text), line: position })).filter((item) => item.name);
      const names = ingredients.slice(0, 3).map((item) => item.name);
      const words = [...(keywords ?? []), ...(category ?? [])];
      const sorted = sortByKeywords(words);
      // Agrees with the keywords. With recipe data that says nothing at all, it can't tell either.
      const extra = sorted.course !== null && sorted.course !== "main";
      const meals = sorted.mealTypes.length || extra || (kind === "recipe-data" && !words.length) ? sorted.mealTypes : ["dinner"];
      return {
        index,
        is_recipe: kind.startsWith("video") || ingredients.length > 0,
        title,
        summary: names.length ? `A dish built around ${listed(names)}.` : "A recipe idea saved from a video.",
        ...(names.length && { method: `Get the ${listed(names)} ready, then put the dish together and serve.` }),
        servings: 4,
        ingredients,
        complete_list: ingredients.length > 0,
        cuisine: cuisine?.[0] ?? null,
        meal_types: meals,
        course: sorted.course,
        keeps_well: null,
        packs_well: null,
        tags: [],
        cook_minutes: null,
      };
    }),
  };
}
