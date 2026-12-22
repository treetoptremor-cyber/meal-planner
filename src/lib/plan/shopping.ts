// The shopping list: what the week's meals and planned batches need, less what is in the
// pantry, plus staples that are low or out. Prepped food is counted first, and only on days it
// can be eaten. Pure arithmetic.
import { gramsFor, gramsPerUnit, isWeightUnit } from "@/lib/pantry/amounts";
import { keyAgainst } from "@/lib/pantry/basics-match";
import type { Category, ItemKind, StockLevel, Unit } from "@/lib/pantry/types";
import type { DryWeight } from "./types";
import { asBought, type Amount } from "./buying";
import { asDry, conversion, formOfItem, formOfNeed, keysOf, type PrepInfo } from "./cover";
import { isWater, matchKey, sectionOf } from "./foods";

/** One ingredient of one meal, for all its servings. */
export interface Need {
  name: string;
  qty: number | null;
  unit: Unit | null;
  grams: number | null;
  /** The nutrition search text, if known. */
  query?: string;
  /** The day a meal eats it, so prepped food only counts while it can be eaten. */
  date?: string;
  /** The meal it is for, so the week can say which meals use which prep. */
  ref?: number;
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
  /** The last day it can be eaten. */
  useBy?: string | null;
  /** The first day, for food a planned batch has yet to make. */
  from?: string | null;
}

/** What batch prep adds to a week's list. */
export interface Batches {
  /** The inputs of its planned batches. */
  needs: readonly Need[];
  /** What those batches will make, which the week's meals can use. */
  coming: readonly Stocked[];
}

