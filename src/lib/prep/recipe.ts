// Working with one prep recipe: looking up the table, switching the main ingredient or the
// cooking method, scaling, and saying what it makes and what that stands in for. Pure
// functions.
import { normalizeIngredientName } from "@/lib/cache/normalize";
import { DEFAULT_EQUIPMENT } from "@/lib/household/types";
import { gramsFor, isWeightUnit, ML_PER_VOLUME_UNIT } from "@/lib/pantry/amounts";
import type { Unit } from "@/lib/pantry/types";
import { dryName, formOf, isWater, matchKey, sectionOf } from "@/lib/plan/foods";
import {
  DENSITIES,
  ITEM_GRAMS,
  KIND_DEFAULTS,
  PREP_TABLE,
  type Defaults,
  type MethodFigures,
  type PrepRow,
  type Starter,
} from "./table";
import {
  changesWeight,
  hasMainInput,
  METHOD_LABELS,
  PREP_LIMITS,
  type Method,
  type PrepInput,
  type PrepKind,
  type PrepRecipe,
} from "./types";

export { warningFor } from "./safety";

const ML_PER_CUP = ML_PER_VOLUME_UNIT.cup!;

const round = (value: number, places = 1) => Math.round(value * 10 ** places) / 10 ** places;
const same = (a: string, b: string) => normalizeIngredientName(a) === normalizeIngredientName(b);
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** The table's row for this main ingredient, whether it is dry, canned or cooked. */
export function rowFor(kind: PrepKind, main: string): PrepRow | null {
  const key = matchKey(main);
  const rows = PREP_TABLE.filter((row) => row.kind === kind);
  const named = (names: string[] = []) => names.some((name) => matchKey(name) === key);
  return (
    rows.find((row) => matchKey(row.name) === key) ??
    rows.find((row) => named(row.aliases)) ??
    rows.find((row) => named(row.also)) ??
    null
  );
}

const defaultsFor = (kind: PrepKind, main: string): Defaults => rowFor(kind, main) ?? KIND_DEFAULTS[kind];

export const methodsFor = (kind: PrepKind, main: string) =>
  Object.keys(defaultsFor(kind, main).methods) as Method[];

/**
 * The method to start with: the first that suits and that the household has the equipment for,
 * else the stovetop or oven, which most kitchens have.
 */
export function preferredMethod(kind: PrepKind, main: string, equipment: readonly string[] = DEFAULT_EQUIPMENT): Method {
  const methods = methodsFor(kind, main);
  const owned = new Set(equipment.map((item) => item.trim().toLowerCase()));
  return (
    methods.find((method) => method === "none" || owned.has(METHOD_LABELS[method].toLowerCase())) ??
    methods.find((method) => method === "stovetop") ??
    methods[0]
  );
}

export interface Figures extends MethodFigures {
  method: Method;
  gramsPerCup: number;
  fridgeDays: number;
  freezerDays: number | null;
  readyDays: number;
  vinegar: number;
  salt: number;
}

export function figuresFor(kind: PrepKind, main: string, method?: Method): Figures {
  const defaults = defaultsFor(kind, main);
  const chosen = method && defaults.methods[method] ? method : preferredMethod(kind, main);
  return {
    ...defaults.methods[chosen]!,
    method: chosen,
    gramsPerCup: defaults.gramsPerCup,
    fridgeDays: defaults.fridgeDays,
    freezerDays: defaults.freezerDays,
    readyDays: defaults.readyDays ?? 0,
    vinegar: defaults.vinegar ?? 0,
    salt: defaults.salt ?? 0,
  };
}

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

/** Named like a grain or a bean, but not something cooked from dry or raw in its place. */
const NOT_A_STAND_IN = /\b(?:(?:green|string|snap|runner|wax|coffee|vanilla|jelly|cocoa) beans?|cauliflower rice)\b/i;

/** Wording about how a food is packed or sold, not what it is. */
const PACKAGING =
  /\b(?:pouch(?:es)?|packets?|packs?|packages?|cups?|bowls?|trays?|containers?|bags?|microwav\w*|ready(?:[- ]to[- ](?:eat|heat|serve))?|steam(?:ed|er)?|cans?|tins?|jars?)\b/gi;

