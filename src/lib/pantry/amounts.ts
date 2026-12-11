// Weights, dates and how amounts are shown. Shared by server and browser code.
import type { ItemDraft, PantryState, Unit } from "./types";

const GRAMS_PER_WEIGHT_UNIT: Partial<Record<Unit, number>> = { g: 1, kg: 1000, oz: 28.349523, lb: 453.59237 };

export const isWeightUnit = (unit: Unit | null) => unit !== null && unit in GRAMS_PER_WEIGHT_UNIT;

const round = (value: number, places = 1) => Math.round(value * 10 ** places) / 10 ** places;

type Amount = Pick<ItemDraft, "qty" | "unit" | "grams">;

/**
 * The grams that go with `next`. A weight unit decides them exactly. Otherwise a given
 * value wins, and failing that the earlier estimate is scaled to the new quantity.
 * `null` means unknown, never zero.
 */
export function gramsFor(next: Pick<Amount, "qty" | "unit">, previous?: Amount, given?: number | null): number | null {
  const factor = next.unit ? GRAMS_PER_WEIGHT_UNIT[next.unit] : undefined;
  if (factor && next.qty) return round(next.qty * factor);
  if (given !== undefined) return given;
  if (!previous?.grams) return null;
  if (next.unit !== previous.unit) return null;
  if (next.qty === previous.qty) return previous.grams;
  return next.qty && previous.qty ? round((previous.grams * next.qty) / previous.qty) : null;
}

export const ML_PER_VOLUME_UNIT: Partial<Record<Unit, number>> = {
  ml: 1,
  l: 1000,
  tsp: 4.92892,
  tbsp: 14.7868,
  "fl oz": 29.5735,
  cup: 236.588,
  quart: 946.353,
  gallon: 3785.41,
};

/**
 * `amount` counted in the unit of `item`: 2 cups out of a bag weighed in grams, say. The
 * same unit, two weights or two volumes convert directly; anything else goes through the
 * weight in grams. `null` when there is no way to tell.
 */
export function amountIn(amount: Amount, item: Amount): number | null {
  if (!item.unit) return null;
  const weight = amount.unit ? GRAMS_PER_WEIGHT_UNIT[amount.unit] : undefined;
  if (amount.qty !== null && amount.unit !== null) {
    if (amount.unit === item.unit) return amount.qty;
    if (weight && isWeightUnit(item.unit)) return (amount.qty * weight) / GRAMS_PER_WEIGHT_UNIT[item.unit]!;
    const volume = ML_PER_VOLUME_UNIT[amount.unit];
    if (volume && ML_PER_VOLUME_UNIT[item.unit]) return (amount.qty * volume) / ML_PER_VOLUME_UNIT[item.unit]!;
  }
  const grams = weight && amount.qty !== null ? amount.qty * weight : amount.grams;
  const each = gramsPerUnit(item);
  return grams !== null && each !== null ? grams / each : null;
}

/** What one of the item's unit weighs, or null if unknown. */
export function gramsPerUnit({ qty, unit, grams }: Amount): number | null {
  if (isWeightUnit(unit)) return GRAMS_PER_WEIGHT_UNIT[unit!]!;
  return qty && grams ? grams / qty : null;
}

/** Makes an item consistent: staples have no amount, tracked items always do. */
export function normalizeDraft(draft: ItemDraft): ItemDraft {
  const name = draft.name.trim();
  if (draft.kind === "staple") return { ...draft, name, qty: null, unit: null };
  const amount = { qty: draft.qty ?? 1, unit: draft.unit ?? ("item" as const) };
  return { ...draft, name, ...amount, status: "in", grams: gramsFor(amount, undefined, draft.grams) };
}

const PLURALS: Partial<Record<Unit, string>> = {
  bunch: "bunches",
  head: "heads",
  clove: "cloves",
  slice: "slices",
  can: "cans",
  jar: "jars",
  bottle: "bottles",
  bag: "bags",
  box: "boxes",
  package: "packages",
  cup: "cups",
  quart: "quarts",
  gallon: "gallons",
};

const ML_PER_US_UNIT: Partial<Record<Unit, number>> = { cup: 236.588, "fl oz": 29.5735, quart: 946.353, gallon: 3785.41 };

type Units = PantryState["units"];

export function formatWeight(grams: number, units: Units): string {
  if (units === "metric") return grams >= 1000 ? `${round(grams / 1000, 2)} kg` : `${round(grams, 0)} g`;
  const ounces = grams / GRAMS_PER_WEIGHT_UNIT.oz!;
  return ounces >= 16 ? `${round(ounces / 16, 2)} lb` : `${round(ounces)} oz`;
}

/** "3", "2 bunches", "1 lb". Weights and volumes are shown in the household's units. */
export function formatAmount(qty: number, unit: Unit, units: Units): string {
  const plain = `${round(qty, 2)} ${qty > 1 ? (PLURALS[unit] ?? unit) : unit}`;
  if (unit === "item") return `× ${round(qty, 2)}`;
  if (isWeightUnit(unit)) {
    const native = units === "metric" ? unit === "g" || unit === "kg" : unit === "oz" || unit === "lb";
    return native ? plain : formatWeight(qty * GRAMS_PER_WEIGHT_UNIT[unit]!, units);
  }
  const ml = ML_PER_US_UNIT[unit];
  if (units === "metric" && ml) {
    const total = qty * ml;
    return total >= 1000 ? `${round(total / 1000, 2)} l` : `${round(total, 0)} ml`;
  }
  if (units === "us" && (unit === "ml" || unit === "l")) {
    return `${round((qty * (unit === "l" ? 1000 : 1)) / ML_PER_US_UNIT["fl oz"]!)} fl oz`;
  }
  return plain;
}

// Dates are calendar dates (YYYY-MM-DD). Arithmetic is done in UTC so no day is ever skipped.

const DAY = 24 * 60 * 60 * 1000;

export function isDate(text: string): boolean {
  // Years 1900 to 2999: far outside that, the database refuses the date.
  if (!/^(19|2\d)\d{2}-\d{2}-\d{2}$/.test(text)) return false;
  const time = Date.parse(`${text}T00:00:00Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === text;
}

export const addDays = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);

export const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);

/** Today where this code is running: on the phone, the user's own date. */
export function localToday(now = new Date()): string {
  const two = (value: number) => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

export function formatDate(date: string): string {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));
}
