// Shared by server and browser code, so this file must not import anything server-only.
import type { PaintingPair } from "@/lib/art";
import type { Unit } from "@/lib/pantry/types";

/** One typed breakfast, as the AI read it, for the user to review. Amounts are for one serving. */
export interface BreakfastDraft {
  title: string;
  cuisine: string | null;
  ingredients: { name: string; qty: number | null; unit: Unit | null; grams: number | null; query: string }[];
  /** Who it isn't safe for, and why. Worked out again when it is saved. */
  breaks: string[];
}

/** A library card, as the breakfast picker lists it. */
export interface BreakfastChoice {
  id: number;
  title: string;
  summary: string;
  keyIngredients: string[];
  /** Tagged as a breakfast. */
  breakfast: boolean;
  /** In My breakfasts. */
  mine: boolean;
  breaks: string[];
  painting: PaintingPair;
}

export const BREAKFAST_LIMITS = { text: 2000, drafts: 10, ingredients: 30 } as const;
