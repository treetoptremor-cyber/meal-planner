// Shared by server and browser code, so this file must not import anything server-only.
import type { PaintingPair } from "@/lib/art";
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

export type SourceType = "blog" | "youtube" | "seed" | "manual" | "import";

/** A main can be planned as a meal. Every other course is an extra, added to meals, days or weeks. */
export const COURSE_LABELS = {
  main: "Main",
  side: "Side",
  sauce: "Sauce",
  dressing: "Dressing",
  condiment: "Condiment",
  bread: "Bread",
  baked: "Baked good",
  snack: "Snack",
  dessert: "Dessert",
  drink: "Drink",
  other: "Other",
} as const;
export type Course = keyof typeof COURSE_LABELS;
export const COURSES = Object.keys(COURSE_LABELS) as [Course, ...Course[]];
export const isExtraCourse = (course: Course) => course !== "main";

/** One opinion on what a recipe is. */
export interface Sorting {
  mealTypes: MealType[];
  course: Course | null;
}

/**
 * Why a card is on the Check these list. "disagree": the keywords and the AI read say different
 * things. "unsorted": the recipe came with no keywords or category. "no-meal-type": neither the
 * keywords nor the AI said which meal it is for.
 */
export interface CardCheck {
  reason: "disagree" | "unsorted" | "no-meal-type";
  keywords: Sorting;
  ai: Sorting;
}

/** What a saved page or an imported line said about a recipe, besides its ingredient lines. */
export interface RecipeData {
  title: string;
  servings?: string;
  cuisine?: string[];
  times?: { prep?: string; cook?: string; total?: string };
}

export interface ImportCounts {
  /** Lines received. */
  lines: number;
  new: number;
  already: number;
  filled: number;
  skipped: number;
}

export interface SkippedLine {
  /** 1-based line number in the file. */
  line: number;
  reason: string;
  /** The recipe's title or link, when it had one. */
  label?: string;
}

/** One request of an import's AI read: up to 10 cards, read together. */
export interface ReadRequest {
  cards: number[];
  /** A hash of what was sent for each card, so an answer is only used for the recipe it is about. */
  sent: string[];
  /**
   * "invalid": its batch job answered it with something unusable, and its recipes wait for their one
   * automatic retry. "replaced": new requests have taken its recipes, for that retry or for Read again.
   */
  status: "pending" | "running" | "done" | "failed" | "invalid" | "replaced";
  /** It is the automatic retry. If its answer is unusable too, its recipes wait for Read again. */
  retry?: true;
  /** When a "running" request was taken, in milliseconds. */
  since?: number;
  problem?: string;
}

export interface ImportRead {
  /** How the requests are sent; null while nothing has needed sending. */
  mode: "batch" | "calls" | null;
  requests: ReadRequest[];
  /** Cards waiting for the upload to finish. */
  pending: number[];
  /** Chunks already taken in, so a chunk sent twice isn't counted twice. */
  chunks: number[];
}

/** An import as its screen shows it. */
export interface ImportView {
  id: number;
  fileName: string;
  startedAt: string;
  finished: boolean;
  counts: ImportCounts;
  /** How far the AI read has got, in recipes. Null until the upload has finished. */
  read: {
    mode: "batch" | "calls" | null;
    total: number;
    done: number;
    failed: number;
    waiting: number;
    problem: string | null;
  } | null;
  /** Seconds to wait before asking the AI again, after its rate limit was reached. */
  retryAfter?: number;
}

/** One ingredient, for one serving. `grams` is an estimate, and null means unknown. */
export interface CardIngredient {
  name: string;
  qty: number | null;
  unit: Unit | null;
  grams: number | null;
  /** The recipe's own line for it, kept beside what was read from that line. */
  line?: string;
}

export interface StoredIngredient extends CardIngredient {
  /** What to search FoodData Central for. */
  query: string;
  /** The user typed this weight, so USDA's portion sizes don't replace it. */
  weighed?: boolean;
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
  /** Left out: stays as it is. */
  course?: Course;
  /** How many servings the whole recipe makes. Left out: stays as it is. */
  servings?: number | null;
}

export interface LibraryCard extends CardDraft {
  id: number;
  sourceUrl: string | null;
  sourceType: SourceType;
  course: Course;
  servings: number | null;
  /** On the Check these list, and why. */
  check: CardCheck | null;
  /** Saved with the save button. */
  saved: boolean;
  /**
   * "read": the ingredients are known. "unread": its ingredient lines are waiting for the AI.
   * "blank": there are no ingredients at all yet.
   */
  state: "read" | "unread" | "blank";
  /** The original ingredient lines of an unread card. */
  lines: string[];
  /** Only the parts the list needs were sent: open the card to get the rest. */
  slim?: boolean;
  /** A slim card's ingredient names or lines, for searching it. */
  terms?: string;
  /** Per serving. Null while the card has no ingredients. */
  macros: MacroResult | null;
  partial: boolean;
  readProblem: string | null;
  /** Some ingredient has not been looked up in FoodData Central yet. */
  needsLookup: boolean;
  painting: PaintingPair;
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
  /** True while no AI key is set, so links are read by a simple placeholder. */
  aiMock: boolean;
  /** True while no YouTube key is set, so only a video's title and channel are read. */
  videoTitlesOnly: boolean;
  /** An imported file's AI read is still out, so the screen looks for its answers. */
  reading: boolean;
  /** Only in the answer to adding links. */
  results?: LinkResult[];
  /** The library is shared. Everyone browses it, and only the owner changes it. */
  canEdit: boolean;
}

export const LIBRARY_LIMITS = {
  linksAtOnce: 5,
  linkText: 8000,
  title: 120,
  summary: 300,
  note: 300,
  creator: 100,
  /** A brief method: the gist, never the source's steps. */
  method: 240,
  cuisine: 40,
  tag: 40,
  // Every keyword a recipe comes with is kept as a tag, with room for the AI's and the user's.
  tags: 80,
  ingredients: 100,
  cookMinutes: 10_080,
} as const;

/** A saved card as the /save page shows it. */
export interface SavedCard {
  id: number;
  title: string;
  /** How many ingredients, or ingredient lines while it waits to be read. */
  ingredients: number;
  mealTypes: MealType[];
  course: Course;
  state: LibraryCard["state"];
  /** It is on the Check these list. */
  check: boolean;
  problem: string | null;
}

/** What the save button's data came to. */
export type SaveResult =
  | { status: "confirm"; title: string; url: string }
  | { status: "nothing"; title: string; url: string }
  | { status: "already"; url: string; card: SavedCard }
  | { status: "saved"; url: string; card: SavedCard }
  | { status: "filled"; url: string; card: SavedCard; blank: { title: string; creator: string | null; problem: string | null } };
