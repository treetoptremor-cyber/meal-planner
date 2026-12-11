// Working with one prep recipe: looking up the table, switching the main ingredient, scaling,
// and saying what it makes and what that stands in for. Pure functions.
import { normalizeIngredientName } from "@/lib/cache/normalize";
import { gramsFor, isWeightUnit, ML_PER_VOLUME_UNIT } from "@/lib/pantry/amounts";
import type { Unit } from "@/lib/pantry/types";
import { dryName, formOf, isWater, matchKey } from "@/lib/plan/foods";
import {
  DENSITIES,
  ITEM_GRAMS,
  KIDNEY_BEAN_WARNING,
  KIND_DEFAULTS,
  PREP_TABLE,
  type Figures,
  type PrepRow,
  type Starter,
} from "./table";
import { hasMainInput, PREP_LIMITS, type PrepInput, type PrepKind, type PrepRecipe } from "./types";

const ML_PER_CUP = ML_PER_VOLUME_UNIT.cup!;

const round = (value: number, places = 1) => Math.round(value * 10 ** places) / 10 ** places;
const same = (a: string, b: string) => normalizeIngredientName(a) === normalizeIngredientName(b);
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** The table's row for this main ingredient, whether it is dry, canned or cooked. */
export function rowFor(kind: PrepKind, main: string): PrepRow | null {
  const key = matchKey(main);
  const rows = PREP_TABLE.filter((row) => row.kind === kind);
  return (
    rows.find((row) => matchKey(row.name) === key) ??
    rows.find((row) => (row.also ?? []).some((other) => matchKey(other) === key)) ??
    null
  );
}

export const figuresFor = (kind: PrepKind, main: string): Figures => rowFor(kind, main) ?? KIND_DEFAULTS[kind];

/** The weight of an amount, from its unit. Null when there's no telling. */
export function estimateGrams(name: string, qty: number | null, unit: Unit | null, gramsPerCup?: number): number | null {
  if (qty === null || unit === null) return null;
  if (isWeightUnit(unit)) return gramsFor({ qty, unit });
  const ml = ML_PER_VOLUME_UNIT[unit];
  const text = normalizeIngredientName(name);
  if (ml) {
    const density = gramsPerCup ? gramsPerCup / ML_PER_CUP : (DENSITIES.find(([pattern]) => pattern.test(text))?.[1] ?? 1);
    return round(qty * ml * density);
  }
  const each = unit === "item" || unit === "clove" ? ITEM_GRAMS.find(([pattern]) => pattern.test(text))?.[1] : undefined;
  return each ? round(qty * each) : null;
}

/** The main ingredient's line, if the recipe is built around one. */
export const mainLine = (recipe: Pick<PrepRecipe, "mainInput" | "inputs">): PrepInput | null =>
  recipe.mainInput ? (recipe.inputs.find((input) => same(input.name, recipe.mainInput)) ?? null) : null;

const totalGrams = (inputs: readonly PrepInput[]) => inputs.reduce((sum, input) => sum + (input.grams ?? 0), 0);

function yieldFor(recipe: Pick<PrepRecipe, "mainInput" | "inputs">, figures: Figures): number {
  const main = mainLine(recipe)?.grams;
  const made = figures.yield !== null && main ? main * figures.yield : totalGrams(recipe.inputs);
  return Math.min(PREP_LIMITS.maxYield, Math.max(1, Math.round(made)));
}

