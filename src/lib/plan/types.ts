// Shared by server and browser code, so this file must not import anything server-only.
import type { SourceType, StoredIngredient } from "@/lib/library/types";
import type { MacroResult } from "@/lib/nutrition/types";
import type { Category, Unit } from "@/lib/pantry/types";

export type Slot = "lunch" | "dinner";
export type MealKind = "idea" | "leftover";
export type MealStatus = "planned" | "cooked" | "eaten" | "skipped";
export type MealSource = "library" | "ai";

export const SLOT_LABELS: Record<Slot, string> = { lunch: "Lunch", dinner: "Dinner" };

/** A meal that could fill a slot. Ingredient amounts are for one serving. Never holds steps. */
export interface Dish {
  title: string;
  summary: string;
  cuisine: string | null;
  cookMinutes: number | null;
  ingredients: StoredIngredient[];
  /** Other wording that hard rules are checked against: a card's source lines, tags and note. */
  extra: string[];
  /** The ingredient list may be missing things, so it isn't safe for anyone with a hard rule. */
  partial: boolean;
  sourceUrl: string | null;
  sourceType: SourceType | null;
}

export interface MealView {
  id: number;
  date: string;
  slot: Slot;
  kind: MealKind;
  status: MealStatus;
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
  /** For leftovers: the date of the dinner they come from. */
  leftoverFrom: string | null;
}

export interface ShoppingView {
  id: number;
  name: string;
  qty: number | null;
  unit: Unit | null;
  section: Category;
  checked: boolean;
}

export interface PlanState {
  /** The Monday. */
  week: string;
  planned: boolean;
  /** Monday to Sunday, lunch then dinner. Empty until planned. */
  days: { date: string; meals: MealView[] }[];
  shopping: ShoppingView[];
  people: { id: number; name: string }[];
  units: "us" | "metric";
  warnings: string[];
  /** True while no OpenAI key is set, so AI meals are placeholder examples. */
  aiMock: boolean;
}

export const PLAN_LIMITS = { guests: 20 } as const;
