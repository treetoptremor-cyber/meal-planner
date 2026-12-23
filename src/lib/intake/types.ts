// Shared by server and browser code, so this file must not import anything server-only.
import type { PaintingPair } from "@/lib/art";
import type { MacroKey, MacroTargets } from "@/lib/household/types";
import type { FoodPortion } from "@/lib/adapters/nutrition/types";
import type { MicroTotal } from "@/lib/nutrition/micros";
import type { Per100g } from "@/lib/nutrition/types";
import type { Slot } from "@/lib/plan/types";

/** `null` means unknown, never zero. */
export type Totals = Record<MacroKey, number | null>;

/** One thing in a quick log, as the AI broke it down. */
export interface QuickPart {
  name: string;
  /** What it is made of, in grams as eaten. */
  items: { name: string; grams: number; query: string }[];
  /** The AI's own figures for it, used only when the foods can't all be matched. */
  estimate: Record<MacroKey, number>;
  /** A packaged food logged by its barcode. */
  barcode?: string;
}

/** A packaged food found by its barcode, before it is logged. */
export interface ProductView {
  code: string;
  title: string;
  per100g: Per100g;
  /** The label's serving first, when it gives one. */
  portions: FoodPortion[];
}

export interface EntryView {
  id: number;
  /** A planned meal, or something typed into the quick log. */
  source: "meal" | "quick" | "scan";
  slot: Slot | null;
  /** A day's or the week's extra, marked eaten on the plan. */
  extra?: true;
  title: string;
  servings: number;
  /** For all the servings, rounded as shown. */
  totals: Totals;
  /** Some of this is the AI's estimate rather than USDA values. */
  isEstimate: boolean;
  /** A quick log's breakdown, for one serving. */
  parts: { name: string; estimate: boolean; foods: { name: string; grams: number }[] }[];
  /** Ingredients left out of the totals. */
  uncounted: string[];
  /** Nutrients whose total is too low. */
  incomplete: MacroKey[];
  note: string | null;
  painting: PaintingPair;
}

export interface DaySummary {
  date: string;
  entries: number;
  /** The sum of the entries' totals. */
  totals: Totals;
  isEstimate: boolean;
  /** Something eaten isn't fully counted, so the totals are too low. */
  partial: boolean;
}

export interface DiaryState {
  date: string;
  /** Whose diary this is; null when the household is empty. */
  person: number | null;
  people: { id: number; name: string; isPrimary: boolean }[];
  targets: MacroTargets | null;
  entries: EntryView[];
  day: DaySummary;
  /** Micronutrients eaten on `date`, for the foods that have values. */
  micros: MicroTotal[];
  /** The seven days ending on `date`, oldest first. */
  week: DaySummary[];
  /** Per day, over the days with something logged. */
  average: Totals | null;
  /** Some food in those seven days has not been looked up in FoodData Central yet. */
  needsLookup: boolean;
  aiMock: boolean;
  nutritionMock: boolean;
}

export const INTAKE_LIMITS = { text: 200, minServings: 0.1, maxServings: 20 } as const;