/** A stock stands for "chicken stock", whatever the bones or the template are called. */
export function stockKindOf(recipe: Pick<PrepRecipe, "kind" | "mainInput" | "name">): string | null {
  if (recipe.kind !== "stock") return null;
  const row = rowFor("stock", recipe.mainInput);
  if (row?.makes) return row.makes;
  const flavor = recipe.mainInput
    .toLowerCase()
    .replace(/\b(?:bones?|scraps|carcass(?:es)?|trimmings|shells?|frames?|peel(?:ing)?s|heads?|backs?)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return flavor ? `${flavor} stock` : recipe.name.toLowerCase();
}

/** What a template is called when it is just named after what it is made from. */
function plainName(kind: PrepKind, main: string): string {
  const made = kind === "stock" ? stockKindOf({ kind, mainInput: main, name: main })! : main;
  return capital(made.toLowerCase()).slice(0, PREP_LIMITS.name);
}

const isPlainName = (recipe: PrepRecipe) =>
  !recipe.name.trim() || (!!recipe.mainInput && same(recipe.name, plainName(recipe.kind, recipe.mainInput)));

/** What the pantry entry is called: "cooked farro", "chicken stock", "lemon tahini dressing". */
export function outputName(recipe: Pick<PrepRecipe, "kind" | "name" | "mainInput">): string {
  const cooked = recipe.kind === "grain" || recipe.kind === "legume";
  const plain = cooked && matchKey(recipe.name) === matchKey(recipe.mainInput);
  return (plain ? `cooked ${dryName(recipe.mainInput)}` : recipe.name).toLowerCase();
}

/**
 * The food keys it stands in for, the main one first: a grain or legume for what it was made
 * from, a stock for its kind, and a dressing or sauce for its own name.
 */
export function coverKeys(made: {
  kind: PrepKind;
  mainInput: string;
  stockKind: string | null;
  names: string[];
}): string[] {
  const main =
    made.kind === "grain" || made.kind === "legume" ? [made.mainInput] : made.stockKind ? [made.stockKind] : [];
  return [...new Set([...main, ...made.names].map(matchKey).filter(Boolean))];
}

/** Grams cooked from one gram dry, for grains and legumes. */
export function ratioOf(recipe: PrepRecipe): number | null {
  if (recipe.kind !== "grain" && recipe.kind !== "legume") return null;
  const main = mainLine(recipe)?.grams;
  return main ? recipe.yieldGrams / main : figuresFor(recipe.kind, recipe.mainInput).yield;
}

/** A recipe for `scale` batches: every amount and the yield. Times and keeping don't change. */
export function scaled(recipe: PrepRecipe, scale: number): PrepRecipe {
  const times = (value: number | null) => (value === null ? null : round(value * scale, 3));
  return {
    ...recipe,
    inputs: recipe.inputs.map((input) => ({ ...input, qty: times(input.qty), grams: times(input.grams) })),
    yieldGrams: Math.max(1, Math.round(recipe.yieldGrams * scale)),
  };
}

const inCups = (grams: number): Pick<PrepInput, "qty" | "unit" | "grams"> => ({
  qty: round(grams / ML_PER_CUP, 2) || 0.01,
  unit: "cup",
  grams: Math.round(grams),
});

/** The main line renamed, keeping the same measure of it. */
function renamedMain(old: PrepInput | null, name: string, kind: PrepKind, figures: Figures): PrepInput {
  if (!old) {
    if (kind === "stock") return { name, qty: 2, unit: "lb", grams: 907 };
    return { name, qty: 1, unit: "cup", grams: figures.gramsPerCup };
  }
  if (old.qty !== null && old.unit !== null && ML_PER_VOLUME_UNIT[old.unit]) {
    return { ...old, name, grams: estimateGrams(name, old.qty, old.unit, figures.gramsPerCup) };
  }
  return { ...old, name, grams: old.grams ?? (kind === "stock" ? 907 : figures.gramsPerCup) };
}

/**
 * The recipe with another main ingredient: the water, yield, time and keeping times come from
 * the table, or from the kind's defaults (marked as guesses) for one it doesn't have.
 */
export function withMain(recipe: PrepRecipe, main: string): PrepRecipe {
  const name = main.trim().toLowerCase();
  const figures = figuresFor(recipe.kind, name);
  const old = mainLine(recipe);
  const line = renamedMain(old, name, recipe.kind, figures);
  // A line already naming the new ingredient is replaced too, so it isn't listed twice.
  const rest = recipe.inputs.filter((input) => input !== old && !same(input.name, name));
  const at = old ? recipe.inputs.slice(0, recipe.inputs.indexOf(old)).filter((input) => rest.includes(input)).length : 0;
  let inputs = [...rest.slice(0, at), line, ...rest.slice(at)];

  if (figures.water > 0 && line.grams) {
    const water = { name: "water", ...inCups(line.grams * figures.water) };
    const index = inputs.findIndex((input) => same(input.name, "water"));
    inputs =
      index < 0
        ? [...inputs.slice(0, at + 1), water, ...inputs.slice(at + 1)]
        : inputs.map((input, position) => (position === index ? water : input));
  }
  const next = { ...recipe, mainInput: name, inputs };
  return {
    ...next,
    name: isPlainName(recipe) ? plainName(recipe.kind, name) : recipe.name,
    yieldGrams: yieldFor(next, figures),
    minutes: figures.minutes,
    fridgeDays: figures.fridgeDays,
    freezerDays: figures.freezerDays,
    guess: !rowFor(recipe.kind, name),
  };
}

/** An empty template of a kind, to start from scratch. */
export function blankRecipe(kind: PrepKind): PrepRecipe {
  const { minutes, fridgeDays, freezerDays } = KIND_DEFAULTS[kind];
  return { name: "", kind, mainInput: "", inputs: [], yieldGrams: 1, minutes, fridgeDays, freezerDays, note: "", guess: true };
}

export function starterRecipe(starter: Starter): PrepRecipe {
  const line = ([name, qty, unit, grams]: Starter["main"]): PrepInput => ({ name, qty, unit, grams });
  const figures = figuresFor(starter.kind, starter.mainInput);
  const main = line(starter.main);
  const water = figures.water > 0 ? [{ name: "water", ...inCups(main.grams! * figures.water) }] : [];
  const recipe = { mainInput: starter.mainInput, inputs: [main, ...water, ...starter.others.map(line)] };
  return {
    ...recipe,
    name: starter.name,
    kind: starter.kind,
    yieldGrams: yieldFor(recipe, figures),
    minutes: figures.minutes,
    fridgeDays: figures.fridgeDays,
    freezerDays: figures.freezerDays,
    note: starter.note ?? "",
    guess: false,
  };
}

/** The weights a saved recipe is missing, worked out from its units where they can be. */
export function fillGrams(recipe: PrepRecipe): PrepRecipe {
  const figures = figuresFor(recipe.kind, recipe.mainInput);
  const inputs = recipe.inputs.map((input) => {
    const isMain = hasMainInput(recipe.kind) && same(input.name, recipe.mainInput);
    const unit = input.qty === null ? null : (input.unit ?? "item");
    // A weight unit decides the grams exactly.
    const grams =
      isWeightUnit(unit) && input.qty !== null
        ? gramsFor({ qty: input.qty, unit })
        : (input.grams ?? estimateGrams(input.name, input.qty, unit, isMain ? figures.gramsPerCup : undefined));
    return { ...input, unit, grams };
  });
  return { ...recipe, inputs };
}

/** What a recipe made from these inputs would weigh. */
export const expectedYield = (recipe: PrepRecipe) => yieldFor(recipe, figuresFor(recipe.kind, recipe.mainInput));

/** Dry kidney beans must be fully boiled. Canned and cooked ones already are. */
export function warningFor(inputs: readonly { name: string; unit: Unit | null }[]): string | null {
  const risky = inputs.some(
    ({ name, unit }) =>
      !isWater(name) && /\b(?:kidney beans?|cannellini)\b/i.test(name) && formOf(name, unit) === "dry",
  );
  return risky ? KIDNEY_BEAN_WARNING : null;
}