/**
 * Whether a food can be what a grain, legume or protein batch was cooked from, in place of its
 * main ingredient: another of its kind in the table, one named alike ("basmati rice" for white
 * rice, "cranberry beans" for black beans), or one meat or fish for another.
 */
export function canReplace(kind: PrepKind, main: string, name: string): boolean {
  if (NOT_A_STAND_IN.test(name)) return false;
  const row = rowFor(kind, name);
  if (row) return !row.nameOnly;
  // "Microwave rice pouch" is rice: packaging and ready-to-eat wording doesn't change the food.
  const last = (text: string) => matchKey(text.replace(PACKAGING, " ").replace(/\([^)]*\)/g, " ")).split(" ").at(-1);
  return last(name) === last(main) || (sectionOf(main) === "meat_seafood" && sectionOf(name) === "meat_seafood");
}

/** Wording for food that is cooked, cured or prepared as a dish, so not the raw or dry food. */
const PREPARED =
  /\b(?:re-?fried|fried|baked|pre-?cooked|ready(?:[- ]to[- ](?:eat|heat|serve))?|heat (?:and|&) (?:eat|serve)|microwav\w*|pouch|rotisserie|grilled|smoked|cured|deli|bacon|ham|sausages?|salami|pepperoni|prosciutto|jerky|nuggets?|puffed)\b/i;
/** Grains and beans sold frozen are cooked first. Frozen meat is raw. */
const FROZEN_COOKED = /\bfrozen\b/i;

const notRaw = (kind: PrepKind, name: string, unit: Unit | null) =>
  formOf(name, unit) !== "dry" || PREPARED.test(name) || ((kind === "grain" || kind === "legume") && FROZEN_COOKED.test(name));

/**
 * Whether a pantry food is ready to eat: canned, jarred, cooked, a precooked pack, frozen cooked
 * grains or beans, cured meat or a prepared dish ("refried beans"). Its weight is cooked weight,
 * not the dry or raw weight a batch was made from. A main ingredient named that way itself
 * ("bacon") has no such food as its opposite.
 */
export const readyToEat = (kind: PrepKind, main: string, name: string, unit: Unit | null = null): boolean =>
  notRaw(kind, name, unit) && !notRaw(kind, main, null);

const totalGrams = (inputs: readonly PrepInput[]) => inputs.reduce((sum, input) => sum + (input.grams ?? 0), 0);

/** The inputs of a roasted mix that are vegetables, rather than oil or seasoning. */
export const vegetablesIn = (inputs: readonly PrepInput[]): PrepInput[] =>
  inputs.filter((input) => !isWater(input.name) && !["spices", "oils_condiments"].includes(sectionOf(input.name)));

/** A mix takes as long as its slowest vegetable, and each one shrinks by its own share. */
function mixFigures(inputs: readonly PrepInput[]) {
  const vegetables = vegetablesIn(inputs);
  const rows = vegetables.map((input) => rowFor("roasted_veg", input.name));
  const fallback = KIND_DEFAULTS.roasted_veg.methods.oven!;
  const minutes = Math.max(0, ...rows.map((row) => (row ?? KIND_DEFAULTS.roasted_veg).methods.oven!.minutes));
  const grams = inputs.reduce((sum, input) => {
    const at = vegetables.indexOf(input);
    const share = at < 0 ? 1 : (rows[at]?.methods.oven!.yield ?? fallback.yield!);
    return sum + (input.grams ?? 0) * share;
  }, 0);
  return { minutes: minutes || fallback.minutes, grams, unknown: !vegetables.length || rows.some((row) => !row) };
}

function yieldFor(recipe: Pick<PrepRecipe, "kind" | "mainInput" | "inputs">, figures: Figures): number {
  const main = mainLine(recipe)?.grams;
  const made =
    recipe.kind === "roasted_veg"
      ? mixFigures(recipe.inputs).grams
      : figures.yield !== null && main
        ? main * figures.yield
        : totalGrams(recipe.inputs);
  return Math.min(PREP_LIMITS.maxYield, Math.max(1, Math.round(made)));
}

