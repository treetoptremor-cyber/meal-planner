// Shared by server and browser code, so this file must not import anything server-only.
import type { PaintingPair } from "@/lib/art";
import type { RuleKind } from "@/lib/household/types";
import type { SourceType, StoredIngredient } from "@/lib/library/types";
import type { MacroResult } from "@/lib/nutrition/types";
import type { Category, ItemKind, ItemSource, StockLevel, Unit } from "@/lib/pantry/types";
import type { MadeFrom } from "@/lib/prep/types";

export type Slot = "breakfast" | "lunch" | "dinner";
export type MealKind = "idea" | "leftover";
export type MealStatus = "planned" | "cooked" | "eaten" | "skipped";
/** "prep": breakfast made from a batch of prepped food. */
export type MealSource = "library" | "ai" | "prep";
export type ExtraStatus = "planned" | "made" | "eaten" | "skipped";
/** How a cooked meal went, in the user's words: loved it, it was fine, not again. */
export const RATINGS = ["loved", "fine", "never"] as const;
export type Rating = (typeof RATINGS)[number];
export const RATING_LABELS: Record<Rating, string> = { loved: "Loved it", fine: "It was fine", never: "Not again" };

/** One of a lunch's ranked picks for when it is a meal of its own. */
export interface LunchPick {
  /** A library card, or a bowl put together from the week's preps. */
  pick: number | "bowl";
  /** Travels well, and is fine cold or microwaved. */
  packs: boolean;
}

export const SLOT_LABELS: Record<Slot, string> = { breakfast: "Breakfast", lunch: "Lunch", dinner: "Dinner" };
/** The order a day's meals are shown and kept in. */
export const SLOTS: readonly Slot[] = ["breakfast", "lunch", "dinner"];
export const slotOrder = (slot: Slot) => SLOTS.indexOf(slot);

/** A hard rule the user chose to plan one meal in spite of, for one person only. */
export interface AllowedBreak {
  person: number;
  /** The rule's key. */
  rule: string;
}

/** A meal that could fill a slot. Ingredient amounts are for one serving. Never holds steps. */
export interface Dish {
  /** Nutrition only. The diary keeps the original quantities to avoid compounding edits. */
  portionFactor?: number;
  title: string;
  summary: string;
  /** A brief gist of how it is made, never the source's steps. Missing or empty: none. */
  method?: string;
  cuisine: string | null;
  cookMinutes: number | null;
  ingredients: StoredIngredient[];
  /** Other wording that hard rules are checked against: a card's source lines, tags and note. */
  extra: string[];
  /** The ingredient list may be missing things, so it isn't safe for anyone with a hard rule. */
  partial: boolean;
  /** In the diary only: what it counted as when eaten, if prepped food was in it. */
  counted?: { name: string; grams: number | null; query: string }[];
  sourceUrl: string | null;
  sourceType: SourceType | null;
}

export interface MealView {
  portion: import("./portion").PortionView | null;
  id: number;
  date: string;
  slot: Slot;
  kind: MealKind;
  status: MealStatus;
  /** How it went, once cooked and if the user said. */
  rating: Rating | null;
  locked: boolean;
  /** Who is eating, from the current household. */
  eaters: number[];
  guests: number;
  /** How many servings to cook (dinner and own ideas) or eat (leftovers). */
  servings: number;
  /** "needs_pick": there is no meal to show, and `problem` says why. */
  state: "ready" | "needs_pick";
  problem: string | null;
  title: string | null;
  summary: string;
  /** How it is made, briefly. Null for leftovers and for a meal that has none. */
  method: string | null;
  source: MealSource | null;
  sourceUrl: string | null;
  sourceType: SourceType | null;
  keyIngredients: string[];
  /** Amounts for all of `servings`. */
  ingredients: { name: string; qty: number | null; unit: Unit | null; grams: number | null }[];
  /** Per serving. */
  macros: MacroResult | null;
  /** Some ingredient has not been looked up in FoodData Central yet. */
  needsLookup: boolean;
  /** Someone this meal must be safe for has an allergy (plan §8). */
  checkLabels: boolean;
  /** Whose rules it breaks, where the user typed it in and planned it anyway: "Ana: Sesame (tahini)". */
  breaks: string[];
  /** Its painting, and the one to use beside the same painting. */
  painting: PaintingPair;
  /** For leftovers: the date of the dinner they come from. */
  leftoverFrom: string | null;
  /** Its leftovers have been eaten, so it can no longer be swapped or skipped. */
  leftoversEaten: boolean;
  /** Who the diary says ate it, once cooked or eaten. */
  ate: { personId: number; servings: number }[];
  /** The prepped food it uses, by name. */
  preps: string[];
}

/** One prep this week, and what becomes of it. */
export interface WeekPrepView {
  /** The batch. */
  id: number;
  name: string;
  status: "made" | "planned";
  /** The first and last day it can be eaten. */
  from: string | null;
  until: string | null;
  meals: { id: number; date: string; slot: Slot }[];
  /** The user chose not to plan around it. */
  leftOut: boolean;
  /** Why no meal uses it. */
  problem: string | null;
  /** What no meal of this week takes, if enough to mention. */
  leftGrams: number | null;
  /** Its use-by date falls within the week. */
  expires: boolean;
}

export interface DryWeight {
  /** Separate conversions when different meals have different supplying batches. */
  steps?: { cooked: number; ratio: number; measuredYield: number | null }[];
  dryCover?: { cooked: number; ratio: number }[];
  cooked: number;
  prepared: number;
  /** Additional dry or raw demand, after any prepared food allocated to it. */
  dry: number;
  ratio: number;
  measuredYield: number | null;
  onHand: number;
  short: number;
}

