// Shared by server and browser code, so this file must not import anything server-only.
import type { MacroResult } from "@/lib/nutrition/types";
import type { Unit } from "@/lib/pantry/types";

export const MEAL_TYPE_LABELS = {
  breakfast: "Breakfast",
  lunch: "Lunch",
  dinner: "Dinner",
  side: "Side",
  snack: "Snack",
  dessert: "Dessert",
} as const;
export type MealType = keyof typeof MEAL_TYPE_LABELS;
export const MEAL_TYPES = Object.keys(MEAL_TYPE_LABELS) as [MealType, ...MealType[]];

export type SourceType = "blog" | "youtube" | "seed" | "manual";

/** One ingredient, for one serving. `grams` is an estimate, and null means unknown. */
export interface CardIngredient {
  name: string;
  qty: number | null;
  unit: Unit | null;
  grams: number | null;
}

export interface StoredIngredient extends CardIngredient {
  /** What to search FoodData Central for. */
  query: string;
}

/** The editable values of a card. The link and where it came from don't change. */
export interface CardDraft {
  title: string;
  summary: string;
  creator: string | null;
  cuisine: string | null;
  tags: string[];
  cookMinutes: number | null;
  mealTypes: MealType[];
  note: string;
  ingredients: CardIngredient[];
}

export interface LibraryCard extends CardDraft {
  id: number;
  sourceUrl: string | null;
  sourceType: SourceType;
  /** Per serving. Null while the card has no ingredients. */
  macros: MacroResult | null;
  partial: boolean;
  readProblem: string | null;
  /** Some ingredient has not been looked up in FoodData Central yet. */
  needsLookup: boolean;
}

/** What happened to one pasted link. */
export interface LinkResult {
  link: string;
  /** "unread": saved as a blank card. "rejected": nothing saved. */
  status: "added" | "unread" | "already" | "rejected";
  message?: string;
}

export interface LibraryState {
  /** Newest first. */
  cards: LibraryCard[];
  units: "us" | "metric";
  /** True while no OpenAI key is set, so links are read by a simple placeholder. */
  aiMock: boolean;
  /** True while no YouTube key is set, so only a video's title and channel are read. */
  videoTitlesOnly: boolean;
  /** Only in the answer to adding links. */
  results?: LinkResult[];
}

export const LIBRARY_LIMITS = {
  linksAtOnce: 5,
  linkText: 8000,
  title: 120,
  summary: 300,
  note: 300,
  creator: 100,
  cuisine: 40,
  tag: 30,
  tags: 12,
  ingredients: 100,
  cookMinutes: 10_080,
} as const;
