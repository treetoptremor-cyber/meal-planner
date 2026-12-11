// Shared by server and browser code, so this file must not import anything server-only.
import type { MadeFrom } from "@/lib/prep/types";

export const CATEGORY_LABELS = {
  produce: "Produce",
  meat_seafood: "Meat & seafood",
  dairy_eggs: "Dairy & eggs",
  bakery: "Bakery",
  grains_pasta: "Grains & pasta",
  canned_jarred: "Cans & jars",
  frozen: "Frozen",
  spices: "Spices & seasonings",
  oils_condiments: "Oils & condiments",
  snacks: "Snacks & sweets",
  drinks: "Drinks",
  other: "Other",
} as const;
export type Category = keyof typeof CATEGORY_LABELS;
/** In the order the pantry is listed. */
export const CATEGORIES = Object.keys(CATEGORY_LABELS) as [Category, ...Category[]];

/** Spices, oils and condiments are staples by default (plan §1). */
export const isStapleCategory = (category: Category) => category === "spices" || category === "oils_condiments";

export const UNITS = [
  "item",
  "bunch",
  "head",
  "clove",
  "slice",
  "can",
  "jar",
  "bottle",
  "bag",
  "box",
  "package",
  "g",
  "kg",
  "oz",
  "lb",
  "ml",
  "l",
  "tsp",
  "tbsp",
  "cup",
  "fl oz",
  "quart",
  "gallon",
] as const;
export type Unit = (typeof UNITS)[number];

/** Tracked items have an amount. Staples are only in, low or out. */
export type ItemKind = "tracked" | "staple";
export const STOCK_LEVELS = ["in", "low", "out"] as const;
export type StockLevel = (typeof STOCK_LEVELS)[number];
export const STOCK_LABELS: Record<StockLevel, string> = { in: "In", low: "Low", out: "Out" };

export type ItemSource = "typed" | "photo" | "manual" | "shopping" | "prep";

/** The editable values of a pantry item, before or after it is saved. */
export interface ItemDraft {
  name: string;
  category: Category;
  kind: ItemKind;
  qty: number | null;
  unit: Unit | null;
  /** Estimated weight of the whole amount. */
  grams: number | null;
  status: StockLevel;
  /** YYYY-MM-DD */
  useBy: string | null;
}

export interface PantryItem extends ItemDraft {
  id: number;
  source: ItemSource;
  addedAt: string;
  /** Set by batch prep: what went into it. Hard rules are checked against that too. */
  madeFrom?: MadeFrom | null;
}

export interface PantryState {
  /** Sorted by use-by date, earliest first; items without one come last. */
  items: PantryItem[];
  units: "us" | "metric";
}

/** What reading typed text or photos produces. Nothing is saved until the user confirms. */
export interface ParseResult {
  items: ItemDraft[];
  source: "typed" | "photo";
  /** True when an earlier identical input answered this without a new AI call. */
  cached: boolean;
}

export const PANTRY_LIMITS = {
  nameLength: 60,
  textLength: 4000,
  itemsPerSave: 200,
  maxQty: 100_000,
  maxGrams: 1_000_000,
  photos: 5,
  /** All photos together, after the phone has shrunk them. Vercel caps request bodies at 4.5 MB. */
  uploadBytes: 4_000_000,
} as const;
