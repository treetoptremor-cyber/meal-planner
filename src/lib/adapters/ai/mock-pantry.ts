// The mock's "pantry-parse" answer: a small reader for typed lists, and one fixed shelf
// for photos. The numbers are our own rough examples, not data from any source.
import type { Category, Unit } from "@/lib/pantry/types";
import type { AiPrompt } from "./types";

interface Food {
  category: Category;
  /** Weight of one item, or of one package. */
  grams: number;
  days: number;
}

const food = (category: Category, grams: number, days: number): Food => ({ category, grams, days });

// Matched against the end of the name, longest first, so "ground turkey" beats "turkey".
const FOODS: Record<string, Food> = {
  carrot: food("produce", 61, 21),
  kale: food("produce", 190, 5),
  spinach: food("produce", 200, 5),
  onion: food("produce", 150, 30),
  garlic: food("produce", 50, 60),
  tomato: food("produce", 120, 7),
  potato: food("produce", 170, 30),
  "bell pepper": food("produce", 150, 10),
  broccoli: food("produce", 300, 7),
  zucchini: food("produce", 200, 7),
  lemon: food("produce", 85, 21),
  apple: food("produce", 180, 28),
  banana: food("produce", 120, 5),
  cilantro: food("produce", 60, 6),
  "ground turkey": food("meat_seafood", 450, 2),
  "chicken thigh": food("meat_seafood", 110, 2),
  "chicken breast": food("meat_seafood", 220, 2),
  salmon: food("meat_seafood", 170, 2),
  egg: food("dairy_eggs", 50, 28),
  milk: food("dairy_eggs", 1000, 8),
  yogurt: food("dairy_eggs", 500, 14),
  cheese: food("dairy_eggs", 225, 30),
  butter: food("dairy_eggs", 225, 60),
  bread: food("bakery", 500, 5),
  tortilla: food("bakery", 45, 14),
  rice: food("grains_pasta", 900, 365),
  pasta: food("grains_pasta", 450, 365),
  oat: food("grains_pasta", 500, 365),
  quinoa: food("grains_pasta", 400, 365),
  chickpea: food("canned_jarred", 425, 730),
  "black bean": food("canned_jarred", 425, 730),
  "tomato sauce": food("canned_jarred", 425, 540),
  "frozen pea": food("frozen", 450, 180),
  cumin: food("spices", 50, 730),
  paprika: food("spices", 50, 730),
  "black pepper": food("spices", 60, 730),
  salt: food("spices", 700, 1825),
  oregano: food("spices", 25, 730),
  cinnamon: food("spices", 50, 730),
  "olive oil": food("oils_condiments", 500, 540),
  "soy sauce": food("oils_condiments", 300, 540),
  vinegar: food("oils_condiments", 500, 1095),
  mustard: food("oils_condiments", 220, 365),
};

const UNIT_WORDS: Record<string, Unit> = {
  lb: "lb",
  lbs: "lb",
  pound: "lb",
  pounds: "lb",
  oz: "oz",
  ounce: "oz",
  ounces: "oz",
  g: "g",
  gram: "g",
  grams: "g",
  kg: "kg",
  ml: "ml",
  l: "l",
  liter: "l",
  liters: "l",
  cup: "cup",
  cups: "cup",
  tbsp: "tbsp",
  tsp: "tsp",
  bunch: "bunch",
  bunches: "bunch",
  can: "can",
  cans: "can",
  jar: "jar",
  jars: "jar",
  bag: "bag",
  bags: "bag",
  box: "box",
  boxes: "box",
  bottle: "bottle",
  bottles: "bottle",
  package: "package",
  packages: "package",
  head: "head",
  heads: "head",
  clove: "clove",
  cloves: "clove",
  gallon: "gallon",
};

const COUNT_WORDS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, half: 0.5, dozen: 12 };

function lookUp(name: string): Food | undefined {
  const singular = name.replace(/oes\b/g, "o").replace(/([^s])s\b/g, "$1");
  const key = Object.keys(FOODS)
    .sort((a, b) => b.length - a.length)
    .find((candidate) => singular === candidate || singular.endsWith(` ${candidate}`));
  return key ? FOODS[key] : undefined;
}

function readSegment(segment: string) {
  const words = segment.toLowerCase().replace(/[.!]+$/, "").split(/\s+/).filter(Boolean);
  let qty: number | null = null;
  const amount = /^(\d+(?:\.\d+)?)(?:\/(\d+))?([a-z]*)$/.exec(words[0] ?? "");
  if (amount) {
    qty = Number(amount[1]) / Number(amount[2] ?? 1);
    // "2lb" is an amount followed by a unit.
    words.splice(0, 1, ...(amount[3] ? [amount[3]] : []));
  } else if (words.length > 1 && Object.hasOwn(COUNT_WORDS, words[0])) {
    qty = COUNT_WORDS[words.shift()!];
  }
  let unit: Unit | null = null;
  if (words.length > 1 && Object.hasOwn(UNIT_WORDS, words[0])) unit = UNIT_WORDS[words.shift()!];
  if (words[0] === "of") words.shift();
  const name = words.join(" ");
  if (!/[a-z]/.test(name)) return null;

  const known = lookUp(name);
  const { category, grams, days } = known ?? food("other", 200, 14);
  const staple = category === "spices" || category === "oils_condiments";
  const count = qty && qty > 0 ? qty : 1;
  return {
    name,
    category,
    kind: staple ? "staple" : "tracked",
    qty: staple ? null : count,
    unit: staple ? null : (unit ?? "item"),
    grams: Math.round(grams * (unit && ["lb", "oz", "g", "kg"].includes(unit) ? 1 : count)),
    use_by_days: days,
  };
}

const PHOTO_ITEMS = [
  { name: "eggs", category: "dairy_eggs", kind: "tracked", qty: 6, unit: "item", grams: 300, use_by_days: 21 },
  { name: "baby spinach", category: "produce", kind: "tracked", qty: 1, unit: "bag", grams: 200, use_by_days: 4 },
  { name: "greek yogurt", category: "dairy_eggs", kind: "tracked", qty: 1, unit: "package", grams: 500, use_by_days: 12 },
  { name: "olive oil", category: "oils_condiments", kind: "staple", qty: null, unit: null, grams: 400, use_by_days: 365 },
];

export function mockPantryParse(prompt: AiPrompt) {
  if (prompt.images?.length) return { items: structuredClone(PHOTO_ITEMS) };
  const { list } = JSON.parse(prompt.input) as { list: string };
  return { items: list.split(/[,;\n]+/).map(readSegment).filter(Boolean) };
}