export interface ShoppingEntry {
  dryWeight?: DryWeight;
  uncertain?: boolean;
  /** The food, so the same line keeps its place when amounts change. */
  key: string;
  name: string;
  qty: number | null;
  unit: Unit | null;
  /** What that amount weighs, if known. */
  grams: number | null;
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

/** Food made by batch prep, or about to be. */
export const isPrepped = (item: Stocked) => item.kind === "tracked" && !!item.madeFrom;

/** Whether it can be eaten on the day the need is for. A need with no day can take any. */
export function eatableOn(item: Stocked, date: string | undefined): boolean {
  if (!date) return true;
  const from = item.from ?? item.madeFrom?.readyOn ?? item.madeFrom?.madeOn;
  return (!from || from <= date) && (!item.useBy || item.useBy >= date);
}

export interface Use {
  lot: Stocked;
  need: Need;
  taken: number | null;
  /** The ratio actually used for this lot, if it was weighed against a dry need. */
  ratio: number | null;
}

export interface Allocation {
  /** What the meals and the batches still need. */
  meals: Need[];
  inputs: Need[];
  uses: Use[];
  /** Last lot partially meeting each remaining need. Never reuse another meal's ratio. */
  source: Map<Need, Stocked>;
  /** Needs where eligible stock may cover more than we can measure. */
  unweighed: Set<Need>;
  /** Grams of each prepped food that nothing takes: Infinity if its weight is unknown. */
  left: Map<Stocked, number>;
}

/**
 * Hands out prepped food: first to the batches that take it as an input, then to the meals in
 * date order, the food to use soonest first. A batch can't take food that is not yet made.
 */
export function allocate(
  meals: readonly Need[],
  inputs: readonly Need[],
  made: readonly Stocked[],
  coming: readonly Stocked[],
  manual: readonly Stocked[] = [],
): Allocation {
  const soonest = (a: Stocked, b: Stocked) => (a.useBy ?? "9999").localeCompare(b.useBy ?? "9999");
  const lots = [...made, ...coming].filter(isPrepped).concat(manual).sort(soonest);
  const left = new Map(lots.map((lot) => [lot, lot.grams ?? Infinity]));
  const uses: Use[] = [];
  const source = new Map<Need, Stocked>();
  const unweighed = new Set<Need>();

  const draw = (need: Need, from: readonly Stocked[]): Need | null => {
    const key = matchKey(need.name);
    let open = need;
    let supplied: Stocked | undefined;
    let unknown = false;
    for (const lot of from) {
      const supply = left.get(lot)!;
      if (supply <= 0 || !keysOf(lot).includes(key) || !eatableOn(lot, need.date)) continue;
      const ratio = conversion(key, [open], [lot])?.ratio;
      if (manual.includes(lot) && !ratio && formOfNeed(open) === "dry") continue;
      // An unknown cooked amount cannot be covered by an arbitrary quantity of stock.
      if ((open.grams === null || lot.grams === null) && (ratio || formOfNeed(open) === "cooked")) {
        unknown = true;
        continue;
      }
      // A dry amount is met by what the batch's own cooked weight stands for. A cooked one,
      // gram for gram.
      const dryRatio = ratio && formOfNeed(open) === "dry" ? batchRatio(lot) ?? ratio : null;
      const wanted = open.grams !== null && dryRatio ? open.grams * dryRatio : open.grams;
      // With no weight to go by, there is enough of it.
      if (wanted === null) {
        uses.push({ lot, need, taken: null, ratio: null });
        return null;
      }
      const taken = Math.min(wanted, supply);
      if (taken <= 0) continue;
      left.set(lot, supply - taken);
      uses.push({ lot, need, taken, ratio: dryRatio });
      supplied = lot;
      if (wanted - taken <= 0.5) return null;
      const share = (wanted - taken) / wanted;
      open = { ...open, qty: open.qty === null ? null : open.qty * share, grams: open.grams! * share };
    }
    if (supplied) source.set(open, supplied);
    if (unknown) unweighed.add(open);
    return open;
  };

  const ready = lots.filter((lot) => !coming.includes(lot));
  const inputsLeft = inputs.flatMap((need) => {
    // Cooked food can't go back to being dry.
    const usable = ready.filter((lot) => formOfNeed(need) !== "dry" || formOfItem(lot) === "dry");
    return draw(need, usable) ?? [];
  });
  const mealsLeft = [...meals]
    .sort((a, b) => (a.date ?? "").localeCompare(b.date ?? ""))
    .flatMap((need) => draw(need, lots) ?? []);
  return { meals: mealsLeft, inputs: inputsLeft, uses, left, source, unweighed };
}

function batchRatio(lot: Stocked) {
  const ratio = lot.madeFrom?.ratio;
  return ratio && Number.isFinite(ratio) && ratio > 0 ? ratio : null;
}

export function shoppingList(
  needs: readonly Need[],
  pantry: readonly Stocked[],
  batches: Batches = { needs: [], coming: [] },
): ShoppingEntry[] {
  const prepped = [...pantry.filter(isPrepped), ...batches.coming];
  // Allocate manually entered cooked stock alongside batches, sharing the same date
  // ordering and remaining quantity. A dry batch input can never draw from either.
  const allNeeds = [...needs, ...batches.needs];
  const manual = pantry.filter((item) => {
    if (item.kind !== "tracked" || isPrepped(item)) return false;
    if (formOfItem(item) === "cooked") return true;
    if (formOfItem(item) !== "canned") return false;
    const key = matchKey(item.name);
    // Canned beans still compare can-for-can in ordinary recipes. When a batch
    // needs the dry ingredient, never leave the can among the raw pantry rows.
    return batches.needs.some((need) => matchKey(need.name) === key && formOfNeed(need) === "dry") ||
      !!conversion(key, allNeeds.filter((need) => matchKey(need.name) === key), [item]);
  });
  const rest = pantry.filter((item) => !isPrepped(item) && !manual.includes(item));
  const after = allocate(
    needs.filter((need) => !isWater(need.name)),
    batches.needs.filter((need) => !isWater(need.name)),
    pantry.filter(isPrepped),
    batches.coming,
    manual,
  );
  // `matchKey`, with a kitchen basic's everyday names counted under the one that is at home.
  const keyFor = keyAgainst(rest);
  const used = new Set(after.uses.map((use) => keyFor(use.need.name)));

  const by = <T>(list: readonly T[], keyOf: (item: T) => string) => {
    const map = new Map<string, T[]>();
    for (const item of list) map.set(keyOf(item), [...(map.get(keyOf(item)) ?? []), item]);
    return map;
  };
  const wantedMeals = by(after.meals, (need) => keyFor(need.name));
  const wantedInputs = by(after.inputs, (need) => keyFor(need.name));
  const stocked = by(rest, (item) => (item.madeFrom ? keysOf(item)[0] : keyFor(item.name)));

  const entries = new Map<string, ShoppingEntry>();
  const add = (key: string, name: string, amount: Amount | null, section: Category) => {
    const qty = amount ? roundUp(amount.qty, amount.unit) : null;
    const unit = amount?.unit ?? null;
    const estimate = amount?.each ? Math.round(qty! * amount.each * 10) / 10 : null;
    entries.set(key, { key, name: name.toLowerCase(), qty, unit, grams: gramsFor({ qty, unit }, undefined, estimate), section });
  };

  for (const key of new Set([...wantedMeals.keys(), ...wantedInputs.keys()])) {
    const here = stocked.get(key) ?? [];
    const staples = here.filter((item) => item.kind === "staple");
    const tracked = here.filter((item) => item.kind === "tracked");
    // A staple that is in stock covers any amount.
    if (staples.some((item) => item.status === "in")) continue;

    const forMeals = wantedMeals.get(key) ?? [];
    const forBatches = wantedInputs.get(key) ?? [];
    const uses = after.uses.filter((use) => keyFor(use.need.name) === key);
    const raw = tracked;
    const remaining = [...forMeals, ...forBatches];
    const original = allNeeds.filter((need) => keyFor(need.name) === key);
    const usual = conversion(key, original, [])?.ratio;
    const dryCover = uses.flatMap(({ taken, ratio }) => taken && ratio ? [{ cooked: taken, ratio }] : []);
    const steps: NonNullable<DryWeight["steps"]> = [];
    let uncertain = remaining.some((need) => after.unweighed.has(need) || (need.grams === null && !need.qty));
    const wanted = remaining.map((need) => {
      const form = formOfNeed(need);
      if (form === "dry") return need;
      const source = after.source.get(need);
      const measured = source && !batches.coming.includes(source) ? batchRatio(source) : null;
      // A can bought as a can needs no dry conversion. A cooked shortfall
      // uses the lot that partly supplied this need, otherwise the food table.
      const ratio = measured ?? usual;
      if (!ratio || need.grams === null) {
        if (form === "cooked" || ratio) uncertain = true;
        return need;
      }
      const measuredYield = measured ? source?.madeFrom?.yieldGrams ?? null : null;
      const step = steps.find((part) => part.ratio === ratio && part.measuredYield === measuredYield);
      if (step) step.cooked += need.grams;
      else steps.push({ cooked: need.grams, ratio, measuredYield });
      return asDry(need, ratio);
    });
    const ratio = steps[0]?.ratio ?? dryCover[0]?.ratio ?? usual;
    if (ratio && [...remaining, ...raw].some((item) => item.grams === null)) uncertain = true;
    if (uncertain) {
      const first = remaining.find((need) => formOfNeed(need) !== "dry") ?? remaining[0];
      const amount = amountFor(remaining);
      // Preserve the original unit. Unknown amounts are not staples.
      add(key, first.name, amount, sectionOf(first.name));
      const entry = entries.get(key)!;
      entry.uncertain = true;
      if (!amount) entry.unit = first.unit;
      continue;
    }
    if (!wanted.length) continue;
    if (raw.length) {
      const short = shortfall(wanted, raw);
      if (short) add(key, wanted[0].name, asBought(short, wanted, raw), raw[0].category);
    } else if (!staples.length) {
      add(key, wanted[0].name, asBought(amountFor(wanted), wanted, raw), sectionOf(wanted[0].name));
    } else if (tracked.length || used.has(key)) {
      add(key, staples[0].name, null, staples[0].category);
    }
    const entry = entries.get(key);
    if (entry && ratio && entry.grams !== null) {
      const prepared = uses.reduce((n, use) => n + (formOfNeed(use.need) === "dry" ? 0 : use.taken ?? 0), 0);
      const dry = total(remaining.filter((need) => formOfNeed(need) === "dry").map((need) => need.grams));
      const left = steps.reduce((sum, step) => sum + step.cooked, 0);
      const converted = steps.reduce((sum, step) => sum + step.cooked / step.ratio, 0);
      const onHand = total(raw.map((item) => item.grams));
      if (dry !== null && onHand !== null) {
        entry.dryWeight = {
          ...(steps.length > 1 ? { steps } : {}),
          ...(dryCover.length ? { dryCover } : {}),
          cooked: left + prepared, prepared, ratio, dry, onHand,
          measuredYield: steps[0]?.measuredYield ?? null,
          short: Math.max(0, dry + converted - onHand),
        };
      }
    }
    // Otherwise it is a staple that is low or out, listed below.
  }

  for (const [key, items] of stocked) {
    const staples = items.filter((item) => item.kind === "staple");
    if (!staples.length || entries.has(key) || staples.some((item) => item.status === "in")) continue;
    // Enough of it in a measured entry also counts as having it.
    if (items.some((item) => item.kind === "tracked") || [...prepped, ...manual].some((item) => keysOf(item).includes(key))) continue;
    add(key, staples[0].name, null, staples[0].category);
  }

  return [...entries.values()].sort((a, b) => a.name.localeCompare(b.name));
}