/** What the table says about a recipe as it stands, and whether any of it is only a default. */
export function expected(recipe: PrepRecipe) {
  const figures = figuresFor(recipe.kind, recipe.mainInput, recipe.method);
  const mixed = recipe.kind === "roasted_veg" ? mixFigures(recipe.inputs) : null;
  return {
    minutes: mixed ? mixed.minutes : figures.minutes,
    readyDays: figures.readyDays,
    fridgeDays: figures.fridgeDays,
    freezerDays: figures.freezerDays,
    yieldGrams: yieldFor(recipe, figures),
    unknown: mixed ? mixed.unknown : !rowFor(recipe.kind, recipe.mainInput),
  };
}

/** What a recipe made from these inputs would weigh. */
export const expectedYield = (recipe: PrepRecipe) => expected(recipe).yieldGrams;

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
  const made =
    kind === "stock"
      ? stockKindOf({ kind, mainInput: main, name: main })!
      : (rowFor(kind, main)?.makes ??
        (kind === "pickle" ? `pickled ${main}` : kind === "ferment" ? `fermented ${main}` : main));
  return capital(made.toLowerCase()).slice(0, PREP_LIMITS.name);
}

const isPlainName = (recipe: PrepRecipe) =>
  !recipe.name.trim() || (!!recipe.mainInput && same(recipe.name, plainName(recipe.kind, recipe.mainInput)));

/** What the pantry entry is called: "cooked farro", "chicken stock", "sauerkraut". */
export function outputName(recipe: Pick<PrepRecipe, "kind" | "name" | "mainInput">): string {
  const plain = changesWeight(recipe.kind) && matchKey(recipe.name) === matchKey(recipe.mainInput);
  return (plain ? `cooked ${dryName(recipe.mainInput)}` : recipe.name).toLowerCase();
}

/**
 * The food keys it stands in for, the main one first: a grain, legume or protein for what it
 * was made from, a stock for its kind, and everything else only for what it is: a dressing for
 * its own name, a pickle as "pickled ...", a roasted mix as "roasted ...".
 */
export function coverKeys(made: {
  kind: PrepKind;
  mainInput: string;
  stockKind: string | null;
  names: string[];
  inputs?: PrepInput[];
}): string[] {
  const { kind, mainInput } = made;
  const row = mainInput ? rowFor(kind, mainInput) : null;
  let first: string[] = [];
  let also: string[] = row?.covers ?? [];
  if (kind === "grain" || kind === "legume") first = [mainInput];
  else if (kind === "protein") first = row?.nameOnly ? [] : [mainInput];
  else if (kind === "stock") first = made.stockKind ? [made.stockKind] : [];
  else if (kind === "pickle") also = [...also, `pickled ${mainInput}`, ...(row?.makes ? [row.makes] : [])];
  else if (kind === "ferment") also = [...also, `fermented ${mainInput}`, ...(row?.makes ? [row.makes] : [])];
  else if (kind === "roasted_veg") {
    also = ["roasted vegetables", ...vegetablesIn(made.inputs ?? []).map((input) => `roasted ${input.name}`)];
  }
  const keys = [...new Set([...first, ...made.names, ...also].map(matchKey).filter(Boolean))];
  // A boiled egg, a pickle or a ferment never stands in for the plain food it was made from.
  const plain = mainInput && (row?.nameOnly || kind === "pickle" || kind === "ferment") ? matchKey(mainInput) : null;
  return keys.filter((key) => key !== plain);
}

/** Grams cooked from one gram dry or raw, for grains, legumes and proteins. */
export function ratioOf(recipe: PrepRecipe): number | null {
  if (!changesWeight(recipe.kind) || rowFor(recipe.kind, recipe.mainInput)?.nameOnly) return null;
  const main = mainLine(recipe)?.grams;
  return main ? recipe.yieldGrams / main : figuresFor(recipe.kind, recipe.mainInput, recipe.method).yield;
}

/**
 * A recipe for `scale` batches: every amount and the yield, so a ferment keeps its salt to
 * vegetable ratio. Times and keeping don't change.
 */
export function scaled(recipe: PrepRecipe, scale: number): PrepRecipe {
  const times = (value: number | null) => (value === null ? null : round(value * scale, 3));
  return {
    ...recipe,
    inputs: recipe.inputs.map((input) => ({ ...input, qty: times(input.qty), grams: times(input.grams) })),
    yieldGrams: Math.max(1, Math.round(recipe.yieldGrams * scale)),
    // A bigger batch makes more servings.
    ...(recipe.portions ? { portions: round(recipe.portions * scale, 3) } : {}),
  };
}

