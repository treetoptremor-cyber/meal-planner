// The shopping list: what the week's meals and planned batches need, less what is in the
// pantry, plus staples that are low or out. Pure arithmetic.
import { gramsFor, gramsPerUnit, isWeightUnit } from "@/lib/pantry/amounts";
import type { Category, ItemKind, StockLevel, Unit } from "@/lib/pantry/types";
import { asDry, conversion, dryGrams, formOfItem, formOfNeed, keysOf, type PrepInfo } from "./cover";
import { isWater, matchKey, sectionOf } from "./foods";

/** One ingredient of one meal, for all its servings. */
export interface Need {
  name: string;
  qty: number | null;
  unit: Unit | null;
  grams: number | null;
  /** The nutrition search text, if known. */
  query?: string;
}

export interface Stocked {
  name: string;
  category: Category;
  kind: ItemKind;
  qty: number | null;
  unit: Unit | null;
  grams: number | null;
  status: StockLevel;
  /** Set for food made by batch prep, and for what a planned batch is about to make. */
  madeFrom?: PrepInfo | null;
}

/** What batch prep adds to a week's list. */
export interface Batches {
  /** The inputs of its planned batches. */
  needs: readonly Need[];
  /** What those batches will make, which the week's meals can use. */
  coming: readonly Stocked[];
}

export interface ShoppingEntry {
  /** The food, so the same line keeps its place when amounts change. */
  key: string;
  name: string;
  qty: number | null;
  unit: Unit | null;
  /** What that amount weighs, if known. */
  grams: number | null;
  section: Category;
}

/** An amount to buy; `each` is what one of the unit weighs, if known. */
interface Amount {
  qty: number;
  unit: Unit;
  each: number | null;
}

const COUNTED = new Set<Unit>(["item", "bunch", "head", "clove", "slice", "can", "jar", "bottle", "bag", "box", "package"]);

/** Rounded up, so the list never asks for too little. */
function roundUp(qty: number, unit: Unit): number {
  const slack = 1e-6;
  if (COUNTED.has(unit)) return Math.max(1, Math.ceil(qty - slack));
  if (unit === "g" || unit === "ml") return Math.max(5, Math.ceil(qty / 5 - slack) * 5);
  return Math.ceil(qty * 100 - slack) / 100;
}

/** The sum, or null if any part is unknown. */
const total = (values: (number | null)[]) =>
  values.every((value) => value !== null) ? values.reduce<number>((sum, value) => sum + value!, 0) : null;

/** The one unit every part is in, or null. */
function sharedUnit(parts: { qty: number | null; unit: Unit | null }[]): Unit | null {
  const [first] = parts;
  return first && parts.every((part) => part.qty !== null && part.unit === first.unit) ? first.unit : null;
}

/** What one of the parts' shared unit weighs, going by all of them together. */
function weightEach(unit: Unit, parts: { qty: number | null; grams: number | null }[]): number | null {
  return gramsPerUnit({ unit, qty: total(parts.map((part) => part.qty)), grams: total(parts.map((part) => part.grams)) });
}

/** How much more is needed; `null` when there is enough, or no way to tell. */
function shortfall(needs: Need[], stock: Stocked[]): Amount | null {
  const unit = sharedUnit(needs);
  // The same unit compares directly: 4 carrots against 3 carrots.
  if (unit && sharedUnit(stock) === unit && !isWeightUnit(unit)) {
    const short = total(needs.map((need) => need.qty))! - total(stock.map((item) => item.qty))!;
    return short > 0.01 ? { qty: short, unit, each: weightEach(unit, needs) ?? weightEach(unit, stock) } : null;
  }
  const wanted = total(needs.map((need) => need.grams));
  const have = total(stock.map((item) => item.grams));
  if (wanted === null || have === null) return null;
  const short = wanted - have;
  if (short <= 0.5) return null;
  if (unit) {
    const qty = total(needs.map((need) => need.qty))!;
    return { qty: (qty * short) / wanted, unit, each: wanted / qty };
  }
  return { qty: short, unit: "g", each: 1 };
}

function amountFor(needs: Need[]): Amount | null {
  const unit = sharedUnit(needs);
  if (unit) return { qty: total(needs.map((need) => need.qty))!, unit, each: weightEach(unit, needs) };
  const grams = total(needs.map((need) => need.grams));
  return grams ? { qty: grams, unit: "g", each: 1 } : null;
}

/**
 * Takes the needs out of ready food, weighing grains and legumes dry. Returns what is still
 * needed and how much ready food is left. Where weights are unknown, there is enough.
 */
function takeFrom(needs: Need[], supply: number, ratio: number): { left: Need[]; supply: number } {
  const left: Need[] = [];
  for (const need of needs) {
    const wanted = need.grams === null ? null : dryGrams(need.grams, formOfNeed(need), ratio);
    if (wanted === null) {
      if (supply <= 0) left.push(need);
      continue;
    }
    const taken = Math.min(wanted, supply);
    supply -= taken;
    const share = wanted > 0 ? (wanted - taken) / wanted : 0;
    if (taken <= 0) left.push(need);
    else if (wanted - taken > 0.5) {
      left.push({ ...need, qty: need.qty === null ? null : need.qty * share, grams: need.grams! * share });
    }
  }
  return { left, supply };
}

