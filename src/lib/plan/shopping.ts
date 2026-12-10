// The shopping list: what the week's meals need, less what is in the pantry, plus staples
// that are low or out. Pure arithmetic.
import { isWeightUnit } from "@/lib/pantry/amounts";
import type { Category, ItemKind, StockLevel, Unit } from "@/lib/pantry/types";
import { foodKey, isWater, sectionOf } from "./foods";

/** One ingredient of one meal, for all its servings. */
export interface Need {
  name: string;
  qty: number | null;
  unit: Unit | null;
  grams: number | null;
}

export interface Stocked {
  name: string;
  category: Category;
  kind: ItemKind;
  qty: number | null;
  unit: Unit | null;
  grams: number | null;
  status: StockLevel;
}

export interface ShoppingEntry {
  /** The food, so the same line keeps its place when amounts change. */
  key: string;
  name: string;
  qty: number | null;
  unit: Unit | null;
  section: Category;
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

/** How much more is needed; `null` when there is enough, or no way to tell. */
function shortfall(needs: Need[], stock: Stocked[]): { qty: number; unit: Unit } | null {
  const unit = sharedUnit(needs);
  // The same unit compares directly: 4 carrots against 3 carrots.
  if (unit && sharedUnit(stock) === unit && !isWeightUnit(unit)) {
    const short = total(needs.map((need) => need.qty))! - total(stock.map((item) => item.qty))!;
    return short > 0.01 ? { qty: short, unit } : null;
  }
  const wanted = total(needs.map((need) => need.grams));
  const have = total(stock.map((item) => item.grams));
  if (wanted === null || have === null) return null;
  const short = wanted - have;
  if (short <= 0.5) return null;
  if (unit) return { qty: (total(needs.map((need) => need.qty))! * short) / wanted, unit };
  return { qty: short, unit: "g" };
}

function amountFor(needs: Need[]): { qty: number; unit: Unit } | null {
  const unit = sharedUnit(needs);
  if (unit) return { qty: total(needs.map((need) => need.qty))!, unit };
  const grams = total(needs.map((need) => need.grams));
  return grams ? { qty: grams, unit: "g" } : null;
}

export function shoppingList(needs: readonly Need[], pantry: readonly Stocked[]): ShoppingEntry[] {
  const wanted = new Map<string, Need[]>();
  for (const need of needs) {
    if (isWater(need.name)) continue;
    const key = foodKey(need.name);
    wanted.set(key, [...(wanted.get(key) ?? []), need]);
  }
  const stocked = new Map<string, Stocked[]>();
  for (const item of pantry) {
    const key = foodKey(item.name);
    stocked.set(key, [...(stocked.get(key) ?? []), item]);
  }

  const entries = new Map<string, ShoppingEntry>();
  const add = (key: string, name: string, amount: { qty: number; unit: Unit } | null, section: Category) =>
    entries.set(key, {
      key,
      name: name.toLowerCase(),
      qty: amount ? roundUp(amount.qty, amount.unit) : null,
      unit: amount?.unit ?? null,
      section,
    });

  for (const [key, list] of wanted) {
    const here = stocked.get(key) ?? [];
    const staples = here.filter((item) => item.kind === "staple");
    const tracked = here.filter((item) => item.kind === "tracked");
    // A staple that is in stock covers any amount.
    if (staples.some((item) => item.status === "in")) continue;
    if (tracked.length) {
      const short = shortfall(list, tracked);
      if (short) add(key, list[0].name, short, tracked[0].category);
    } else if (!staples.length) {
      add(key, list[0].name, amountFor(list), sectionOf(list[0].name));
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