const inCups = (grams: number): Pick<PrepInput, "qty" | "unit" | "grams"> => ({
  qty: round(grams / ML_PER_CUP, 2) || 0.01,
  unit: "cup",
  grams: Math.round(grams),
});

const VINEGAR = /\bvinegar\b/i;
const SALT = /\bsalt\b/i;

/** The recipe's line matching `test` set to `line`, or `line` added after position `after`. */
function setLine(inputs: PrepInput[], test: (input: PrepInput) => boolean, line: (old?: PrepInput) => PrepInput, after: number) {
  const index = inputs.findIndex(test);
  return index < 0
    ? [...inputs.slice(0, after + 1), line(), ...inputs.slice(after + 1)]
    : inputs.map((input, position) => (position === index ? line(input) : input));
}

/** The water, vinegar and salt that follow the main ingredient's weight. */
function withLiquids(inputs: PrepInput[], kind: PrepKind, figures: Figures, grams: number, at: number): PrepInput[] {
  const isWaterLine = (input: PrepInput) => same(input.name, "water");
  let next = inputs;
  if (figures.water > 0) next = setLine(next, isWaterLine, () => ({ name: "water", ...inCups(grams * figures.water) }), at);
  else if (hasMainInput(kind)) next = next.filter((input) => !isWaterLine(input));
  if (figures.vinegar > 0) {
    next = setLine(
      next,
      (input) => VINEGAR.test(input.name),
      (old) => ({ name: old?.name ?? "white vinegar", ...inCups(grams * figures.vinegar) }),
      at,
    );
  }
  if (figures.salt > 0) {
    const salt = Math.round(grams * figures.salt);
    next = setLine(next, (input) => SALT.test(input.name), (old) => ({ name: old?.name ?? "salt", qty: salt, unit: "g", grams: salt }), at);
  }
  return next;
}

/** What a main ingredient is measured as when the recipe had none. */
const NEW_MAIN: Partial<Record<PrepKind, number>> = { stock: 907, ferment: 907, protein: 454, pickle: 454 };

/** The main line renamed, keeping the same measure of it. */
function renamedMain(old: PrepInput | null, name: string, kind: PrepKind, figures: Figures): PrepInput {
  const pounds = NEW_MAIN[kind];
  if (!old) {
    if (pounds) return { name, qty: round(pounds / 453.59237, 0), unit: "lb", grams: pounds };
    return { name, qty: 1, unit: "cup", grams: figures.gramsPerCup };
  }
  if (old.qty !== null && old.unit !== null && ML_PER_VOLUME_UNIT[old.unit]) {
    return { ...old, name, grams: estimateGrams(name, old.qty, old.unit, figures.gramsPerCup) };
  }
  return { ...old, name, grams: old.grams ?? pounds ?? figures.gramsPerCup };
}

/**
 * The recipe with another main ingredient: the water, yield, time and keeping times come from
 * the table, or from the kind's defaults (marked as guesses) for one it doesn't have. The
 * cooking method stays if it still suits.
 */
export function withMain(recipe: PrepRecipe, main: string, equipment?: readonly string[]): PrepRecipe {
  const name = main.trim().toLowerCase();
  const method = methodsFor(recipe.kind, name).includes(recipe.method)
    ? recipe.method
    : preferredMethod(recipe.kind, name, equipment);
  const figures = figuresFor(recipe.kind, name, method);
  const old = mainLine(recipe);
  const line = renamedMain(old, name, recipe.kind, figures);
  // A line already naming the new ingredient is replaced too, so it isn't listed twice.
  const rest = recipe.inputs.filter((input) => input !== old && !same(input.name, name));
  const at = old ? recipe.inputs.slice(0, recipe.inputs.indexOf(old)).filter((input) => rest.includes(input)).length : 0;
  let inputs = [...rest.slice(0, at), line, ...rest.slice(at)];
  if (line.grams) inputs = withLiquids(inputs, recipe.kind, figures, line.grams, at);

  const next = { ...recipe, method, mainInput: name, inputs };
  return {
    ...next,
    name: isPlainName(recipe) ? plainName(recipe.kind, name) : recipe.name,
    yieldGrams: yieldFor(next, figures),
    minutes: figures.minutes,
    readyDays: figures.readyDays,
    fridgeDays: figures.fridgeDays,
    freezerDays: figures.freezerDays,
    guess: !rowFor(recipe.kind, name),
  };
}