const supplyOf = (items: readonly Stocked[], ratio: number) =>
  items.reduce(
    (sum, item) => sum + (item.grams === null ? Infinity : dryGrams(item.grams, formOfItem(item), ratio)),
    0,
  );

/**
 * Groups the foods that share a pantry entry, so that nothing is counted twice: a renamed
 * dressing covers both its names, say.
 */
function grouper(wanted: ReadonlySet<string>, held: readonly Stocked[]) {
  const parent = new Map<string, string>();
  const find = (key: string): string => {
    const next = parent.get(key);
    return next === undefined || next === key ? key : find(next);
  };
  for (const item of held) {
    const [first, ...rest] = keysOf(item).filter((key) => wanted.has(key));
    for (const key of rest) if (find(key) !== find(first)) parent.set(find(key), find(first));
  }
  return (item: Stocked) => find(keysOf(item).find((key) => wanted.has(key)) ?? keysOf(item)[0]);
}

export function shoppingList(
  needs: readonly Need[],
  pantry: readonly Stocked[],
  batches: Batches = { needs: [], coming: [] },
): ShoppingEntry[] {
  const meals = needs.filter((need) => !isWater(need.name));
  const inputs = batches.needs.filter((need) => !isWater(need.name));
  const keys = new Set([...meals, ...inputs].map((need) => matchKey(need.name)));
  const groupOfItem = grouper(keys, [...pantry, ...batches.coming]);
  const groupOfKey = (key: string) => {
    const item = [...pantry, ...batches.coming].find((held) => keysOf(held).includes(key));
    return item ? groupOfItem(item) : key;
  };
  const by = <T>(list: readonly T[], keyOf: (item: T) => string) => {
    const map = new Map<string, T[]>();
    for (const item of list) map.set(keyOf(item), [...(map.get(keyOf(item)) ?? []), item]);
    return map;
  };
  const wantedMeals = by(meals, (need) => groupOfKey(matchKey(need.name)));
  const wantedInputs = by(inputs, (need) => groupOfKey(matchKey(need.name)));
  const stocked = by(pantry, groupOfItem);
  const coming = by(batches.coming, groupOfItem);

  const entries = new Map<string, ShoppingEntry>();
  const add = (key: string, name: string, amount: Amount | null, section: Category) => {
    const qty = amount ? roundUp(amount.qty, amount.unit) : null;
    const unit = amount?.unit ?? null;
    const estimate = amount?.each ? Math.round(qty! * amount.each * 10) / 10 : null;
    entries.set(key, { key, name: name.toLowerCase(), qty, unit, grams: gramsFor({ qty, unit }, undefined, estimate), section });
  };

  for (const key of new Set([...wantedMeals.keys(), ...wantedInputs.keys()])) {
    const here = stocked.get(key) ?? [];
    const soon = coming.get(key) ?? [];
    const staples = here.filter((item) => item.kind === "staple");
    const tracked = here.filter((item) => item.kind === "tracked");
    // A staple that is in stock covers any amount.
    if (staples.some((item) => item.status === "in")) continue;

    let forMeals = wantedMeals.get(key) ?? [];
    let forBatches = wantedInputs.get(key) ?? [];
    const dry = conversion(key, [...forMeals, ...forBatches], [...tracked, ...soon]);
    const ratio = dry?.ratio ?? 1;
    // Cooked food can't go back to being dry, so it is set apart from what a batch can use.
    const ready = dry ? tracked.filter((item) => formOfItem(item) !== "dry") : [];
    const raw = tracked.filter((item) => !ready.includes(item));

    if (ready.length) {
      const asked = forBatches.filter((need) => formOfNeed(need) !== "dry");
      const used = takeFrom(asked, supplyOf(ready, ratio), ratio);
      forBatches = [...forBatches.filter((need) => !asked.includes(need)), ...used.left];
      forMeals = takeFrom(forMeals, used.supply + supplyOf(soon, ratio), ratio).left;
    } else if (soon.length) {
      forMeals = takeFrom(forMeals, supplyOf(soon, ratio), ratio).left;
    }

    let wanted = [...forMeals, ...forBatches];
    if (dry) wanted = wanted.map((need) => asDry(need, ratio));
    if (!wanted.length) continue;
    if (raw.length) {
      const short = shortfall(wanted, raw);
      if (short) add(key, wanted[0].name, short, raw[0].category);
    } else if (!staples.length) {
      add(key, wanted[0].name, amountFor(wanted), sectionOf(wanted[0].name));
    } else if (tracked.length) {
      add(key, staples[0].name, null, staples[0].category);
    }
    // Otherwise it is a staple that is low or out, listed below.
  }

  for (const [key, items] of stocked) {
    const staples = items.filter((item) => item.kind === "staple");
    if (!staples.length || entries.has(key) || staples.some((item) => item.status === "in")) continue;
    // Enough of it in a measured entry also counts as having it.
    if (items.some((item) => item.kind === "tracked")) continue;
    add(key, staples[0].name, null, staples[0].category);
  }

  return [...entries.values()].sort((a, b) => a.name.localeCompare(b.name));
}