export interface ShoppingView {
  dryWeight?: DryWeight;
  uncertain?: boolean;
  id: number;
  name: string;
  qty: number | null;
  unit: Unit | null;
  section: Category;
  checked: boolean;
}

/** A side, sauce, dessert or other extra added to a meal, a day or the week. */
export interface ExtraView {
  id: number;
  /** The library card it came from. */
  cardId: number;
  title: string;
  /** Null: the whole week. */
  date: string | null;
  /** Null: the whole day, or the week. */
  slot: Slot | null;
  servings: number;
  status: "planned" | "made" | "eaten";
  sourceUrl: string | null;
  sourceType: SourceType | null;
  keyIngredients: string[];
  /** Amounts for all of `servings`. */
  ingredients: { name: string; qty: number | null; unit: Unit | null; grams: number | null }[];
  /** Per serving. */
  macros: MacroResult | null;
  needsLookup: boolean;
  /** Someone it is for has an allergy. */
  checkLabels: boolean;
  /** Who it is for, from the current household. */
  eaters: number[];
  /** Who the diary says ate it. */
  ate: number[];
  painting: PaintingPair;
}

/** Said about an extra that a later change took off or hid. */
export interface ExtraNote {
  id: number;
  text: string;
  /** What to take back first, for one already made or eaten. Null: the note can just be dismissed. */
  undo: "made" | "eaten" | null;
}

export interface PlanState {
  /** The Monday. */
  week: string;
  planned: boolean;
  /** Monday to Sunday: breakfast, lunch, then dinner. Empty until planned. */
  days: { date: string; meals: MealView[] }[];
  shopping: ShoppingView[];
  people: { id: number; name: string }[];
  units: "us" | "metric";
  warnings: string[];
  /** True while no AI key is set, so AI meals are placeholder examples. */
  aiMock: boolean;
  /** Whether this person may type dishes in, which adds recipes to the library everyone shares. */
  canType: boolean;
  /** Something to know about how the week was planned, such as the AI not answering. */
  note: string | null;
  /** Extras added to the week, its days and its meals. */
  extras: ExtraView[];
  /** Extras that were taken off since, each with why. */
  extraNotes: ExtraNote[];
  /** Prepped food for this week. Empty until it is planned. */
  preps: WeekPrepView[];
  /** The breakfasts to rotate, kept from week to week. */
  myBreakfasts: BreakfastView[];
  /** A week planned before breakfasts: it has none until it is re-planned. */
  noBreakfasts: boolean;
}

/** One of the user's own breakfasts. */
export interface BreakfastView {
  /** The library card. */
  id: number;
  title: string;
  summary: string;
  keyIngredients: string[];
  /** Who it isn't safe for, and why. It is never placed on a morning they eat. */
  breaks: string[];
  painting: PaintingPair;
}

/** A tracked pantry entry as the cooking screen lists it, in the entry's own unit. */
export interface CookItem {
  itemId: number;
  name: string;
  unit: Unit;
  have: number;
  useBy: string | null;
  /** Prepped food that holds something one of the eaters can't have. */
  warning?: string;
}

/** What marking a meal cooked would take from the pantry, before the user confirms. */
export interface CookPreview {
  title: string;
  servings: number;
  /** `take` is 0 when the amount couldn't be worked out: the user sets it. */
  lines: (CookItem & { take: number })[];
  /** Never deducted. The user says whether they're running low. */
  staples: { itemId: number; name: string; status: StockLevel }[];
  /** Ingredients the pantry doesn't have, or not enough of. */
  missing: string[];
  short: string[];
  /** The rest of the tracked pantry, in case something else was used. */
  others: CookItem[];
}

export interface CookEdits {
  /** What to take, in each entry's unit. Left out: take what the preview suggests. */
  takes?: { itemId: number; qty: number }[];
  staples?: { itemId: number; status: StockLevel }[];
}

/** A pantry row as it was, with its date as text so it can be kept as JSON. */
export interface PantrySnapshot {
  id: number;
  name: string;
  normalizedName: string;
  category: Category;
  kind: ItemKind;
  qty: number | null;
  unit: Unit | null;
  grams: number | null;
  status: StockLevel;
  addedAt: string;
  useBy: string | null;
  source: ItemSource;
  /** Absent on snapshots saved before batch prep. */
  madeFrom?: MadeFrom | null;
}

/** What one cooking changed. */
export interface Deductions {
  /** `after` is null when the entry was used up and removed. */
  items: { before: PantrySnapshot; after: { qty: number; grams: number | null } | null }[];
  staples: { itemId: number; from: StockLevel; to: StockLevel }[];
}

/** What ticking off a shopping line did: added an entry, or restocked staples. */
export interface PantryChange {
  added: PantrySnapshot | null;
  restocked: PantrySnapshot[];
}

/** A dish typed in for a meal. */
export interface TypedDish {
  /** The planned meal it replaces. */
  meal: number;
  text: string;
}

/** A hard rule a typed dish breaks, which the user has to accept before it is planned. */
export interface TypedBreak extends AllowedBreak {
  meal: number;
  date: string;
  slot: Slot;
  title: string;
  name: string;
  label: string;
  kind: RuleKind;
  /** The word that broke it. */
  term: string;
}

/** "confirm": nothing was saved, because these rules would be broken. */
export type TypedResult =
  /** `notes` say what else changed: lunches that lost their leftovers. */
  | { status: "saved"; plan: PlanState; notes: string[] }
  | { status: "confirm"; breaks: TypedBreak[] };

export const PLAN_LIMITS = { guests: 20, typed: 400 } as const;
