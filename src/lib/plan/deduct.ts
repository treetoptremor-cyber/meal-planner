// What cooking takes out of the pantry. Pure arithmetic: nothing here reads or saves.
import { amountIn, gramsFor, gramsPerUnit } from "@/lib/pantry/amounts";
import type { PantryItem, Unit } from "@/lib/pantry/types";
import { conversion, dryGrams, formOfItem, formOfNeed, keysOf } from "./cover";
import { isWater, matchKey } from "./foods";
import type { Need } from "./shopping";

const round = (value: number) => Math.round(value * 10_000) / 10_000;

export interface Suggestion {
  /** What to take from each tracked entry, in its unit. 0 means "couldn't tell". */
  takes: Map<number, number>;
  staples: PantryItem[];
  missing: string[];
  short: string[];
}

/**
 * The need as it is measured against this entry: across cooked and dry, by dry weight.
 * Without a conversion, or between like and like, it stays as it is.
 */
function against(need: Need, item: PantryItem, ratio: number | null) {
  const form = formOfNeed(need);
  const held = formOfItem(item);
  if (!ratio || (form === "dry") === (held === "dry")) return need;
  const dry = need.grams === null ? null : dryGrams(need.grams, form, ratio);
  const grams = dry === null ? null : held === "dry" ? dry : dry * (item.madeFrom?.ratio ?? ratio);
  return { ...need, qty: null, unit: null, grams };
}

/** For a ferment still working on that day. */
export const notReady = (item: PantryItem, on: string | undefined) =>
  !!on && !!item.madeFrom?.readyOn && item.madeFrom.readyOn > on;

/**
 * Takes what the meal needs from the entries of the same food, the one to use soonest
 * first, cooked food before dry. Staples are only reported, never taken from. `pantry` is
 * sorted by use-by date and `needs` are for all the servings cooked. For a batch (`prep`),
 * a dry input is never taken from food already cooked. Nothing is taken from food that isn't
 * ready on the day (`on`).
 */
export function suggestDeductions(
  needs: readonly Need[],
  pantry: readonly PantryItem[],
  prep = false,
  on?: string,
): Suggestion {
  const left = new Map(pantry.map((item) => [item.id, item.qty ?? 0]));
  const takes = new Map<number, number>();
  const staples = new Map<number, PantryItem>();
  const missing = new Set<string>();
  const short = new Set<string>();

  for (const need of needs) {
    if (isWater(need.name)) continue;
    const key = matchKey(need.name);
    const here = pantry.filter((item) => keysOf(item).includes(key) && !notReady(item, on));
    for (const item of here) if (item.kind === "staple") staples.set(item.id, item);
    let stock = here.filter((item) => item.kind === "tracked");
    const ratio = conversion(key, [need], stock)?.ratio ?? null;
    if (ratio) {
      const ready = stock.filter((item) => formOfItem(item) !== "dry");
      const dry = stock.filter((item) => formOfItem(item) === "dry");
      stock = prep && formOfNeed(need) === "dry" ? dry : [...ready, ...dry];
    }
    if (!stock.length) {
      if (!here.some((item) => item.kind === "staple")) missing.add(need.name);
      continue;
    }

    // The part of the need not yet covered, from 1 (all of it) down to 0.
    let open = 1;
    const unclear: number[] = [];
    let compared = false;
    for (const item of stock) {
      const asked = against(need, item, ratio);
      const wanted = amountIn(
        {
          qty: asked.qty === null ? null : asked.qty * open,
          unit: asked.unit,
          grams: asked.grams === null ? null : asked.grams * open,
        },
        item,
      );
      if (wanted === null) {
        unclear.push(item.id);
        continue;
      }
      compared = true;
      const have = left.get(item.id)!;
      const take = Math.min(wanted, have);
      if (take > 0) {
        takes.set(item.id, (takes.get(item.id) ?? 0) + take);
        left.set(item.id, have - take);
      }
      open *= wanted > 0 ? 1 - take / wanted : 0;
      if (open < 0.001) break;
    }
    if (open < 0.001) continue;
    if (compared) short.add(need.name);
    else for (const id of unclear) if (!takes.has(id)) takes.set(id, 0);
  }

  for (const [id, take] of takes) takes.set(id, round(take));
  return { takes, staples: [...staples.values()], missing: [...missing], short: [...short] };
}

/** The entry's amount after taking `take` of its unit, or null if that uses it up. */
export function remainderOf(
  item: { qty: number | null; unit: Unit | null; grams: number | null },
  take: number,
): { qty: number; grams: number | null } | null {
  const had = item.qty ?? 0;
  const left = had - take;
  const each = gramsPerUnit(item);
  // A crumb is nothing: under a thousandth of a unit, or under half a gram and 1% of what there was.
  if (left < 0.001 || (each !== null && left * each < 0.5 && left < had / 100)) return null;
  const qty = round(left);
  return { qty, grams: gramsFor({ qty, unit: item.unit }, item) };
}
