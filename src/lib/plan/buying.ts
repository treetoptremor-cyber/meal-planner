// How an amount is asked for in the shop: what is bought by the item is counted, and nothing solid
// is listed by volume. Only the wording of the line changes; what the pantry covers does not.
import { ML_PER_VOLUME_UNIT } from "@/lib/pantry/amounts";
import type { Unit } from "@/lib/pantry/types";
import { foodKey, formOf, matchKey } from "./foods";

/** An amount to buy; `each` is what one of the unit weighs, if known. */
export interface Amount {
  qty: number;
  unit: Unit;
  each: number | null;
}

interface Part {
  name: string;
  qty: number | null;
  unit: Unit | null;
  grams: number | null;
  query?: string;
}

/** Foods bought by count, with the grams of a middling one, for when neither a recipe nor the pantry says. */
const COUNTED_FOODS = new Map(
  Object.entries({
    egg: 50, lemon: 100, lime: 67, orange: 131, grapefruit: 250, apple: 182, banana: 118, pear: 178,
    peach: 150, nectarine: 140, mango: 200, kiwi: 70, avocado: 150, onion: 110, "red onion": 110,
    shallot: 25, "bell pepper": 120, cucumber: 300, zucchini: 200, eggplant: 550, tomato: 123,
    potato: 210, "sweet potato": 130, garlic: 3,
  }).map(([name, grams]) => [matchKey(name), grams] as const),
);

/** Sold some other way, though the name matches. */
const NOT_WHOLE = /\b(?:baby|mini|frozen|dried|jarred|pickled)\b/i;

/** What is poured, and so is bought by volume. */
const LIQUID = /\b(?:milk|buttermilk|juice|stock|broth|oil|vinegar|sauce|syrup|wine|beer|cider|water|coffee|tea|soda|dressing|vinaigrette|extract|mirin|sake|rum|brandy|sherry|vermouth|lemonade|kefir|nectar|honey|molasses|passata|cream|half and half|liquor|vodka|bourbon|whiske?y|kombucha|smoothie|eggnog)$/;
const isLiquid = (name: string) => {
  const key = foodKey(name);
  return LIQUID.test(key) && !/\b(?:sour|ice) cream$/.test(key);
};

/** The weight of one, going by the parts counted in `unit` that also say what they weigh. */
function weightOfOne(unit: Unit, parts: readonly Part[]): number | null {
  const counted = parts.filter((part) => part.unit === unit && part.qty && part.grams);
  if (!counted.length) return null;
  return counted.reduce((sum, part) => sum + part.grams!, 0) / counted.reduce((sum, part) => sum + part.qty!, 0);
}

/** `amount` by the item, or undefined if this food isn't bought that way or there is no telling how many. */
function counted(amount: Amount | null, needs: readonly Part[], stock: readonly Part[]): Amount | undefined {
  const usual = COUNTED_FOODS.get(matchKey(needs[0].name));
  if (usual === undefined) return;
  if (needs.some((need) => NOT_WHOLE.test(`${need.name} ${need.query ?? ""}`) || formOf(need.name, need.unit, need.query) === "canned")) return;
  const unit: Unit = matchKey(needs[0].name) === "garlic" ? "clove" : "item";
  const all = (part: RegExp) => needs.every((need) => part.test(need.name));
  const per = weightOfOne(unit, needs) ?? weightOfOne(unit, stock)
    ?? (all(/\begg whites?\b/i) ? 33 : all(/\begg yolks?\b/i) ? 17 : usual);
  if (amount) {
    if (amount.unit === unit) return amount;
    // Only a weight or a volume says how many; a can or a bag stays one.
    const measured = amount.unit === "g" || amount.unit === "kg" || amount.unit === "oz" || amount.unit === "lb"
      || !!ML_PER_VOLUME_UNIT[amount.unit];
    return measured && amount.each ? { unit, qty: (amount.qty * amount.each) / per, each: per } : undefined;
  }
  // Some counted and some weighed, with nothing shared between them.
  if (!needs.every((need) => (need.unit === unit && need.qty) || need.grams !== null)) return;
  const qty = needs.reduce((sum, need) => sum + (need.unit === unit && need.qty ? need.qty : need.grams! / per), 0);
  return { unit, qty, each: per };
}

export function asBought(amount: Amount | null, needs: readonly Part[], stock: readonly Part[]): Amount | null {
  const count = counted(amount, needs, stock);
  if (count) return count;
  if (!amount || !ML_PER_VOLUME_UNIT[amount.unit] || !amount.each || needs.some((need) => isLiquid(need.name))) return amount;
  return { unit: "g", qty: amount.qty * amount.each, each: 1 };
}