/** The recipe cooked another way: the water, time and yield come from the table. */
export function withMethod(recipe: PrepRecipe, method: Method): PrepRecipe {
  if (!methodsFor(recipe.kind, recipe.mainInput).includes(method)) return recipe;
  const figures = figuresFor(recipe.kind, recipe.mainInput, method);
  const line = mainLine(recipe);
  let { inputs } = recipe;
  if (line?.grams && hasMainInput(recipe.kind)) {
    // Only the water: vinegar and salt don't depend on how it is cooked.
    inputs = withLiquids(inputs, recipe.kind, { ...figures, vinegar: 0, salt: 0 }, line.grams, inputs.indexOf(line));
  }
  const next = { ...recipe, method, inputs };
  const minutes = recipe.kind === "roasted_veg" ? mixFigures(inputs).minutes : figures.minutes;
  return { ...next, minutes, yieldGrams: yieldFor(next, figures) };
}

/** One input swapped for another ingredient, keeping its weight. */
export function withSwap(recipe: PrepRecipe, from: string, to: string, equipment?: readonly string[]): PrepRecipe {
  const name = to.trim().toLowerCase();
  if (recipe.mainInput && same(from, recipe.mainInput)) return withMain(recipe, name, equipment);
  const inputs = recipe.inputs.map((input) => (same(input.name, from) ? { ...input, name } : input));
  const next = { ...recipe, inputs };
  if (recipe.kind !== "roasted_veg") return next;
  const { minutes, yieldGrams, unknown } = expected(next);
  return { ...next, minutes, yieldGrams, guess: unknown };
}

/** An empty template of a kind, to start from scratch. */
export function blankRecipe(kind: PrepKind): PrepRecipe {
  const { method, minutes, readyDays, fridgeDays, freezerDays } = figuresFor(kind, "");
  return {
    name: "",
    kind,
    method,
    mainInput: "",
    inputs: [],
    yieldGrams: 1,
    minutes,
    readyDays,
    fridgeDays,
    freezerDays,
    note: "",
    guess: true,
    breakfast: false,
    portions: null,
  };
}

export function starterRecipe(starter: Starter, equipment?: readonly string[]): PrepRecipe {
  const line = ([name, qty, unit, grams]: Starter["others"][number]): PrepInput => ({ name, qty, unit, grams });
  const method = starter.breakfast?.method ?? preferredMethod(starter.kind, starter.mainInput, equipment);
  const figures = figuresFor(starter.kind, starter.mainInput, method);
  const main = starter.main ? line(starter.main) : null;
  const listed = [...(main ? [main] : []), ...starter.others.map(line)];
  // A dressing's own water is among its inputs; the others get theirs from the table.
  const inputs = main && hasMainInput(starter.kind) ? withLiquids(listed, starter.kind, figures, main.grams!, 0) : listed;
  const recipe = {
    name: starter.name,
    kind: starter.kind,
    method,
    mainInput: starter.mainInput,
    inputs,
    yieldGrams: 1,
    minutes: starter.breakfast?.minutes ?? figures.minutes,
    readyDays: figures.readyDays,
    fridgeDays: starter.breakfast?.fridgeDays ?? figures.fridgeDays,
    freezerDays: starter.breakfast?.freezerDays ?? figures.freezerDays,
    note: starter.note ?? "",
    guess: false,
    breakfast: !!starter.breakfast,
    portions: starter.breakfast?.portions ?? null,
  };
  const { minutes, yieldGrams } = expected(recipe);
  return { ...recipe, minutes: starter.breakfast?.minutes ?? minutes, yieldGrams };
}

/** The weights a saved recipe is missing, worked out from its units where they can be. */
export function fillGrams(recipe: PrepRecipe): PrepRecipe {
  const figures = figuresFor(recipe.kind, recipe.mainInput, recipe.method);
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
